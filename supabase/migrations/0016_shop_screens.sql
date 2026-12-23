-- The shop owner's screens: settings, home page, customers, activity log.
-- Runs after 0014 and 0015. Safe to run again; the app from before it keeps working.
BEGIN;

-- ---------------------------------------------------------------- shop details

-- WhatsApp messages sent by hand that are not absence reminders
ALTER TABLE public.notification_logs DROP CONSTRAINT IF EXISTS notification_logs_kind_check;
ALTER TABLE public.notification_logs ADD CONSTRAINT notification_logs_kind_check
  CHECK (kind IN ('inactivity_reminder', 'miss_you', 'reward_unlocked', 'birthday', 'stamp_added', 'almost_there', 'gift_waiting'));

-- Shops of type "other" were given a free haircut as their gift. Those with no customers yet write their own.
UPDATE public.loyalty_programs lp SET reward_title = '', reward_title_ar = ''
FROM public.businesses b
WHERE b.id = lp.business_id AND b.category = 'other' AND lp.reward_title_ar = 'حلاقة مجانية'
  AND NOT EXISTS (SELECT 1 FROM public.business_memberships bm WHERE bm.business_id = b.id);
UPDATE public.businesses
SET reminder_message_ar = 'وحشتنا في {shop}! مستنيينك الأسبوع ده تكمّل الختم الجاي.',
    reminder_message = 'It has been a while since your last visit to {shop}. Come by this week for your next stamp.'
WHERE category = 'other' AND reminder_message_ar = 'فات وقت على آخر زيارة ليك في {shop}، جاهز لحلاقة جديدة؟';

-- One word everywhere: كارت
ALTER TABLE public.businesses ALTER COLUMN miss_you_message_ar SET DEFAULT 'وحشتنا جدًا في {shop}! كارتك مستنيك، عدّي علينا في أي وقت.';
UPDATE public.businesses SET miss_you_message_ar = 'وحشتنا جدًا في {shop}! كارتك مستنيك، عدّي علينا في أي وقت.'
WHERE miss_you_message_ar = 'وحشتنا جدًا في {shop}! بطاقتك مستنياك، عدّي علينا في أي وقت.';

CREATE OR REPLACE FUNCTION public.walaa_latin_digits(p TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp'
AS $$ SELECT translate(p, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789') $$;

DROP FUNCTION IF EXISTS public.owner_update_settings(TEXT, TEXT, TEXT, TEXT, INT, TEXT, TEXT, BOOLEAN, INT, TEXT, TEXT);

-- NULL leaves a field as it is; an empty text clears it (not for names, gift and messages).
-- p_double_stamp_day: 0 = Sunday .. 6 = Saturday, -1 switches it off.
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
    -- GREATEST skips NULL: without the check, anything saved alone would also save a 2 here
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
      AND lc.current_stamps > 0 AND lc.stamps_required IS NULL AND v_new <> lp.stamps_required;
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

-- What the dashboard needs besides the workspace: subscription end, contact details, card switches
CREATE OR REPLACE FUNCTION public.owner_get_shop_info()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz UUID := public.walaa_require();
  v_owner BOOLEAN;
  b public.businesses;
  lp public.loyalty_programs;
BEGIN
  SELECT is_owner INTO v_owner FROM public.walaa_actor();
  SELECT * INTO b FROM public.businesses WHERE id = v_biz;
  SELECT * INTO lp FROM public.loyalty_programs WHERE business_id = v_biz AND is_active LIMIT 1;
  RETURN jsonb_build_object(
    'ok', true,
    'accessExpiresAt', CASE WHEN v_owner THEN (SELECT access_expires_at FROM public.owner_profiles WHERE id = auth.uid()) END,
    'phone', b.phone,
    'address', b.address, 'addressAr', b.address_ar,
    'openingHours', b.opening_hours, 'openingHoursAr', b.opening_hours_ar,
    'mapUrl', b.map_url,
    'googleReviewUrl', b.google_review_url,
    'logoUrl', b.logo_url,
    'doubleStampDay', b.double_stamp_day,
    'firstStampGift', b.first_stamp_gift,
    'referralEnabled', b.referral_enabled,
    'giftSet', btrim(COALESCE(lp.reward_title_ar, '')) <> '' OR public.walaa_has_feature(v_biz, 'service_stamps'),
    'openCards', (SELECT COUNT(*) FROM public.loyalty_cards lc JOIN public.business_memberships bm ON bm.id = lc.membership_id
                  WHERE lc.business_id = v_biz AND lc.current_stamps > 0 AND bm.hidden_at IS NULL));
END;
$function$;

-- ------------------------------------------------------------------ customers

-- pending: joined, never stamped. new: up to 2 visits. late: past their own usual time (or the
-- shop's number of days). away: twice that. regular: everyone else.
CREATE OR REPLACE FUNCTION public.walaa_customer_status(b public.businesses, bm public.business_memberships)
RETURNS TEXT LANGUAGE sql STABLE SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN bm.pending THEN 'pending'
    WHEN x.at < NOW() - make_interval(days => x.days * 2) THEN 'away'
    WHEN x.at < NOW() - make_interval(days => x.days)
         OR (bm.pattern_regular AND bm.next_expected_at <= NOW() - INTERVAL '30 minutes'
             AND x.at < bm.next_expected_at - INTERVAL '3 hours') THEN 'late'
    WHEN bm.total_visits <= 2 THEN 'new'
    ELSE 'regular' END
  FROM (SELECT COALESCE(bm.last_visit_at, bm.created_at) AS at,
               CASE WHEN b.smart_reminders AND bm.pattern_visits >= 3 AND bm.usual_gap_days IS NOT NULL
                    THEN GREATEST(2, LEAST(180, ceil(bm.usual_gap_days + GREATEST(1, bm.usual_gap_days * 0.25))))::INT
                    ELSE b.inactivity_days END AS days) x;
$function$;

-- Stamps that buy the cheapest gift (stamps per service), else NULL
CREATE OR REPLACE FUNCTION public.walaa_cheapest_gift(p_biz UUID)
RETURNS INT LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE WHEN public.walaa_has_feature(p_biz, 'service_stamps')
              THEN (SELECT MIN(cost_stamps) FROM public.shop_gifts WHERE business_id = p_biz) END;
$function$;

CREATE OR REPLACE FUNCTION public.owner_list_customers(p_query text DEFAULT '', p_filter text DEFAULT 'all', p_offset integer DEFAULT 0, p_limit integer DEFAULT 50)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz UUID := public.walaa_require('view_customers');
  b public.businesses;
  v_q TEXT := lower(btrim(public.walaa_latin_digits(COALESCE(p_query, ''))));
  v_digits TEXT;
  v_like TEXT;
  v_cheapest INT := public.walaa_cheapest_gift(v_biz);
  v_out JSONB;
BEGIN
  SELECT * INTO b FROM public.businesses WHERE id = v_biz;
  v_digits := ltrim(regexp_replace(v_q, '[^0-9]', '', 'g'), '0');
  IF length(v_digits) < 3 THEN v_digits := NULL; END IF;
  v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  WITH people AS MATERIALIZED (
    SELECT lc.id, COALESCE(bm.last_visit_at, bm.created_at) AS seen, bm.hidden_at,
           public.walaa_customer_status(b, bm) AS status,
           (lc.rewards_available > 0 OR (v_cheapest IS NOT NULL AND lc.current_stamps >= v_cheapest)) AS gift
    FROM public.loyalty_cards lc
    JOIN public.business_memberships bm ON bm.id = lc.membership_id
    JOIN public.customers c ON c.id = bm.customer_id
    WHERE lc.business_id = v_biz
      AND (v_q = '' OR lower(COALESCE(bm.display_name, '')) LIKE v_like
           OR (v_digits IS NOT NULL AND c.phone_e164 LIKE '%' || v_digits || '%')
           OR upper(replace(v_q, '-', '')) = lc.stamp_code)
  ), chosen AS (
    SELECT id, seen, status, hidden_at FROM people
    WHERE CASE COALESCE(p_filter, 'all')
            WHEN 'hidden' THEN hidden_at IS NOT NULL
            WHEN 'all' THEN hidden_at IS NULL
            WHEN 'gift' THEN hidden_at IS NULL AND gift
            ELSE hidden_at IS NULL AND status = p_filter END
  ), page AS (
    SELECT * FROM chosen ORDER BY seen DESC, id
    OFFSET GREATEST(0, COALESCE(p_offset, 0)) LIMIT LEAST(100, GREATEST(1, COALESCE(p_limit, 50)))
  )
  SELECT jsonb_build_object(
    'ok', true,
    'total', (SELECT COUNT(*) FROM chosen),
    'counts', (SELECT jsonb_build_object(
        'all', COUNT(*) FILTER (WHERE hidden_at IS NULL),
        'new', COUNT(*) FILTER (WHERE hidden_at IS NULL AND status = 'new'),
        'regular', COUNT(*) FILTER (WHERE hidden_at IS NULL AND status = 'regular'),
        'late', COUNT(*) FILTER (WHERE hidden_at IS NULL AND status = 'late'),
        'away', COUNT(*) FILTER (WHERE hidden_at IS NULL AND status = 'away'),
        'gift', COUNT(*) FILTER (WHERE hidden_at IS NULL AND gift),
        'hidden', COUNT(*) FILTER (WHERE hidden_at IS NOT NULL)) FROM people),
    'cards', COALESCE((SELECT jsonb_agg(public.walaa_card_json(lc, bm, c) || jsonb_build_object('status', page.status)
                              ORDER BY page.seen DESC, page.id)
                       FROM page
                       JOIN public.loyalty_cards lc ON lc.id = page.id
                       JOIN public.business_memberships bm ON bm.id = lc.membership_id
                       JOIN public.customers c ON c.id = bm.customer_id), '[]'::jsonb))
  INTO v_out;
  RETURN v_out;
END;
$function$;

CREATE OR REPLACE FUNCTION public.owner_get_customer(p_card_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz UUID := public.walaa_require('view_customers');
  b public.businesses;
  lc public.loyalty_cards;
  bm public.business_memberships;
  c public.customers;
BEGIN
  SELECT * INTO lc FROM public.loyalty_cards WHERE id = p_card_id AND business_id = v_biz;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;
  SELECT * INTO bm FROM public.business_memberships WHERE id = lc.membership_id;
  SELECT * INTO c FROM public.customers WHERE id = bm.customer_id;
  SELECT * INTO b FROM public.businesses WHERE id = v_biz;

  RETURN jsonb_build_object(
    'ok', true,
    'card', public.walaa_card_json(lc, bm, c) || jsonb_build_object('status', public.walaa_customer_status(b, bm)),
    'usualMinute', CASE WHEN bm.pattern_regular THEN bm.usual_minute END,
    'joinedVia', bm.joined_via,
    -- The last 6 months, oldest first: visits in each
    'months', (SELECT jsonb_agg(jsonb_build_object('month', to_char(m, 'YYYY-MM'), 'visits',
                 (SELECT COUNT(*) FROM public.stamp_transactions st
                  WHERE st.card_id = lc.id AND public.walaa_is_visit(st.type, st.source, st.reversed_at)
                    AND st.created_at >= m AT TIME ZONE 'Africa/Cairo'
                    AND st.created_at < (m + INTERVAL '1 month') AT TIME ZONE 'Africa/Cairo')) ORDER BY m)
               FROM generate_series(date_trunc('month', NOW() AT TIME ZONE 'Africa/Cairo') - INTERVAL '5 months',
                                    date_trunc('month', NOW() AT TIME ZONE 'Africa/Cairo'), INTERVAL '1 month') m),
    'gifts', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'titleAr', r.title_ar,
                                'earnedAt', r.earned_at, 'redeemedAt', r.redeemed_at) ORDER BY r.earned_at DESC)
                       FROM (SELECT * FROM public.card_rewards WHERE card_id = lc.id ORDER BY earned_at DESC LIMIT 50) r), '[]'::jsonb),
    'history', COALESCE((SELECT jsonb_agg(h.ev ORDER BY h.at DESC) FROM (
                 SELECT st.created_at AS at, jsonb_build_object(
                   'id', st.id, 'at', st.created_at,
                   'kind', CASE WHEN st.type = 'reward_redeem' THEN 'redeem' ELSE 'stamp' END,
                   'delta', st.delta, 'stampsAfter', st.stamps_after, 'source', st.source, 'details', st.details,
                   'giftTitle', (SELECT r.title FROM public.card_rewards r WHERE r.redeemed_tx_id = st.id LIMIT 1),
                   'giftTitleAr', (SELECT r.title_ar FROM public.card_rewards r WHERE r.redeemed_tx_id = st.id LIMIT 1),
                   'memberName', m.display_name,
                   'reversedAt', st.reversed_at,
                   'reversedByName', rm.display_name) AS ev
                 FROM public.stamp_transactions st
                 LEFT JOIN public.business_members m ON m.id = st.performed_by_member_id
                 LEFT JOIN public.business_members rm ON rm.id = st.reversed_by_member_id
                 WHERE st.card_id = lc.id AND st.type IN ('stamp_add', 'reward_redeem')
                 ORDER BY st.created_at DESC LIMIT 100) h), '[]'::jsonb));
END;
$function$;

-- NULL leaves a field as it is. An empty name or note clears it.
CREATE OR REPLACE FUNCTION public.owner_update_customer(p_card_id uuid, p_name text DEFAULT NULL, p_phone text DEFAULT NULL, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz UUID := public.walaa_require('view_customers');
  v_mem public.business_memberships;
  v_old public.customers;
  v_target UUID;
  v_clash RECORD;
BEGIN
  IF p_name IS NOT NULL OR p_phone IS NOT NULL THEN
    PERFORM public.walaa_require('add_customers');
  END IF;
  SELECT bm.* INTO v_mem FROM public.business_memberships bm
  JOIN public.loyalty_cards lc ON lc.membership_id = bm.id
  WHERE lc.id = p_card_id AND bm.business_id = v_biz FOR UPDATE OF bm;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;

  IF p_phone IS NOT NULL THEN
    IF p_phone !~ '^\+[1-9][0-9]{7,14}$' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PHONE');
    END IF;
    SELECT * INTO v_old FROM public.customers WHERE id = v_mem.customer_id;
    IF p_phone <> v_old.phone_e164 THEN
      SELECT id INTO v_target FROM public.customers WHERE phone_e164 = p_phone;
      IF v_target IS NOT NULL THEN
        SELECT bm.display_name, bm.hidden_at, lc.id AS card_id INTO v_clash
        FROM public.business_memberships bm LEFT JOIN public.loyalty_cards lc ON lc.membership_id = bm.id
        WHERE bm.business_id = v_biz AND bm.customer_id = v_target;
        IF FOUND THEN
          RETURN jsonb_build_object('ok', false, 'code', 'PHONE_TAKEN', 'name', v_clash.display_name,
                                    'cardId', v_clash.card_id, 'hidden', v_clash.hidden_at IS NOT NULL);
        END IF;
      ELSIF NOT EXISTS (SELECT 1 FROM public.business_memberships WHERE customer_id = v_old.id AND id <> v_mem.id) THEN
        UPDATE public.customers SET phone_e164 = p_phone, updated_at = NOW() WHERE id = v_old.id;
      ELSE
        -- Other shops know this person by the old number: only this shop's card moves
        INSERT INTO public.customers (phone_e164) VALUES (p_phone) RETURNING id INTO v_target;
      END IF;
      IF v_target IS NOT NULL THEN
        UPDATE public.business_memberships SET customer_id = v_target WHERE id = v_mem.id;
        UPDATE public.notification_logs SET customer_id = v_target WHERE membership_id = v_mem.id;
        DELETE FROM public.customers c WHERE c.id = v_old.id
          AND NOT EXISTS (SELECT 1 FROM public.business_memberships bm WHERE bm.customer_id = c.id);
      END IF;
    END IF;
  END IF;

  UPDATE public.business_memberships
  SET display_name = CASE WHEN p_name IS NULL THEN display_name ELSE NULLIF(left(btrim(p_name), 60), '') END,
      note = CASE WHEN p_note IS NULL THEN note ELSE NULLIF(left(btrim(p_note), 500), '') END
  WHERE id = v_mem.id;
  RETURN jsonb_build_object('ok', true);
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('ok', false, 'code', 'PHONE_TAKEN');
END;
$function$;

-- "Delete" now hides: the customer leaves the lists, their visits stay in the reports
CREATE OR REPLACE FUNCTION public.owner_delete_card(p_card_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz UUID := public.walaa_require('delete_customers');
BEGIN
  UPDATE public.business_memberships bm SET hidden_at = COALESCE(bm.hidden_at, NOW())
  FROM public.loyalty_cards lc
  WHERE lc.id = p_card_id AND lc.membership_id = bm.id AND bm.business_id = v_biz;
  RETURN jsonb_build_object('ok', FOUND);
END;
$function$;

CREATE OR REPLACE FUNCTION public.owner_restore_card(p_card_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz UUID := public.walaa_require('delete_customers');
BEGIN
  UPDATE public.business_memberships bm SET hidden_at = NULL
  FROM public.loyalty_cards lc
  WHERE lc.id = p_card_id AND lc.membership_id = bm.id AND bm.business_id = v_biz;
  RETURN jsonb_build_object('ok', FOUND);
END;
$function$;

-- p_kind: NULL = absence reminder, 'almost' = one stamp left, 'gift' = a gift is waiting (these two are not reminders)
DROP FUNCTION IF EXISTS public.owner_mark_whatsapp_reminded(UUID);
CREATE OR REPLACE FUNCTION public.owner_mark_whatsapp_reminded(p_card_id uuid, p_kind text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz_id UUID := public.walaa_require('send_reminders');
  v_card public.loyalty_cards;
  v_mem public.business_memberships;
  v_biz public.businesses;
  v_stage INT;
  v_visit TIMESTAMPTZ;
  v_shop TEXT;
  v_gift TEXT;
BEGIN
  IF NOT public.walaa_has_feature(v_biz_id, 'reminders') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'FEATURE_OFF');
  END IF;
  IF p_kind IS NOT NULL AND p_kind NOT IN ('almost', 'gift') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_KIND');
  END IF;
  SELECT * INTO v_card FROM public.loyalty_cards WHERE id = p_card_id AND business_id = v_biz_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CARD_NOT_FOUND');
  END IF;
  SELECT * INTO v_mem FROM public.business_memberships WHERE id = v_card.membership_id FOR UPDATE;
  SELECT * INTO v_biz FROM public.businesses WHERE id = v_biz_id;
  v_shop := COALESCE(NULLIF(v_biz.name_ar, ''), v_biz.name);

  IF p_kind IS NOT NULL THEN
    IF p_kind = 'gift' THEN
      SELECT title_ar INTO v_gift FROM public.card_rewards WHERE card_id = v_card.id AND redeemed_at IS NULL ORDER BY earned_at LIMIT 1;
    ELSE
      SELECT NULLIF(reward_title_ar, '') INTO v_gift FROM public.loyalty_programs WHERE id = v_card.program_id;
    END IF;
    IF public.walaa_has_feature(v_biz_id, 'service_stamps') THEN v_gift := NULL; END IF;
    INSERT INTO public.notification_logs (business_id, membership_id, customer_id, channel, kind, status, title, body, sent_at)
    VALUES (v_biz_id, v_mem.id, v_mem.customer_id, 'whatsapp',
            CASE p_kind WHEN 'gift' THEN 'gift_waiting' ELSE 'almost_there' END, 'sent', v_shop,
            CASE p_kind WHEN 'gift' THEN 'هديتك جاهزة: ' ELSE 'قرّبت من هديتك: ' END || COALESCE(v_gift, v_shop), NOW());
    RETURN jsonb_build_object('ok', true);
  END IF;

  SELECT rp.stage INTO v_stage FROM public.walaa_reminder_plan(v_biz, v_mem) rp;
  v_visit := COALESCE(v_mem.last_visit_at, v_mem.created_at);
  UPDATE public.business_memberships
  SET last_reminder_sent_at = NOW(),
      miss_you_sent_for_visit_at = CASE WHEN v_stage = 2 THEN v_visit ELSE miss_you_sent_for_visit_at END,
      inactivity_reminder_sent_for_visit_at = CASE WHEN v_stage = 2 THEN inactivity_reminder_sent_for_visit_at ELSE v_visit END
  WHERE id = v_mem.id;

  INSERT INTO public.notification_logs (business_id, membership_id, customer_id, channel, kind, status, title, body, sent_at)
  VALUES (v_biz_id, v_mem.id, v_mem.customer_id, 'whatsapp',
          CASE WHEN v_stage = 2 THEN 'miss_you' ELSE 'inactivity_reminder' END, 'sent', v_shop,
          replace(CASE WHEN v_stage = 2 THEN v_biz.miss_you_message_ar ELSE v_biz.reminder_message_ar END, '{shop}', v_shop), NOW());

  RETURN jsonb_build_object('ok', true, 'stage', CASE WHEN v_stage = 2 THEN 2 ELSE 1 END);
END;
$function$;

-- ------------------------------------------------------------------ home page

CREATE OR REPLACE FUNCTION public.walaa_day_numbers(p_biz UUID, p_from TIMESTAMPTZ, p_to TIMESTAMPTZ)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT jsonb_build_object(
    'visits', COUNT(DISTINCT card_id) FILTER (WHERE public.walaa_is_visit(type, source, reversed_at)),
    'stamps', COALESCE(SUM(delta) FILTER (WHERE type = 'stamp_add'), 0),
    'gifts', COUNT(*) FILTER (WHERE type = 'reward_redeem'),
    'newClients', (SELECT COUNT(*) FROM public.business_memberships bm
                   WHERE bm.business_id = p_biz AND NOT bm.pending AND bm.created_at >= p_from AND bm.created_at < p_to))
  FROM public.stamp_transactions
  WHERE business_id = p_biz AND reversed_at IS NULL AND created_at >= p_from AND created_at < p_to;
$function$;

CREATE OR REPLACE FUNCTION public.owner_get_overview()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz UUID := public.walaa_require('view_reports', 'send_reminders');
  b public.businesses;
  v_service BOOLEAN;
  v_cheapest INT := public.walaa_cheapest_gift(v_biz);
  v_program INT;
  v_today TIMESTAMPTZ := date_trunc('day', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo';
  v_late JSONB;
  v_almost JSONB;
  v_gifts JSONB;
BEGIN
  SELECT * INTO b FROM public.businesses WHERE id = v_biz;
  v_service := public.walaa_has_feature(v_biz, 'service_stamps');
  SELECT stamps_required INTO v_program FROM public.loyalty_programs WHERE business_id = v_biz AND is_active LIMIT 1;

  -- Past their usual time (30 min grace) or past the shop's number of days, and not written to yet
  SELECT jsonb_build_object('n', COUNT(*), 'rows', COALESCE(jsonb_agg(
           public.walaa_card_json(x.lc, x.bm, x.c) || jsonb_build_object(
             'expectedAt', x.due, 'usualMinute', CASE WHEN (x.bm).pattern_regular THEN (x.bm).usual_minute END,
             'usualGapDays', (x.bm).usual_gap_days, 'patternVisits', (x.bm).pattern_visits,
             'reminderStage', x.stage, 'reminderDays', x.days, 'reminderLearned', x.learned)
           ORDER BY x.k) FILTER (WHERE x.k <= 100), '[]'::jsonb))
  INTO v_late
  FROM (
    SELECT d.due, row_number() OVER (ORDER BY d.due DESC) AS k, lc, bm, c, rp.stage, rp.days, rp.learned
    FROM public.business_memberships bm
    JOIN public.loyalty_cards lc ON lc.membership_id = bm.id
    JOIN public.customers c ON c.id = bm.customer_id
    CROSS JOIN LATERAL public.walaa_reminder_plan(b, bm) rp
    CROSS JOIN LATERAL (
      SELECT CASE WHEN rp.stage = 1 AND bm.pattern_regular AND bm.next_expected_at <= now() - INTERVAL '30 minutes'
                       AND bm.next_expected_at >= now() - INTERVAL '45 days'
                       AND COALESCE(bm.last_visit_at, bm.created_at) < bm.next_expected_at - INTERVAL '3 hours'
                  THEN bm.next_expected_at
                  WHEN rp.stage > 0 AND rp.due_at <= now() THEN rp.due_at END AS due) d
    WHERE bm.business_id = v_biz AND bm.hidden_at IS NULL AND NOT bm.pending AND d.due IS NOT NULL
      AND (bm.last_reminder_sent_at IS NULL
           OR bm.last_reminder_sent_at < now() - make_interval(days => b.min_days_between_reminders)
           OR bm.last_reminder_sent_at < bm.last_visit_at)
  ) x;

  -- One stamp from the gift (by service: two or fewer), not here today and not told since their last visit
  SELECT jsonb_build_object('n', COUNT(*), 'rows', COALESCE(jsonb_agg(public.walaa_card_json(x.lc, x.bm, x.c) ORDER BY x.k) FILTER (WHERE x.k <= 30), '[]'::jsonb))
  INTO v_almost
  FROM (
    SELECT row_number() OVER (ORDER BY bm.last_visit_at DESC NULLS LAST) AS k, lc, bm, c
    FROM public.loyalty_cards lc
    JOIN public.business_memberships bm ON bm.id = lc.membership_id
    JOIN public.customers c ON c.id = bm.customer_id
    WHERE lc.business_id = v_biz AND bm.hidden_at IS NULL AND NOT bm.pending
      AND COALESCE(bm.last_visit_at, bm.created_at) < v_today
      AND CASE WHEN v_service THEN lc.current_stamps < v_cheapest AND lc.current_stamps >= GREATEST(1, v_cheapest - 2)
               ELSE lc.current_stamps > 0 AND lc.current_stamps = COALESCE(lc.stamps_required, v_program) - 1 END
      AND NOT EXISTS (SELECT 1 FROM public.notification_logs nl WHERE nl.membership_id = bm.id AND nl.kind = 'almost_there'
                      AND nl.created_at > COALESCE(bm.last_visit_at, bm.created_at))
  ) x;

  SELECT jsonb_build_object('n', COUNT(*), 'rows', COALESCE(jsonb_agg(public.walaa_card_json(x.lc, x.bm, x.c) ORDER BY x.k) FILTER (WHERE x.k <= 30), '[]'::jsonb))
  INTO v_gifts
  FROM (
    SELECT row_number() OVER (ORDER BY bm.last_visit_at DESC NULLS LAST) AS k, lc, bm, c
    FROM public.loyalty_cards lc
    JOIN public.business_memberships bm ON bm.id = lc.membership_id
    JOIN public.customers c ON c.id = bm.customer_id
    WHERE lc.business_id = v_biz AND bm.hidden_at IS NULL
      AND COALESCE(bm.last_visit_at, bm.created_at) < v_today
      AND (lc.rewards_available > 0 OR (v_cheapest IS NOT NULL AND lc.current_stamps >= v_cheapest))
      AND NOT EXISTS (SELECT 1 FROM public.notification_logs nl WHERE nl.membership_id = bm.id AND nl.kind = 'gift_waiting'
                      AND nl.created_at > COALESCE(bm.last_visit_at, bm.created_at))
  ) x;

  RETURN jsonb_build_object(
    'today', public.walaa_day_numbers(v_biz, v_today, 'infinity'),
    'lastWeek', public.walaa_day_numbers(v_biz, v_today - INTERVAL '7 days', now() - INTERVAL '7 days'),
    'late', v_late->'rows', 'lateTotal', v_late->'n',
    'almost', v_almost->'rows', 'almostTotal', v_almost->'n',
    'gifts', v_gifts->'rows', 'giftsTotal', v_gifts->'n',
    'regulars', (SELECT COUNT(*) FROM public.business_memberships WHERE business_id = v_biz AND pattern_regular AND hidden_at IS NULL),
    'now', now()
  );
END;
$function$;

-- --------------------------------------------------------------- activity log

CREATE OR REPLACE FUNCTION public.owner_get_activity(p_before timestamp with time zone DEFAULT NULL, p_limit integer DEFAULT 40, p_member uuid DEFAULT NULL, p_day date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz UUID := public.walaa_require('view_reports');
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 40), 1), 100);
  v_from TIMESTAMPTZ := '-infinity';
  v_to TIMESTAMPTZ := 'infinity';
  v_events JSONB;
BEGIN
  IF p_day IS NOT NULL THEN
    v_from := p_day::TIMESTAMP AT TIME ZONE 'Africa/Cairo';
    v_to := (p_day + 1)::TIMESTAMP AT TIME ZONE 'Africa/Cairo';
  END IF;
  IF p_before IS NOT NULL AND p_before < v_to THEN
    v_to := p_before;
  END IF;

  WITH stamps AS (
    SELECT st.created_at AS at,
           jsonb_build_object(
             'id', st.id,
             'at', st.created_at,
             'kind', CASE WHEN st.type = 'reward_redeem' THEN 'redeem' ELSE 'stamp' END,
             'cardId', st.card_id,
             'customerName', bm.display_name,
             'phone', c.phone_e164,
             'memberId', st.performed_by_member_id,
             'memberName', m.display_name,
             'memberRole', m.role,
             'source', st.source,
             'delta', st.delta,
             'stampsAfter', st.stamps_after,
             'rewardsAfter', st.rewards_after,
             'details', st.details,
             'giftTitle', (SELECT r.title FROM public.card_rewards r WHERE r.redeemed_tx_id = st.id LIMIT 1),
             'giftTitleAr', (SELECT r.title_ar FROM public.card_rewards r WHERE r.redeemed_tx_id = st.id LIMIT 1),
             'tooSoon', st.cooldown_overridden,
             'reversedAt', st.reversed_at,
             'reversedByName', rm.display_name,
             'notification', (
               SELECT jsonb_build_object('kind', nl.kind, 'status', nl.status, 'title', nl.title,
                                         'body', nl.body, 'sentAt', nl.sent_at)
               FROM public.notification_logs nl
               WHERE nl.membership_id = st.membership_id AND nl.created_at = st.created_at
                 AND nl.kind IN ('stamp_added', 'reward_unlocked')
               LIMIT 1)
           ) AS ev
    FROM public.stamp_transactions st
    JOIN public.business_memberships bm ON bm.id = st.membership_id
    JOIN public.customers c ON c.id = bm.customer_id
    LEFT JOIN public.business_members m ON m.id = st.performed_by_member_id
    LEFT JOIN public.business_members rm ON rm.id = st.reversed_by_member_id
    WHERE st.business_id = v_biz AND st.created_at >= v_from AND st.created_at < v_to
      AND st.type IN ('stamp_add', 'reward_redeem')
      AND (p_member IS NULL OR st.performed_by_member_id = p_member)
    ORDER BY st.created_at DESC
    LIMIT v_limit
  ), joins AS (
    SELECT bm.created_at AS at,
           jsonb_build_object(
             'id', bm.id,
             'at', bm.created_at,
             'kind', 'join',
             'cardId', lc.id,
             'customerName', bm.display_name,
             'phone', c.phone_e164,
             'memberId', bm.added_by_member_id,
             'memberName', m.display_name,
             'memberRole', m.role,
             'source', bm.joined_via,
             'pending', bm.pending
           ) AS ev
    FROM public.business_memberships bm
    JOIN public.customers c ON c.id = bm.customer_id
    LEFT JOIN public.loyalty_cards lc ON lc.membership_id = bm.id
    LEFT JOIN public.business_members m ON m.id = bm.added_by_member_id
    WHERE bm.business_id = v_biz AND bm.created_at >= v_from AND bm.created_at < v_to
      AND (p_member IS NULL OR bm.added_by_member_id = p_member)
    ORDER BY bm.created_at DESC
    LIMIT v_limit
  ), notes AS (
    SELECT nl.created_at AS at,
           jsonb_build_object(
             'id', nl.id,
             'at', nl.created_at,
             'kind', 'notification',
             'cardId', (SELECT lc.id FROM public.loyalty_cards lc WHERE lc.membership_id = nl.membership_id),
             'customerName', bm.display_name,
             'phone', c.phone_e164,
             'memberId', nl.sent_by_member_id,
             'memberName', m.display_name,
             'memberRole', m.role,
             'channel', nl.channel,
             'notificationKind', nl.kind,
             'status', nl.status,
             'title', nl.title,
             'body', nl.body,
             'sentAt', nl.sent_at
           ) AS ev
    FROM public.notification_logs nl
    JOIN public.customers c ON c.id = nl.customer_id
    JOIN public.business_memberships bm ON bm.id = nl.membership_id
    LEFT JOIN public.business_members m ON m.id = nl.sent_by_member_id
    WHERE nl.business_id = v_biz AND nl.created_at >= v_from AND nl.created_at < v_to
      -- stamp notifications are shown inside their stamp
      AND nl.kind NOT IN ('stamp_added', 'reward_unlocked')
      AND (p_member IS NULL OR nl.sent_by_member_id = p_member)
    ORDER BY nl.created_at DESC
    LIMIT v_limit
  ), merged AS (
    SELECT at, ev FROM stamps
    UNION ALL SELECT at, ev FROM joins
    UNION ALL SELECT at, ev FROM notes
    ORDER BY at DESC
    LIMIT v_limit
  )
  SELECT COALESCE(jsonb_agg(ev ORDER BY at DESC), '[]'::jsonb) INTO v_events FROM merged;

  RETURN jsonb_build_object(
    'events', v_events,
    'members', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.display_name, 'role', m.role, 'active', m.is_active)
                                          ORDER BY (m.role = 'owner') DESC, m.display_name), '[]'::jsonb)
                FROM public.business_members m WHERE m.business_id = v_biz),
    'hasMore', jsonb_array_length(v_events) = v_limit
  );
END;
$function$;

-- Monthly numbers, without undone stamps
CREATE OR REPLACE FUNCTION public.owner_get_monthly_stats(p_months integer DEFAULT 6)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_biz_id UUID;
  v_months INT := LEAST(24, GREATEST(1, COALESCE(p_months, 6)));
  v_first DATE;
BEGIN
  IF v_uid IS NULL OR NOT public.has_active_owner_access() THEN
    RAISE EXCEPTION 'ACCESS_REQUIRED';
  END IF;

  v_biz_id := public.walaa_require('view_reports');
  v_first := (date_trunc('month', NOW() AT TIME ZONE 'Africa/Cairo') - make_interval(months => v_months - 1))::date;

  RETURN (
    WITH months AS (
      SELECT generate_series(v_first, date_trunc('month', NOW() AT TIME ZONE 'Africa/Cairo')::date, interval '1 month')::date AS m
    ),
    events AS (
      SELECT st.membership_id, date_trunc('month', st.created_at AT TIME ZONE 'Africa/Cairo')::date AS m, 1 AS stamps
      FROM public.stamp_transactions st
      WHERE st.business_id = v_biz_id
        AND public.walaa_is_visit(st.type, st.source, st.reversed_at)
        AND st.created_at AT TIME ZONE 'Africa/Cairo' >= v_first
      UNION ALL
      SELECT bm.id, date_trunc('month', bm.created_at AT TIME ZONE 'Africa/Cairo')::date, 0
      FROM public.business_memberships bm
      WHERE bm.business_id = v_biz_id AND NOT bm.pending
        AND bm.created_at AT TIME ZONE 'Africa/Cairo' >= v_first
    ),
    per_member AS (
      SELECT e.m, e.membership_id, SUM(e.stamps) AS stamps,
             MIN(date_trunc('month', bm.created_at AT TIME ZONE 'Africa/Cairo')::date) AS joined_month
      FROM events e
      JOIN public.business_memberships bm ON bm.id = e.membership_id
      GROUP BY e.m, e.membership_id
    ),
    agg AS (
      SELECT m,
             COUNT(*) AS visitors,
             COUNT(*) FILTER (WHERE joined_month < m OR stamps >= 2) AS returning,
             COUNT(*) FILTER (WHERE joined_month = m) AS new_clients,
             SUM(stamps) AS stamps
      FROM per_member
      GROUP BY m
    )
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'month', to_char(months.m, 'YYYY-MM'),
      'visitors', COALESCE(agg.visitors, 0),
      'returning', COALESCE(agg.returning, 0),
      'newClients', COALESCE(agg.new_clients, 0),
      'stamps', COALESCE(agg.stamps, 0)
    ) ORDER BY months.m), '[]'::jsonb)
    FROM months
    LEFT JOIN agg ON agg.m = months.m
  );
END;
$function$;

-- --------------------------------------------------------------------- grants

REVOKE EXECUTE ON FUNCTION public.walaa_latin_digits(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_customer_status(public.businesses, public.business_memberships) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_cheapest_gift(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_day_numbers(UUID, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;

DO $grants$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'owner_update_settings(TEXT,TEXT,TEXT,TEXT,INT,TEXT,TEXT,BOOLEAN,INT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,INT,BOOLEAN,BOOLEAN)',
    'owner_get_shop_info()',
    'owner_list_customers(TEXT,TEXT,INT,INT)',
    'owner_get_customer(UUID)',
    'owner_update_customer(UUID,TEXT,TEXT,TEXT)',
    'owner_delete_card(UUID)',
    'owner_restore_card(UUID)',
    'owner_mark_whatsapp_reminded(UUID,TEXT)',
    'owner_get_overview()',
    'owner_get_monthly_stats(INT)',
    'owner_get_activity(TIMESTAMPTZ,INT,UUID,DATE)'
  ] LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $grants$;

COMMIT;
