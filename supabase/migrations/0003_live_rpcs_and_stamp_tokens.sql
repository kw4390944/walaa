-- Complete Live RPCs & Single-Use Stamp QR Token Table (Exported from live Supabase project clsuwxwnqdkpjxaumghe)

CREATE TABLE IF NOT EXISTS public.stamp_qr_tokens (
  token TEXT PRIMARY KEY,
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  used_by_card_id UUID REFERENCES public.loyalty_cards(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stamp_qr_tokens_biz_exp ON public.stamp_qr_tokens (business_id, expires_at);
ALTER TABLE public.stamp_qr_tokens ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.admin_get_roster()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  RETURN (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'ownerId', op.id,
      'businessId', op.business_id,
      'ownerName', COALESCE(op.full_name, op.shop_name, op.email),
      'shopName', COALESCE(b.name_ar, b.name, op.shop_name),
      'category', COALESCE(b.category, op.category, 'barbershop'),
      'email', op.email,
      'phoneWa', op.phone_wa,
      'role', op.role,
      'accessExpiresAt', op.access_expires_at,
      'createdAt', op.created_at,
      'clientCount', (SELECT COUNT(*) FROM public.loyalty_cards lc WHERE lc.business_id = op.business_id)
    ) ORDER BY op.created_at DESC), '[]'::jsonb)
    FROM public.owner_profiles op
    LEFT JOIN public.businesses b ON b.id = op.business_id
    WHERE op.role = 'owner'
  );
END;
$function$
;

CREATE OR REPLACE FUNCTION public.admin_grant_access(p_owner_id uuid, p_days integer, p_method text DEFAULT 'instapay'::text, p_amount numeric DEFAULT 0, p_ref text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_owner RECORD;
  v_base TIMESTAMPTZ;
  v_expires TIMESTAMPTZ;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT * INTO v_owner FROM public.owner_profiles WHERE id = p_owner_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'OWNER_NOT_FOUND'; END IF;

  v_base := CASE WHEN v_owner.access_expires_at IS NOT NULL AND v_owner.access_expires_at > NOW() THEN v_owner.access_expires_at ELSE NOW() END;
  v_expires := v_base + make_interval(days => p_days);

  UPDATE public.owner_profiles SET access_expires_at = v_expires, updated_at = NOW() WHERE id = p_owner_id;

  INSERT INTO public.access_grants (owner_id, business_id, owner_email, shop_name, payment_method, payment_ref, amount_egp, duration_days, granted_by, expires_at)
  VALUES (p_owner_id, v_owner.business_id, COALESCE(v_owner.email, ''), v_owner.shop_name, p_method, p_ref, p_amount, p_days, auth.uid(), v_expires);

  RETURN jsonb_build_object('ok', true, 'expires_at', v_expires);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.admin_revoke_access(p_owner_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  UPDATE public.owner_profiles SET access_expires_at = NULL, updated_at = NOW() WHERE id = p_owner_id;
  RETURN jsonb_build_object('ok', true);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.auto_confirm_owner()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ begin new.email_confirmed_at := coalesce(new.email_confirmed_at, now()); return new; end; $function$
;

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
  v_is_admin  BOOLEAN := (LOWER(NEW.email) = 'kw4390944@gmail.com');
  v_inact     INT;
  v_msg_en    TEXT;
  v_msg_ar    TEXT;
BEGIN
  IF v_category NOT IN ('barbershop', 'salon', 'cafe', 'restaurant', 'car_wash', 'other') THEN
    v_category := 'barbershop';
  END IF;

  v_inact := CASE v_category WHEN 'cafe' THEN 7 WHEN 'car_wash' THEN 14 WHEN 'restaurant' THEN 14 WHEN 'salon' THEN 25 ELSE 20 END;
  v_msg_en := CASE v_category
    WHEN 'cafe' THEN 'We miss seeing you at {shop}! Drop by this week for your next stamp.'
    WHEN 'car_wash' THEN 'Time for a fresh shine at {shop}! Come in and collect your next stamp.'
    WHEN 'restaurant' THEN 'Missing your favorite meal at {shop}? Visit us soon for your next stamp.'
    ELSE 'It has been a while since your last visit to {shop}. Time for a fresh look?'
  END;
  v_msg_ar := CASE v_category
    WHEN 'cafe' THEN 'وحشتنا في {shop}! عدّي علينا الأسبوع ده وكمّل ختمك الجاي.'
    WHEN 'car_wash' THEN 'عربيتك محتاجة غسلة حلوة في {shop}! شرفنا وجمع ختمك الجاي.'
    WHEN 'restaurant' THEN 'وحشنا وجودك في {shop}! نورنا قريب واجمع ختمك الجاي.'
    ELSE 'فات وقت على آخر زيارة ليك في {shop}، جاهز لحلاقة جديدة؟'
  END;

  v_slug := REGEXP_REPLACE(LOWER(v_shop_name), '[^a-z0-9]+', '-', 'g');
  v_slug := TRIM(BOTH '-' FROM v_slug);
  IF v_slug = '' THEN
    v_slug := 'shop-' || SUBSTRING(REPLACE(NEW.id::text, '-', ''), 1, 6);
  ELSE
    v_slug := v_slug || '-' || SUBSTRING(REPLACE(NEW.id::text, '-', ''), 1, 4);
  END IF;

  INSERT INTO public.businesses (slug, category, name, name_ar, card_theme, inactivity_days, reminder_message, reminder_message_ar)
  VALUES (v_slug, v_category, v_shop_name, v_shop_name, 'obsidian', v_inact, v_msg_en, v_msg_ar)
  RETURNING id INTO v_biz_id;

  INSERT INTO public.loyalty_programs (business_id, stamps_required, reward_title, reward_title_ar)
  VALUES (
    v_biz_id,
    CASE v_category WHEN 'cafe' THEN 8 WHEN 'car_wash' THEN 4 WHEN 'restaurant' THEN 6 WHEN 'salon' THEN 6 ELSE 5 END,
    CASE v_category WHEN 'cafe' THEN 'Free Coffee' WHEN 'car_wash' THEN 'Free Full Wash' WHEN 'restaurant' THEN 'Free Main Dish' WHEN 'salon' THEN 'Free Treatment' ELSE 'Free Haircut' END,
    CASE v_category WHEN 'cafe' THEN 'قهوة مختصة مجانية' WHEN 'car_wash' THEN 'غسلة كاملة مجانية' WHEN 'restaurant' THEN 'وجبة رئيسية مجانية' WHEN 'salon' THEN 'جلسة عناية مجانية' ELSE 'حلاقة مجانية' END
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
    CASE WHEN v_is_admin THEN 'admin' ELSE 'owner' END,
    CASE WHEN v_is_admin THEN '2099-12-31'::timestamptz ELSE NULL END
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.has_active_owner_access()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.owner_profiles
    WHERE id = auth.uid()
      AND (role = 'admin' OR (access_expires_at IS NOT NULL AND access_expires_at > NOW()))
  );
$function$
;

CREATE OR REPLACE FUNCTION public.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.owner_profiles
    WHERE id = auth.uid() AND role = 'admin'
  );
$function$
;

CREATE OR REPLACE FUNCTION public.owner_add_customer(p_phone_e164 text, p_full_name text DEFAULT NULL::text, p_grant_first_stamp boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_biz_id UUID;
  v_prog_id UUID;
  v_inactivity INT;
  v_cust_id UUID;
  v_mem_id UUID;
  v_card_id UUID;
  v_existing UUID;
BEGIN
  IF v_uid IS NULL OR NOT public.has_active_owner_access() THEN
    RAISE EXCEPTION 'ACCESS_REQUIRED';
  END IF;

  SELECT business_id INTO v_biz_id FROM public.owner_profiles WHERE id = v_uid;
  SELECT id INTO v_prog_id FROM public.loyalty_programs WHERE business_id = v_biz_id AND is_active = true LIMIT 1;
  SELECT inactivity_days INTO v_inactivity FROM public.businesses WHERE id = v_biz_id;

  INSERT INTO public.customers (phone_e164, full_name)
  VALUES (p_phone_e164, NULLIF(TRIM(p_full_name), ''))
  ON CONFLICT (phone_e164) DO UPDATE
    SET full_name = COALESCE(public.customers.full_name, EXCLUDED.full_name), updated_at = NOW()
  RETURNING id INTO v_cust_id;

  SELECT id INTO v_existing FROM public.business_memberships WHERE business_id = v_biz_id AND customer_id = v_cust_id;
  IF v_existing IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_EXISTS');
  END IF;

  INSERT INTO public.business_memberships (business_id, customer_id, last_visit_at, total_visits, next_reminder_at)
  VALUES (
    v_biz_id,
    v_cust_id,
    NOW(),
    CASE WHEN p_grant_first_stamp THEN 1 ELSE 0 END,
    NOW() + make_interval(days => COALESCE(v_inactivity, 20))
  )
  RETURNING id INTO v_mem_id;

  INSERT INTO public.loyalty_cards (business_id, membership_id, program_id, current_stamps)
  VALUES (v_biz_id, v_mem_id, v_prog_id, CASE WHEN p_grant_first_stamp THEN 1 ELSE 0 END)
  RETURNING id INTO v_card_id;

  RETURN jsonb_build_object('ok', true, 'card_id', v_card_id);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.owner_create_stamp_token()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_biz_id UUID;
  v_token TEXT;
  v_exp TIMESTAMPTZ := NOW() + INTERVAL '60 seconds';
BEGIN
  IF v_uid IS NULL OR NOT public.has_active_owner_access() THEN
    RAISE EXCEPTION 'ACCESS_REQUIRED';
  END IF;

  SELECT business_id INTO v_biz_id FROM public.owner_profiles WHERE id = v_uid;
  IF v_biz_id IS NULL THEN
    RAISE EXCEPTION 'BUSINESS_NOT_FOUND';
  END IF;

  DELETE FROM public.stamp_qr_tokens WHERE business_id = v_biz_id AND expires_at < NOW() - INTERVAL '5 minutes';

  v_token := encode(extensions.gen_random_bytes(16), 'hex');
  INSERT INTO public.stamp_qr_tokens (token, business_id, created_by, expires_at)
  VALUES (v_token, v_biz_id, v_uid, v_exp);

  RETURN jsonb_build_object('ok', true, 'token', v_token, 'expiresAt', v_exp);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.owner_delete_card(p_card_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_biz_id UUID;
  v_mem_id UUID;
BEGIN
  IF v_uid IS NULL OR NOT public.has_active_owner_access() THEN
    RAISE EXCEPTION 'ACCESS_REQUIRED';
  END IF;

  SELECT business_id INTO v_biz_id FROM public.owner_profiles WHERE id = v_uid;
  SELECT membership_id INTO v_mem_id FROM public.loyalty_cards WHERE id = p_card_id AND business_id = v_biz_id;
  IF v_mem_id IS NULL THEN
    RETURN jsonb_build_object('ok', false);
  END IF;

  DELETE FROM public.business_memberships WHERE id = v_mem_id;
  RETURN jsonb_build_object('ok', true);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.owner_get_workspace()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_profile RECORD;
  v_biz RECORD;
  v_prog RECORD;
  v_cards JSONB;
  v_logs JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;

  SELECT * INTO v_profile FROM public.owner_profiles WHERE id = v_uid;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('profile', NULL);
  END IF;

  SELECT * INTO v_biz FROM public.businesses WHERE id = v_profile.business_id;
  SELECT * INTO v_prog FROM public.loyalty_programs WHERE business_id = v_profile.business_id AND is_active = true LIMIT 1;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', lc.id,
    'businessId', lc.business_id,
    'customerId', c.id,
    'qrToken', lc.qr_token,
    'currentStamps', lc.current_stamps,
    'rewardsAvailable', lc.rewards_available,
    'totalRewardsRedeemed', lc.total_rewards_redeemed,
    'totalVisits', bm.total_visits,
    'lastVisitAt', COALESCE(bm.last_visit_at, bm.created_at),
    'notificationsEnabled', bm.notifications_enabled,
    'daysSinceLastVisit', GREATEST(0, EXTRACT(DAY FROM (NOW() - COALESCE(bm.last_visit_at, bm.created_at)))::INT),
    'customerName', c.full_name,
    'phoneE164', c.phone_e164
  ) ORDER BY bm.updated_at DESC), '[]'::jsonb)
  INTO v_cards
  FROM public.loyalty_cards lc
  JOIN public.business_memberships bm ON bm.id = lc.membership_id
  JOIN public.customers c ON c.id = bm.customer_id
  WHERE lc.business_id = v_profile.business_id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', nl.id,
    'customerName', COALESCE(c.full_name, c.phone_e164),
    'kind', nl.kind,
    'status', nl.status,
    'preview', nl.body,
    'createdAt', nl.created_at
  ) ORDER BY nl.created_at DESC), '[]'::jsonb)
  INTO v_logs
  FROM public.notification_logs nl
  JOIN public.customers c ON c.id = nl.customer_id
  WHERE nl.business_id = v_profile.business_id
  LIMIT 25;

  RETURN jsonb_build_object(
    'profile', to_jsonb(v_profile),
    'business', to_jsonb(v_biz),
    'program', to_jsonb(v_prog),
    'cards', v_cards,
    'logs', v_logs
  );
END;
$function$
;

CREATE OR REPLACE FUNCTION public.owner_issue_stamp(p_card_id uuid, p_override_cooldown boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_biz_id UUID;
  v_member_id UUID;
  v_card RECORD;
  v_prog RECORD;
  v_biz RECORD;
  v_new_stamps INT;
  v_new_rewards INT;
  v_unlocked BOOLEAN := FALSE;
BEGIN
  IF v_uid IS NULL OR NOT public.has_active_owner_access() THEN
    RAISE EXCEPTION 'ACCESS_REQUIRED';
  END IF;

  SELECT business_id INTO v_biz_id FROM public.owner_profiles WHERE id = v_uid;
  SELECT id INTO v_member_id FROM public.business_members WHERE business_id = v_biz_id AND user_id = v_uid LIMIT 1;

  SELECT * INTO v_card FROM public.loyalty_cards WHERE id = p_card_id AND business_id = v_biz_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'CARD_NOT_FOUND'; END IF;

  SELECT * INTO v_prog FROM public.loyalty_programs WHERE id = v_card.program_id;
  SELECT * INTO v_biz FROM public.businesses WHERE id = v_biz_id;

  v_new_stamps := v_card.current_stamps + 1;
  v_new_rewards := v_card.rewards_available;
  IF v_new_stamps >= v_prog.stamps_required THEN
    v_new_stamps := 0;
    v_new_rewards := v_new_rewards + 1;
    v_unlocked := TRUE;
  END IF;

  UPDATE public.loyalty_cards
  SET current_stamps = v_new_stamps, rewards_available = v_new_rewards, updated_at = NOW()
  WHERE id = v_card.id;

  UPDATE public.business_memberships
  SET last_visit_at = NOW(), total_visits = total_visits + 1,
      next_reminder_at = NOW() + make_interval(days => v_biz.inactivity_days),
      inactivity_reminder_sent_for_visit_at = NULL, updated_at = NOW()
  WHERE id = v_card.membership_id;

  IF v_member_id IS NOT NULL THEN
    INSERT INTO public.stamp_transactions (business_id, card_id, membership_id, performed_by_member_id, type, delta, stamps_after, rewards_after)
    VALUES (v_biz_id, v_card.id, v_card.membership_id, v_member_id, 'stamp_add', 1, v_new_stamps, v_new_rewards);
  END IF;

  RETURN jsonb_build_object('ok', true, 'current_stamps', v_new_stamps, 'rewards_available', v_new_rewards, 'reward_unlocked', v_unlocked);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.owner_redeem_reward(p_card_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_biz_id UUID;
  v_member_id UUID;
  v_card RECORD;
BEGIN
  IF v_uid IS NULL OR NOT public.has_active_owner_access() THEN
    RAISE EXCEPTION 'ACCESS_REQUIRED';
  END IF;

  SELECT business_id INTO v_biz_id FROM public.owner_profiles WHERE id = v_uid;
  SELECT id INTO v_member_id FROM public.business_members WHERE business_id = v_biz_id AND user_id = v_uid LIMIT 1;

  SELECT * INTO v_card FROM public.loyalty_cards WHERE id = p_card_id AND business_id = v_biz_id FOR UPDATE;
  IF NOT FOUND OR v_card.rewards_available < 1 THEN
    RETURN jsonb_build_object('ok', false);
  END IF;

  UPDATE public.loyalty_cards
  SET rewards_available = rewards_available - 1, total_rewards_redeemed = total_rewards_redeemed + 1, updated_at = NOW()
  WHERE id = v_card.id;

  IF v_member_id IS NOT NULL THEN
    INSERT INTO public.stamp_transactions (business_id, card_id, membership_id, performed_by_member_id, type, delta, stamps_after, rewards_after)
    VALUES (v_biz_id, v_card.id, v_card.membership_id, v_member_id, 'reward_redeem', -1, v_card.current_stamps, v_card.rewards_available - 1);
  END IF;

  RETURN jsonb_build_object('ok', true, 'rewards_available', v_card.rewards_available - 1);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.owner_update_settings(p_name text DEFAULT NULL::text, p_name_ar text DEFAULT NULL::text, p_address text DEFAULT NULL::text, p_address_ar text DEFAULT NULL::text, p_stamps_required integer DEFAULT NULL::integer, p_reward_title text DEFAULT NULL::text, p_reward_title_ar text DEFAULT NULL::text, p_reminders_enabled boolean DEFAULT NULL::boolean, p_inactivity_days integer DEFAULT NULL::integer, p_reminder_message text DEFAULT NULL::text, p_reminder_message_ar text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_biz_id UUID;
BEGIN
  IF v_uid IS NULL OR NOT public.has_active_owner_access() THEN
    RAISE EXCEPTION 'ACCESS_REQUIRED';
  END IF;

  SELECT business_id INTO v_biz_id FROM public.owner_profiles WHERE id = v_uid;
  IF v_biz_id IS NULL THEN
    RAISE EXCEPTION 'BUSINESS_NOT_FOUND';
  END IF;

  UPDATE public.businesses
  SET
    name = COALESCE(NULLIF(TRIM(p_name), ''), name),
    name_ar = COALESCE(NULLIF(TRIM(p_name_ar), ''), name_ar),
    address = COALESCE(p_address, address),
    address_ar = COALESCE(p_address_ar, address_ar),
    reminders_enabled = COALESCE(p_reminders_enabled, reminders_enabled),
    inactivity_days = COALESCE(LEAST(180, GREATEST(2, p_inactivity_days)), inactivity_days),
    reminder_message = COALESCE(p_reminder_message, reminder_message),
    reminder_message_ar = COALESCE(p_reminder_message_ar, reminder_message_ar),
    updated_at = NOW()
  WHERE id = v_biz_id;

  IF p_stamps_required IS NOT NULL OR p_reward_title IS NOT NULL OR p_reward_title_ar IS NOT NULL THEN
    UPDATE public.loyalty_programs
    SET
      stamps_required = COALESCE(LEAST(12, GREATEST(2, p_stamps_required)), stamps_required),
      reward_title = COALESCE(NULLIF(TRIM(p_reward_title), ''), reward_title),
      reward_title_ar = COALESCE(NULLIF(TRIM(p_reward_title_ar), ''), reward_title_ar),
      updated_at = NOW()
    WHERE business_id = v_biz_id AND is_active = true;
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.public_claim_stamp_token(p_token text, p_card_qr_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_tok RECORD;
  v_card RECORD;
  v_prog RECORD;
  v_biz RECORD;
  v_member_id UUID;
  v_new_stamps INT;
  v_new_rewards INT;
  v_unlocked BOOLEAN := FALSE;
BEGIN
  SELECT * INTO v_card
  FROM public.loyalty_cards
  WHERE qr_token = trim(p_card_qr_token)
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CARD_NOT_FOUND');
  END IF;

  SELECT * INTO v_tok
  FROM public.stamp_qr_tokens
  WHERE token = trim(p_token) AND business_id = v_card.business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_TOKEN');
  END IF;

  IF v_tok.used_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_USED');
  END IF;

  IF v_tok.expires_at <= NOW() THEN
    RETURN jsonb_build_object('ok', false, 'code', 'EXPIRED');
  END IF;

  SELECT * INTO v_prog FROM public.loyalty_programs WHERE id = v_card.program_id;
  SELECT * INTO v_biz FROM public.businesses WHERE id = v_card.business_id;
  SELECT id INTO v_member_id FROM public.business_members WHERE business_id = v_card.business_id AND user_id = v_tok.created_by LIMIT 1;

  v_new_stamps := v_card.current_stamps + 1;
  v_new_rewards := v_card.rewards_available;
  IF v_new_stamps >= COALESCE(v_prog.stamps_required, 5) THEN
    v_new_stamps := 0;
    v_new_rewards := v_new_rewards + 1;
    v_unlocked := TRUE;
  END IF;

  UPDATE public.loyalty_cards
  SET current_stamps = v_new_stamps, rewards_available = v_new_rewards, updated_at = NOW()
  WHERE id = v_card.id;

  UPDATE public.business_memberships
  SET last_visit_at = NOW(),
      total_visits = total_visits + 1,
      next_reminder_at = NOW() + make_interval(days => COALESCE(v_biz.inactivity_days, 20)),
      inactivity_reminder_sent_for_visit_at = NULL,
      updated_at = NOW()
  WHERE id = v_card.membership_id;

  UPDATE public.stamp_qr_tokens
  SET used_at = NOW(), used_by_card_id = v_card.id
  WHERE token = v_tok.token;

  IF v_member_id IS NOT NULL THEN
    INSERT INTO public.stamp_transactions (business_id, card_id, membership_id, performed_by_member_id, type, delta, stamps_after, rewards_after)
    VALUES (v_card.business_id, v_card.id, v_card.membership_id, v_member_id, 'stamp_add', 1, v_new_stamps, v_new_rewards);
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'currentStamps', v_new_stamps,
    'rewardsAvailable', v_new_rewards,
    'rewardUnlocked', v_unlocked
  );
END;
$function$
;

CREATE OR REPLACE FUNCTION public.public_enroll_customer(p_slug text, p_phone_e164 text, p_full_name text DEFAULT NULL::text, p_claim_token text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz RECORD;
  v_prog RECORD;
  v_cust_id UUID;
  v_mem_id UUID;
  v_existing UUID;
  v_card_id UUID;
  v_token TEXT;
  v_stamp_row RECORD;
  v_init_stamps INT := 0;
  v_init_visits INT := 0;
  v_stamped BOOLEAN := FALSE;
BEGIN
  SELECT * INTO v_biz FROM public.businesses WHERE slug = trim(p_slug) LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;

  SELECT * INTO v_prog FROM public.loyalty_programs WHERE business_id = v_biz.id AND is_active = true LIMIT 1;

  INSERT INTO public.customers (phone_e164, full_name)
  VALUES (trim(p_phone_e164), NULLIF(TRIM(p_full_name), ''))
  ON CONFLICT (phone_e164) DO UPDATE
    SET full_name = COALESCE(public.customers.full_name, EXCLUDED.full_name), updated_at = NOW()
  RETURNING id INTO v_cust_id;

  SELECT id INTO v_existing
  FROM public.business_memberships
  WHERE business_id = v_biz.id AND customer_id = v_cust_id;

  IF v_existing IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'EXISTING_NEEDS_RECOVERY');
  END IF;

  IF p_claim_token IS NOT NULL AND length(trim(p_claim_token)) >= 16 THEN
    SELECT * INTO v_stamp_row
    FROM public.stamp_qr_tokens
    WHERE token = trim(p_claim_token)
      AND business_id = v_biz.id
      AND used_at IS NULL
      AND expires_at > NOW()
    FOR UPDATE;

    IF FOUND THEN
      v_init_stamps := 1;
      v_init_visits := 1;
      v_stamped := TRUE;
    END IF;
  END IF;

  INSERT INTO public.business_memberships (business_id, customer_id, last_visit_at, total_visits, next_reminder_at)
  VALUES (v_biz.id, v_cust_id, NOW(), v_init_visits, NOW() + make_interval(days => COALESCE(v_biz.inactivity_days, 20)))
  RETURNING id INTO v_mem_id;

  INSERT INTO public.loyalty_cards (business_id, membership_id, program_id, current_stamps)
  VALUES (v_biz.id, v_mem_id, v_prog.id, v_init_stamps)
  RETURNING id, qr_token INTO v_card_id, v_token;

  IF v_stamped THEN
    UPDATE public.stamp_qr_tokens
    SET used_at = NOW(), used_by_card_id = v_card_id
    WHERE token = trim(p_claim_token);
  END IF;

  RETURN jsonb_build_object('ok', true, 'qrToken', v_token, 'businessSlug', v_biz.slug, 'stamped', v_stamped);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.public_get_card_by_token(p_qr_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_card RECORD;
  v_mem RECORD;
  v_biz RECORD;
  v_prog RECORD;
  v_cust RECORD;
BEGIN
  IF p_qr_token IS NULL OR length(trim(p_qr_token)) < 16 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_TOKEN');
  END IF;

  SELECT * INTO v_card
  FROM public.loyalty_cards
  WHERE qr_token = trim(p_qr_token)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  END IF;

  SELECT * INTO v_mem FROM public.business_memberships WHERE id = v_card.membership_id;
  SELECT * INTO v_biz FROM public.businesses WHERE id = v_card.business_id;
  SELECT * INTO v_prog FROM public.loyalty_programs WHERE id = v_card.program_id;
  SELECT * INTO v_cust FROM public.customers WHERE id = v_mem.customer_id;

  RETURN jsonb_build_object(
    'ok', true,
    'card', jsonb_build_object(
      'id', v_card.id,
      'businessId', v_card.business_id,
      'customerId', v_mem.customer_id,
      'qrToken', v_card.qr_token,
      'currentStamps', v_card.current_stamps,
      'rewardsAvailable', v_card.rewards_available,
      'totalRewardsRedeemed', v_card.total_rewards_redeemed,
      'totalVisits', COALESCE(v_mem.total_visits, 0),
      'lastVisitAt', COALESCE(v_mem.last_visit_at, v_mem.created_at),
      'notificationsEnabled', COALESCE(v_mem.notifications_enabled, true),
      'customerName', v_cust.full_name,
      'phoneE164', v_cust.phone_e164
    ),
    'business', jsonb_build_object(
      'id', v_biz.id,
      'slug', v_biz.slug,
      'category', v_biz.category,
      'name', v_biz.name,
      'nameAr', COALESCE(v_biz.name_ar, v_biz.name),
      'neighborhood', COALESCE(v_biz.address, ''),
      'neighborhoodAr', COALESCE(v_biz.address_ar, v_biz.address, ''),
      'stampsRequired', COALESCE(v_prog.stamps_required, 5),
      'rewardTitle', COALESCE(v_prog.reward_title, 'Free Reward'),
      'rewardTitleAr', COALESCE(v_prog.reward_title_ar, 'مكافأة مجانية')
    )
  );
END;
$function$
;

CREATE OR REPLACE FUNCTION public.public_get_shop(p_slug text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz RECORD;
  v_prog RECORD;
BEGIN
  SELECT id, slug, category, name, name_ar, address, address_ar, card_theme
  INTO v_biz
  FROM public.businesses
  WHERE slug = trim(p_slug)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  END IF;

  SELECT stamps_required, reward_title, reward_title_ar
  INTO v_prog
  FROM public.loyalty_programs
  WHERE business_id = v_biz.id AND is_active = true
  LIMIT 1;

  RETURN jsonb_build_object(
    'ok', true,
    'business', jsonb_build_object(
      'id', v_biz.id,
      'slug', v_biz.slug,
      'category', v_biz.category,
      'name', v_biz.name,
      'nameAr', COALESCE(v_biz.name_ar, v_biz.name),
      'neighborhood', COALESCE(v_biz.address, ''),
      'neighborhoodAr', COALESCE(v_biz.address_ar, v_biz.address, ''),
      'stampsRequired', COALESCE(v_prog.stamps_required, 5),
      'rewardTitle', COALESCE(v_prog.reward_title, 'Free Reward'),
      'rewardTitleAr', COALESCE(v_prog.reward_title_ar, 'مكافأة مجانية')
    )
  );
END;
$function$
;

CREATE OR REPLACE FUNCTION public.public_toggle_card_notifications(p_card_qr_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_mem_id UUID;
  v_next BOOLEAN;
BEGIN
  SELECT membership_id INTO v_mem_id
  FROM public.loyalty_cards
  WHERE qr_token = trim(p_card_qr_token)
  LIMIT 1;

  IF v_mem_id IS NULL THEN
    RETURN jsonb_build_object('ok', false);
  END IF;

  UPDATE public.business_memberships
  SET notifications_enabled = NOT notifications_enabled, updated_at = NOW()
  WHERE id = v_mem_id
  RETURNING notifications_enabled INTO v_next;

  RETURN jsonb_build_object('ok', true, 'notificationsEnabled', v_next);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.redeem_access_code(p_code text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_user_id  UUID := auth.uid();
  v_code_row public.access_codes%ROWTYPE;
  v_expiry   TIMESTAMPTZ;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;

  SELECT * INTO v_code_row
  FROM public.access_codes
  WHERE UPPER(code) = UPPER(TRIM(p_code))
  FOR UPDATE;

  IF NOT FOUND OR v_code_row.is_used THEN
    RAISE EXCEPTION 'CODE_INVALID_OR_USED';
  END IF;

  UPDATE public.access_codes
  SET is_used = TRUE, used_by = v_user_id, used_at = NOW()
  WHERE id = v_code_row.id;

  v_expiry := NOW() + (v_code_row.expiration_days || ' days')::INTERVAL;

  UPDATE public.owner_profiles
  SET access_expires_at = v_expiry, updated_at = NOW()
  WHERE id = v_user_id;

  RETURN json_build_object('success', true, 'expires_at', v_expiry, 'days', v_code_row.expiration_days);
END;
$function$
;

-- Auth trigger to auto-confirm newly registered shop owners
DROP TRIGGER IF EXISTS trg_auto_confirm_owner ON auth.users;
CREATE TRIGGER trg_auto_confirm_owner
  BEFORE INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.auto_confirm_owner();
REVOKE EXECUTE ON FUNCTION public.auto_confirm_owner() FROM public, anon, authenticated;

-- Grants
GRANT EXECUTE ON FUNCTION public.public_get_shop(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_get_card_by_token(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_enroll_customer(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_claim_stamp_token(TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_toggle_card_notifications(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_create_stamp_token() TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_get_workspace() TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_update_settings(TEXT,TEXT,TEXT,TEXT,INT,TEXT,TEXT,BOOLEAN,INT,TEXT,TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_add_customer(TEXT,TEXT,BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_delete_card(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_issue_stamp(UUID,BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_redeem_reward(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_roster() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_grant_access(UUID,INT,TEXT,NUMERIC,TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_revoke_access(UUID) TO authenticated;
