-- Card settings: a gift the shop writes itself, a readable address, the shop's logo, the two-stamp day.
-- Runs after 0016c. Safe to run again; the app from before it keeps working.
BEGIN;

-- A new shop of type "other" starts without a gift: its owner writes one before the first customer joins
-- (public_enroll_customer and owner_add_customer answer GIFT_NOT_SET until then).
-- Every new shop gets an address made from its name: «صالون الأناقة» -> salon-elanaqa.
CREATE OR REPLACE FUNCTION public.handle_new_owner()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_shop_name TEXT := COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'shop_name'), ''), 'My Shop');
  v_category  TEXT := COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'category'), ''), 'barbershop');
  v_slug      TEXT;
  v_biz_id    UUID;
  v_inact     INT;
  v_msg_en    TEXT;
  v_msg_ar    TEXT;
BEGIN
  -- Staff logins (app_metadata is set only with the service key) never create a shop
  IF COALESCE(NEW.raw_app_meta_data->>'walaa_role', '') = 'staff' THEN
    RETURN NEW;
  END IF;

  IF v_category NOT IN ('barbershop', 'salon', 'cafe', 'restaurant', 'car_wash', 'other') THEN
    v_category := 'barbershop';
  END IF;

  v_inact := CASE v_category WHEN 'cafe' THEN 7 WHEN 'car_wash' THEN 14 WHEN 'restaurant' THEN 14 WHEN 'salon' THEN 25 ELSE 20 END;
  v_msg_en := CASE v_category
    WHEN 'cafe' THEN 'We miss seeing you at {shop}! Drop by this week for your next stamp.'
    WHEN 'car_wash' THEN 'Time for a fresh shine at {shop}! Come in and collect your next stamp.'
    WHEN 'restaurant' THEN 'Missing your favorite meal at {shop}? Visit us soon for your next stamp.'
    WHEN 'other' THEN 'It has been a while since your last visit to {shop}. Come by this week for your next stamp.'
    ELSE 'It has been a while since your last visit to {shop}. Time for a fresh look?'
  END;
  v_msg_ar := CASE v_category
    WHEN 'cafe' THEN 'وحشتنا في {shop}! عدّي علينا الأسبوع ده وكمّل ختمك الجاي.'
    WHEN 'car_wash' THEN 'عربيتك محتاجة غسلة حلوة في {shop}! شرفنا وجمع ختمك الجاي.'
    WHEN 'restaurant' THEN 'وحشنا وجودك في {shop}! نورنا قريب واجمع ختمك الجاي.'
    WHEN 'other' THEN 'وحشتنا في {shop}! مستنيينك الأسبوع ده تكمّل الختم الجاي.'
    ELSE 'فات وقت على آخر زيارة ليك في {shop}، جاهز لحلاقة جديدة؟'
  END;

  v_slug := public.walaa_new_slug(v_shop_name, NEW.id);

  INSERT INTO public.businesses (slug, category, name, name_ar, card_theme, inactivity_days, reminder_message, reminder_message_ar)
  VALUES (v_slug, v_category, v_shop_name, v_shop_name, 'obsidian', v_inact, v_msg_en, v_msg_ar)
  RETURNING id INTO v_biz_id;

  INSERT INTO public.loyalty_programs (business_id, stamps_required, reward_title, reward_title_ar)
  VALUES (
    v_biz_id,
    CASE v_category WHEN 'cafe' THEN 8 WHEN 'car_wash' THEN 4 WHEN 'restaurant' THEN 6 WHEN 'salon' THEN 6 ELSE 5 END,
    CASE v_category WHEN 'cafe' THEN 'Free Coffee' WHEN 'car_wash' THEN 'Free Full Wash' WHEN 'restaurant' THEN 'Free Main Dish' WHEN 'salon' THEN 'Free Treatment' WHEN 'other' THEN '' ELSE 'Free Haircut' END,
    CASE v_category WHEN 'cafe' THEN 'قهوة مختصة مجانية' WHEN 'car_wash' THEN 'غسلة كاملة مجانية' WHEN 'restaurant' THEN 'وجبة رئيسية مجانية' WHEN 'salon' THEN 'جلسة عناية مجانية' WHEN 'other' THEN '' ELSE 'حلاقة مجانية' END
  );

  INSERT INTO public.business_members (business_id, user_id, role, display_name, display_name_ar)
  VALUES (
    v_biz_id,
    NEW.id,
    'owner',
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''), v_shop_name),
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''), v_shop_name)
  );

  INSERT INTO public.owner_profiles (id, business_id, full_name, shop_name, category, phone_wa, email, role, access_expires_at)
  VALUES (
    NEW.id,
    v_biz_id,
    NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''),
    v_shop_name,
    v_category,
    NULLIF(TRIM(NEW.raw_user_meta_data->>'phone_wa'), ''),
    NEW.email,
    'owner',
    NULL
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.handle_new_owner() FROM PUBLIC, anon, authenticated;

-- Customers also see the day that gives two stamps
CREATE OR REPLACE FUNCTION public.walaa_public_extras(p_biz UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_f JSONB := public.walaa_features(p_biz);
  v_cat JSONB := '{}'::jsonb;
  v_menu BOOLEAN := COALESCE((v_f->>'menu')::BOOLEAN, FALSE);
  v_service BOOLEAN := COALESCE((v_f->>'service_stamps')::BOOLEAN, FALSE);
  b public.businesses;
BEGIN
  SELECT * INTO b FROM public.businesses WHERE id = p_biz;
  IF v_menu OR v_service THEN
    v_cat := public.walaa_catalog_json(p_biz, TRUE);
  END IF;
  RETURN jsonb_build_object(
    'stampMode', CASE WHEN v_service THEN 'service' ELSE 'visit' END,
    'menu', CASE WHEN v_menu THEN v_cat->'services' ELSE '[]'::jsonb END,
    'gifts', CASE WHEN v_service THEN v_cat->'gifts' ELSE '[]'::jsonb END,
    'active', public.walaa_shop_active(p_biz),
    'logoUrl', b.logo_url,
    'phone', NULLIF(btrim(b.phone), ''),
    'mapUrl', CASE WHEN b.map_url ~* '^https?://' THEN b.map_url END,
    'openingHours', NULLIF(btrim(COALESCE(b.opening_hours, b.opening_hours_ar)), ''),
    'openingHoursAr', NULLIF(btrim(COALESCE(b.opening_hours_ar, b.opening_hours)), ''),
    'googleReviewUrl', CASE WHEN b.google_review_url ~* '^https?://' THEN b.google_review_url END,
    'firstStampGift', b.first_stamp_gift,
    'referralEnabled', b.referral_enabled,
    -- Counts in visit mode only (walaa_apply_stamp)
    'doubleStampDay', CASE WHEN NOT v_service THEN b.double_stamp_day END
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.walaa_public_extras(UUID) FROM PUBLIC, anon, authenticated;

-- GREATEST(2, NULL) is 2: saving any one setting used to put the days before a reminder at 2,
-- and saving only the gift put the card at 2 stamps. What isn't sent stays as it is.
CREATE OR REPLACE FUNCTION public.owner_update_settings(
  p_name text DEFAULT NULL, p_name_ar text DEFAULT NULL, p_address text DEFAULT NULL, p_address_ar text DEFAULT NULL,
  p_stamps_required integer DEFAULT NULL, p_reward_title text DEFAULT NULL, p_reward_title_ar text DEFAULT NULL,
  p_reminders_enabled boolean DEFAULT NULL, p_inactivity_days integer DEFAULT NULL,
  p_reminder_message text DEFAULT NULL, p_reminder_message_ar text DEFAULT NULL,
  p_phone text DEFAULT NULL, p_opening_hours text DEFAULT NULL, p_opening_hours_ar text DEFAULT NULL,
  p_map_url text DEFAULT NULL, p_google_review_url text DEFAULT NULL,
  p_double_stamp_day integer DEFAULT NULL, p_first_stamp_gift boolean DEFAULT NULL, p_referral_enabled boolean DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz_id UUID := public.walaa_require('edit_settings');
  v_phone TEXT := regexp_replace(public.walaa_latin_digits(COALESCE(p_phone, '')), '[\s().-]', '', 'g');
  v_map TEXT := btrim(COALESCE(p_map_url, ''));
  v_review TEXT := btrim(COALESCE(p_google_review_url, ''));
  v_new INT;
BEGIN
  IF v_phone <> '' THEN
    IF v_phone ~ '^(\+?20|0020)?0?1[0125][0-9]{8}$' THEN
      v_phone := '+20' || right(v_phone, 10);
    ELSIF v_phone !~ '^\+?[0-9]{3,15}$' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PHONE');
    END IF;
  END IF;
  IF v_map <> '' AND (length(v_map) > 600 OR v_map !~* '^https://[^\s/@"''<>]+\.[^\s"''<>]+$') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_MAP_URL');
  END IF;
  -- The button says Google, so it may only lead to Google
  IF v_review <> '' AND (length(v_review) > 600 OR v_review ~ '[\s"''<>@]'
     OR v_review !~* '^https://(([a-z0-9-]+\.)*google\.(com|com\.eg|[a-z]{2})|g\.page|g\.co|share\.google|goo\.gl|maps\.app\.goo\.gl)(/|$)') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_REVIEW_URL');
  END IF;
  IF p_double_stamp_day IS NOT NULL AND p_double_stamp_day NOT BETWEEN -1 AND 6 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_DAY');
  END IF;

  UPDATE public.businesses
  SET
    name = COALESCE(NULLIF(left(btrim(p_name), 60), ''), name),
    name_ar = COALESCE(NULLIF(left(btrim(p_name_ar), 60), ''), name_ar),
    address = COALESCE(left(btrim(p_address), 160), address),
    address_ar = COALESCE(left(btrim(p_address_ar), 160), address_ar),
    reminders_enabled = COALESCE(p_reminders_enabled, reminders_enabled),
    inactivity_days = CASE WHEN p_inactivity_days IS NULL THEN inactivity_days ELSE LEAST(180, GREATEST(2, p_inactivity_days)) END,
    reminder_message = COALESCE(NULLIF(left(btrim(p_reminder_message), 500), ''), reminder_message),
    reminder_message_ar = COALESCE(NULLIF(left(btrim(p_reminder_message_ar), 500), ''), reminder_message_ar),
    phone = CASE WHEN p_phone IS NULL THEN phone ELSE NULLIF(v_phone, '') END,
    opening_hours = CASE WHEN p_opening_hours IS NULL THEN opening_hours ELSE NULLIF(left(btrim(p_opening_hours), 200), '') END,
    opening_hours_ar = CASE WHEN p_opening_hours_ar IS NULL THEN opening_hours_ar ELSE NULLIF(left(btrim(p_opening_hours_ar), 200), '') END,
    map_url = CASE WHEN p_map_url IS NULL THEN map_url ELSE NULLIF(v_map, '') END,
    google_review_url = CASE WHEN p_google_review_url IS NULL THEN google_review_url ELSE NULLIF(v_review, '') END,
    double_stamp_day = CASE WHEN p_double_stamp_day IS NULL THEN double_stamp_day ELSE NULLIF(p_double_stamp_day, -1) END,
    first_stamp_gift = COALESCE(p_first_stamp_gift, first_stamp_gift),
    referral_enabled = COALESCE(p_referral_enabled, referral_enabled),
    updated_at = NOW()
  WHERE id = v_biz_id;

  IF p_stamps_required IS NOT NULL OR p_reward_title IS NOT NULL OR p_reward_title_ar IS NOT NULL THEN
    v_new := CASE WHEN p_stamps_required IS NOT NULL THEN LEAST(12, GREATEST(2, p_stamps_required)) END;
    -- A card that already started finishes with the number it started with
    UPDATE public.loyalty_cards lc SET stamps_required = lp.stamps_required
    FROM public.loyalty_programs lp
    WHERE lp.id = lc.program_id AND lc.business_id = v_biz_id AND lp.is_active
      AND lc.current_stamps > 0 AND lc.stamps_required IS NULL AND v_new IS NOT NULL AND v_new <> lp.stamps_required;
    UPDATE public.loyalty_programs
    SET
      stamps_required = COALESCE(v_new, stamps_required),
      reward_title = COALESCE(NULLIF(left(btrim(p_reward_title), 60), ''), reward_title),
      reward_title_ar = COALESCE(NULLIF(left(btrim(p_reward_title_ar), 60), ''), reward_title_ar),
      updated_at = NOW()
    WHERE business_id = v_biz_id AND is_active = true;
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$function$;

-- The shop's logo, already made small by the owner's browser. An empty text removes it.
CREATE OR REPLACE FUNCTION public.owner_set_logo(p_logo TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz UUID := public.walaa_require('edit_settings');
BEGIN
  IF COALESCE(p_logo, '') <> '' THEN
    IF length(p_logo) > 120000 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'LOGO_TOO_BIG');
    END IF;
    -- Pictures only: no addresses, nothing that can carry a script
    IF p_logo !~ '^data:image/(webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'INVALID_LOGO');
    END IF;
  END IF;
  UPDATE public.businesses SET logo_url = NULLIF(p_logo, ''), updated_at = NOW() WHERE id = v_biz;
  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.owner_set_logo(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_set_logo(TEXT) TO authenticated;

COMMIT;
