-- ==============================================================================
-- 0006 — Growth features
--   1. Admin password reset (owner asks on WhatsApp, admin sets a temporary one)
--   2. Join speed limit per shop + bulk cleanup of recent sign-ups
--   3. Hybrid client paging (big shops get pages, server search and server totals)
--   4. Web push (stamp added, gift ready, inactivity reminders) + WhatsApp due list
--   5. Staff scan the customer's card (fixed stamp code)
--
-- Run after 0004 and 0005, in the Supabase SQL Editor.
-- ==============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------------------------
-- 0. Schema changes
-- ------------------------------------------------------------------------------

-- Hour of the day (Cairo time) when inactivity reminders go out
ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS reminder_hour INTEGER NOT NULL DEFAULT 18
  CHECK (reminder_hour BETWEEN 0 AND 23);

-- Short code the staff can scan or type. It only works inside the shop's own dashboard.
ALTER TABLE public.loyalty_cards ADD COLUMN IF NOT EXISTS stamp_code TEXT;

CREATE OR REPLACE FUNCTION public.walaa_new_stamp_code()
 RETURNS text
 LANGUAGE plpgsql
 VOLATILE
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  -- No 0/O, 1/I/L: easy to read out loud
  v_alphabet CONSTANT TEXT := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  v_bytes BYTEA;
  v_code TEXT;
  i INT;
BEGIN
  LOOP
    v_bytes := gen_random_bytes(6);
    v_code := '';
    FOR i IN 0..5 LOOP
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 31) + 1, 1);
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.loyalty_cards WHERE stamp_code = v_code);
  END LOOP;
  RETURN v_code;
END;
$function$;

CREATE OR REPLACE FUNCTION public.walaa_set_stamp_code()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.stamp_code IS NULL THEN
    NEW.stamp_code := public.walaa_new_stamp_code();
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_loyalty_cards_stamp_code ON public.loyalty_cards;
CREATE TRIGGER trg_loyalty_cards_stamp_code
  BEFORE INSERT ON public.loyalty_cards
  FOR EACH ROW EXECUTE FUNCTION public.walaa_set_stamp_code();

DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT id FROM public.loyalty_cards WHERE stamp_code IS NULL LOOP
    UPDATE public.loyalty_cards SET stamp_code = public.walaa_new_stamp_code() WHERE id = r.id;
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_loyalty_cards_stamp_code ON public.loyalty_cards (stamp_code);
ALTER TABLE public.loyalty_cards ALTER COLUMN stamp_code SET NOT NULL;

-- Join speed limit looks at recent memberships per shop
CREATE INDEX IF NOT EXISTS idx_memberships_business_created
  ON public.business_memberships (business_id, created_at DESC);

-- Push: language per device, bilingual messages, a click target and a send state
ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS lang TEXT NOT NULL DEFAULT 'ar';
ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS title_en TEXT;
ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS body_en TEXT;
ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS url TEXT;
ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.notification_logs DROP CONSTRAINT IF EXISTS notification_logs_kind_check;
ALTER TABLE public.notification_logs ADD CONSTRAINT notification_logs_kind_check
  CHECK (kind IN ('inactivity_reminder', 'reward_unlocked', 'birthday', 'stamp_added'));
ALTER TABLE public.notification_logs DROP CONSTRAINT IF EXISTS notification_logs_status_check;
ALTER TABLE public.notification_logs ADD CONSTRAINT notification_logs_status_check
  CHECK (status IN ('queued', 'sending', 'sent', 'failed', 'expired', 'skipped'));

CREATE INDEX IF NOT EXISTS idx_notification_logs_queue
  ON public.notification_logs (created_at)
  WHERE status IN ('queued', 'sending');

ALTER TABLE public.notification_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- 1. Shared card shape for the dashboard (one place, used by every list below)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.walaa_card_json(lc public.loyalty_cards, bm public.business_memberships, c public.customers)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT jsonb_build_object(
    'id', lc.id,
    'businessId', lc.business_id,
    'customerId', c.id,
    'qrToken', lc.qr_token,
    'stampCode', lc.stamp_code,
    'currentStamps', lc.current_stamps,
    'rewardsAvailable', lc.rewards_available,
    'totalRewardsRedeemed', lc.total_rewards_redeemed,
    'totalVisits', bm.total_visits,
    'lastVisitAt', COALESCE(bm.last_visit_at, bm.created_at),
    'createdAt', bm.created_at,
    'notificationsEnabled', bm.notifications_enabled,
    'daysSinceLastVisit', GREATEST(0, EXTRACT(DAY FROM (NOW() - COALESCE(bm.last_visit_at, bm.created_at)))::INT),
    'remindedForThisVisit', bm.inactivity_reminder_sent_for_visit_at IS NOT NULL
        AND bm.inactivity_reminder_sent_for_visit_at >= COALESCE(bm.last_visit_at, bm.created_at),
    'hasPush', EXISTS (SELECT 1 FROM public.push_subscriptions ps WHERE ps.customer_id = c.id AND ps.is_active),
    'customerName', c.full_name,
    'phoneE164', c.phone_e164
  );
$function$;

-- Owner's business id, or an exception when the owner has no active access
CREATE OR REPLACE FUNCTION public.walaa_owner_business()
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz_id UUID;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_active_owner_access() THEN
    RAISE EXCEPTION 'ACCESS_REQUIRED';
  END IF;
  SELECT business_id INTO v_biz_id FROM public.owner_profiles WHERE id = auth.uid();
  IF v_biz_id IS NULL THEN
    RAISE EXCEPTION 'BUSINESS_NOT_FOUND';
  END IF;
  RETURN v_biz_id;
END;
$function$;

-- ------------------------------------------------------------------------------
-- 2. Workspace: small shops get every client, big shops (> 300) get the first 50,
--    plus server totals and the clients due for a reminder
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_get_workspace()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  c_full_limit CONSTANT INT := 300;
  c_page CONSTANT INT := 50;
  v_uid UUID := auth.uid();
  v_profile RECORD;
  v_biz RECORD;
  v_prog RECORD;
  v_total INT := 0;
  v_paged BOOLEAN := FALSE;
  v_cards JSONB := '[]'::jsonb;
  v_due JSONB := '[]'::jsonb;
  v_totals JSONB := NULL;
  v_logs JSONB := '[]'::jsonb;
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

  IF public.has_active_owner_access() THEN
    SELECT jsonb_build_object(
      'clients', COUNT(*),
      'visits', COALESCE(SUM(bm.total_visits), 0),
      'returning', COUNT(*) FILTER (WHERE bm.total_visits >= 2),
      'giftsReady', COALESCE(SUM(lc.rewards_available), 0),
      'giftsRedeemed', COALESCE(SUM(lc.total_rewards_redeemed), 0)
    ), COUNT(*)
    INTO v_totals, v_total
    FROM public.loyalty_cards lc
    JOIN public.business_memberships bm ON bm.id = lc.membership_id
    WHERE lc.business_id = v_profile.business_id;

    v_paged := v_total > c_full_limit;

    SELECT COALESCE(jsonb_agg(public.walaa_card_json(lc, bm, c) ORDER BY bm.updated_at DESC, lc.id), '[]'::jsonb)
    INTO v_cards
    FROM (
      SELECT lc0.id
      FROM public.loyalty_cards lc0
      JOIN public.business_memberships bm0 ON bm0.id = lc0.membership_id
      WHERE lc0.business_id = v_profile.business_id
      ORDER BY bm0.updated_at DESC, lc0.id
      LIMIT CASE WHEN v_paged THEN c_page ELSE c_full_limit END
    ) pick
    JOIN public.loyalty_cards lc ON lc.id = pick.id
    JOIN public.business_memberships bm ON bm.id = lc.membership_id
    JOIN public.customers c ON c.id = bm.customer_id;

    -- Due for a reminder: away for inactivity_days, not muted, not reminded since the last visit
    SELECT COALESCE(jsonb_agg(public.walaa_card_json(lc, bm, c) ORDER BY COALESCE(bm.last_visit_at, bm.created_at)), '[]'::jsonb)
    INTO v_due
    FROM (
      SELECT lc0.id
      FROM public.loyalty_cards lc0
      JOIN public.business_memberships bm0 ON bm0.id = lc0.membership_id
      WHERE lc0.business_id = v_profile.business_id
        AND bm0.notifications_enabled
        AND COALESCE(bm0.last_visit_at, bm0.created_at) <= NOW() - make_interval(days => COALESCE(v_biz.inactivity_days, 20))
        AND (bm0.inactivity_reminder_sent_for_visit_at IS NULL
             OR bm0.inactivity_reminder_sent_for_visit_at < COALESCE(bm0.last_visit_at, bm0.created_at))
      ORDER BY COALESCE(bm0.last_visit_at, bm0.created_at)
      LIMIT 100
    ) pick
    JOIN public.loyalty_cards lc ON lc.id = pick.id
    JOIN public.business_memberships bm ON bm.id = lc.membership_id
    JOIN public.customers c ON c.id = bm.customer_id;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', l.id,
      'customerName', l.customer_name,
      'kind', l.kind,
      'channel', l.channel,
      'status', l.status,
      'preview', l.body,
      'createdAt', l.created_at
    ) ORDER BY l.created_at DESC), '[]'::jsonb)
    INTO v_logs
    FROM (
      SELECT nl.id, COALESCE(c.full_name, c.phone_e164) AS customer_name,
             nl.kind, nl.channel, nl.status, nl.body, nl.created_at
      FROM public.notification_logs nl
      JOIN public.customers c ON c.id = nl.customer_id
      WHERE nl.business_id = v_profile.business_id
      ORDER BY nl.created_at DESC
      LIMIT 25
    ) l;
  END IF;

  RETURN jsonb_build_object(
    'profile', to_jsonb(v_profile),
    'business', to_jsonb(v_biz),
    'program', to_jsonb(v_prog),
    'cards', v_cards,
    'cardsTotal', v_total,
    'cardsPaged', v_paged,
    'totals', v_totals,
    'due', v_due,
    'logs', v_logs
  );
END;
$function$;

-- Server search for big shops: name or phone, 50 at a time
CREATE OR REPLACE FUNCTION public.owner_search_cards(p_query text DEFAULT '', p_offset integer DEFAULT 0, p_limit integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz_id UUID := public.walaa_owner_business();
  v_q TEXT := lower(trim(COALESCE(p_query, '')));
  v_digits TEXT;
  v_limit INT := LEAST(100, GREATEST(1, COALESCE(p_limit, 50)));
  v_offset INT := GREATEST(0, COALESCE(p_offset, 0));
  v_total INT;
  v_rows JSONB;
BEGIN
  -- Arabic-Indic digits to Latin, then keep only digits (a local 010… number matches +2010…)
  v_q := translate(v_q, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
  v_digits := ltrim(regexp_replace(v_q, '[^0-9]', '', 'g'), '0');
  IF length(v_digits) < 3 THEN
    v_digits := NULL;
  END IF;

  WITH matches AS (
    SELECT lc.id, bm.updated_at
    FROM public.loyalty_cards lc
    JOIN public.business_memberships bm ON bm.id = lc.membership_id
    JOIN public.customers c ON c.id = bm.customer_id
    WHERE lc.business_id = v_biz_id
      AND (
        v_q = ''
        OR lower(COALESCE(c.full_name, '')) LIKE '%' || v_q || '%'
        OR (v_digits IS NOT NULL AND c.phone_e164 LIKE '%' || v_digits || '%')
        OR upper(replace(v_q, '-', '')) = lc.stamp_code
      )
  ),
  page AS (
    SELECT id, updated_at FROM matches ORDER BY updated_at DESC, id OFFSET v_offset LIMIT v_limit
  )
  SELECT (SELECT COUNT(*) FROM matches),
         COALESCE(jsonb_agg(public.walaa_card_json(lc, bm, c) ORDER BY page.updated_at DESC, page.id), '[]'::jsonb)
  INTO v_total, v_rows
  FROM page
  JOIN public.loyalty_cards lc ON lc.id = page.id
  JOIN public.business_memberships bm ON bm.id = lc.membership_id
  JOIN public.customers c ON c.id = bm.customer_id;

  RETURN jsonb_build_object('total', COALESCE(v_total, 0), 'cards', v_rows);
END;
$function$;

-- ------------------------------------------------------------------------------
-- 3. Join speed limit (max 30 new customers per shop per 10 minutes, unless the
--    customer scanned a live counter code) — otherwise identical to 0005
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.public_enroll_customer(p_slug text, p_phone_e164 text, p_full_name text DEFAULT NULL::text, p_claim_token text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  c_max_joins CONSTANT INT := 30;
  c_window CONSTANT INTERVAL := INTERVAL '10 minutes';
  v_biz RECORD;
  v_prog RECORD;
  v_cust_id UUID;
  v_mem_id UUID;
  v_card_id UUID;
  v_token TEXT;
  v_stamp_row RECORD;
  v_member_id UUID;
  v_init_stamps INT := 0;
  v_init_visits INT := 0;
  v_stamped BOOLEAN := FALSE;
  v_recent INT;
BEGIN
  SELECT * INTO v_biz FROM public.businesses WHERE slug = trim(p_slug) LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;

  IF p_phone_e164 IS NULL OR trim(p_phone_e164) !~ '^\+[1-9][0-9]{7,14}$' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PHONE');
  END IF;

  SELECT * INTO v_prog FROM public.loyalty_programs WHERE business_id = v_biz.id AND is_active = true LIMIT 1;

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

  -- A live counter code proves the customer is in the shop: no limit then
  IF NOT v_stamped THEN
    SELECT COUNT(*) INTO v_recent
    FROM public.business_memberships
    WHERE business_id = v_biz.id AND created_at > NOW() - c_window;
    IF v_recent >= c_max_joins THEN
      RETURN jsonb_build_object('ok', false, 'code', 'RATE_LIMITED');
    END IF;
  END IF;

  INSERT INTO public.customers (phone_e164, full_name)
  VALUES (trim(p_phone_e164), NULLIF(LEFT(TRIM(p_full_name), 60), ''))
  ON CONFLICT (phone_e164) DO UPDATE
    SET full_name = COALESCE(public.customers.full_name, EXCLUDED.full_name), updated_at = NOW()
  RETURNING id INTO v_cust_id;

  INSERT INTO public.business_memberships (business_id, customer_id, last_visit_at, total_visits, next_reminder_at)
  VALUES (v_biz.id, v_cust_id, NOW(), v_init_visits, NOW() + make_interval(days => COALESCE(v_biz.inactivity_days, 20)))
  ON CONFLICT (business_id, customer_id) DO NOTHING
  RETURNING id INTO v_mem_id;

  IF v_mem_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'EXISTING_NEEDS_RECOVERY');
  END IF;

  INSERT INTO public.loyalty_cards (business_id, membership_id, program_id, current_stamps)
  VALUES (v_biz.id, v_mem_id, v_prog.id, v_init_stamps)
  RETURNING id, qr_token INTO v_card_id, v_token;

  IF v_stamped THEN
    UPDATE public.stamp_qr_tokens
    SET used_at = NOW(), used_by_card_id = v_card_id
    WHERE token = v_stamp_row.token;

    SELECT id INTO v_member_id FROM public.business_members
    WHERE business_id = v_biz.id AND user_id = v_stamp_row.created_by LIMIT 1;

    IF v_member_id IS NOT NULL THEN
      INSERT INTO public.stamp_transactions (business_id, card_id, membership_id, performed_by_member_id, type, delta, stamps_after, rewards_after)
      VALUES (v_biz.id, v_card_id, v_mem_id, v_member_id, 'stamp_add', 1, v_init_stamps, 0);
    END IF;
  END IF;

  RETURN jsonb_build_object('ok', true, 'qrToken', v_token, 'businessSlug', v_biz.slug, 'stamped', v_stamped);
END;
$function$;

-- Count (p_dry_run) or delete customers who joined in the last p_hours and never got a stamp
CREATE OR REPLACE FUNCTION public.owner_delete_recent_customers(p_hours integer, p_dry_run boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz_id UUID := public.walaa_owner_business();
  v_hours INT := LEAST(168, GREATEST(1, COALESCE(p_hours, 1)));
  v_count INT;
  v_customers UUID[];
BEGIN
  SELECT COUNT(*), array_agg(bm.customer_id)
  INTO v_count, v_customers
  FROM public.business_memberships bm
  WHERE bm.business_id = v_biz_id
    AND bm.created_at > NOW() - make_interval(hours => v_hours)
    AND bm.total_visits = 0
    AND NOT EXISTS (SELECT 1 FROM public.stamp_transactions st WHERE st.membership_id = bm.id);

  IF p_dry_run OR v_count = 0 THEN
    RETURN jsonb_build_object('ok', true, 'count', v_count, 'deleted', false);
  END IF;

  DELETE FROM public.business_memberships bm
  WHERE bm.business_id = v_biz_id
    AND bm.created_at > NOW() - make_interval(hours => v_hours)
    AND bm.total_visits = 0
    AND NOT EXISTS (SELECT 1 FROM public.stamp_transactions st WHERE st.membership_id = bm.id);

  -- Customers that now belong to no shop at all
  DELETE FROM public.customers c
  WHERE c.id = ANY (v_customers)
    AND NOT EXISTS (SELECT 1 FROM public.business_memberships bm WHERE bm.customer_id = c.id);

  RETURN jsonb_build_object('ok', true, 'count', v_count, 'deleted', true);
END;
$function$;

-- ------------------------------------------------------------------------------
-- 4. Admin sets a temporary password for an owner (forgot-password over WhatsApp)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_set_owner_password(p_owner_id uuid, p_password text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_role TEXT;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF p_password IS NULL OR length(p_password) < 8 OR length(p_password) > 72 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'WEAK_PASSWORD');
  END IF;

  SELECT role INTO v_role FROM public.owner_profiles WHERE id = p_owner_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'OWNER_NOT_FOUND');
  END IF;
  IF v_role <> 'owner' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_AN_OWNER');
  END IF;

  UPDATE auth.users
  SET encrypted_password = crypt(p_password, gen_salt('bf')),
      updated_at = NOW()
  WHERE id = p_owner_id;

  RETURN jsonb_build_object('ok', true);
END;
$function$;

-- ------------------------------------------------------------------------------
-- 5. Staff scan the customer: find a card by its stamp code
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_find_card_by_code(p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz_id UUID := public.walaa_owner_business();
  v_code TEXT;
  v_lc public.loyalty_cards;
  v_bm public.business_memberships;
  v_c public.customers;
  v_cooldown INT;
  v_last TIMESTAMPTZ;
BEGIN
  -- Accepts "walaa:card:K74QXZ", "K74-QXZ", "k74qxz"
  v_code := upper(COALESCE(p_code, ''));
  v_code := regexp_replace(v_code, '^WALAA:CARD:', '');
  v_code := regexp_replace(v_code, '[^0-9A-Z]', '', 'g');
  IF length(v_code) <> 6 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_CODE');
  END IF;

  SELECT * INTO v_lc FROM public.loyalty_cards WHERE stamp_code = v_code;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;
  IF v_lc.business_id <> v_biz_id THEN
    RETURN jsonb_build_object('ok', false, 'code', 'OTHER_SHOP');
  END IF;

  SELECT * INTO v_bm FROM public.business_memberships WHERE id = v_lc.membership_id;
  SELECT * INTO v_c FROM public.customers WHERE id = v_bm.customer_id;
  SELECT stamp_cooldown_minutes INTO v_cooldown FROM public.loyalty_programs WHERE id = v_lc.program_id;
  SELECT MAX(created_at) INTO v_last FROM public.stamp_transactions WHERE card_id = v_lc.id AND type = 'stamp_add';

  RETURN jsonb_build_object(
    'ok', true,
    'card', public.walaa_card_json(v_lc, v_bm, v_c),
    'lastStampAt', v_last,
    'stampedRecently', v_last IS NOT NULL AND COALESCE(v_cooldown, 0) > 0
                       AND v_last > NOW() - make_interval(mins => v_cooldown)
  );
END;
$function$;

-- Customer card now carries its stamp code (for the "show this to staff" QR)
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
  SELECT full_name INTO v_cust FROM public.customers WHERE id = v_mem.customer_id;

  RETURN jsonb_build_object(
    'ok', true,
    'card', jsonb_build_object(
      'id', v_card.id,
      'businessId', v_card.business_id,
      'customerId', v_mem.customer_id,
      'qrToken', v_card.qr_token,
      'stampCode', v_card.stamp_code,
      'currentStamps', v_card.current_stamps,
      'rewardsAvailable', v_card.rewards_available,
      'totalRewardsRedeemed', v_card.total_rewards_redeemed,
      'totalVisits', COALESCE(v_mem.total_visits, 0),
      'lastVisitAt', COALESCE(v_mem.last_visit_at, v_mem.created_at),
      'notificationsEnabled', COALESCE(v_mem.notifications_enabled, true),
      'customerName', v_cust.full_name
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
$function$;

-- ------------------------------------------------------------------------------
-- 6. Web push
-- ------------------------------------------------------------------------------

-- Customer saves this device for notifications (identified by their secret card link)
CREATE OR REPLACE FUNCTION public.public_save_push_subscription(p_card_qr_token text, p_endpoint text, p_p256dh text, p_auth text, p_lang text DEFAULT 'ar', p_user_agent text DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_card RECORD;
  v_cust_id UUID;
BEGIN
  SELECT * INTO v_card FROM public.loyalty_cards WHERE qr_token = trim(COALESCE(p_card_qr_token, ''));
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;

  IF p_endpoint IS NULL OR p_endpoint !~ '^https://' OR length(p_endpoint) > 1000
     OR p_p256dh IS NULL OR length(p_p256dh) NOT BETWEEN 20 AND 200
     OR p_auth IS NULL OR length(p_auth) NOT BETWEEN 8 AND 100 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_SUBSCRIPTION');
  END IF;

  SELECT customer_id INTO v_cust_id FROM public.business_memberships WHERE id = v_card.membership_id;

  INSERT INTO public.push_subscriptions (customer_id, endpoint, p256dh, auth, user_agent, lang, is_active)
  VALUES (v_cust_id, p_endpoint, p_p256dh, p_auth, LEFT(p_user_agent, 300),
          CASE WHEN p_lang = 'en' THEN 'en' ELSE 'ar' END, true)
  ON CONFLICT (endpoint) DO UPDATE
    SET customer_id = EXCLUDED.customer_id,
        p256dh = EXCLUDED.p256dh,
        auth = EXCLUDED.auth,
        user_agent = EXCLUDED.user_agent,
        lang = EXCLUDED.lang,
        is_active = true,
        last_error = NULL,
        updated_at = NOW();

  UPDATE public.business_memberships
  SET notifications_enabled = true, updated_at = NOW()
  WHERE id = v_card.membership_id;

  RETURN jsonb_build_object('ok', true);
END;
$function$;

-- Turn notifications on/off for this shop; switching off also forgets the device
CREATE OR REPLACE FUNCTION public.public_remove_push_subscription(p_card_qr_token text, p_endpoint text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_card RECORD;
  v_cust_id UUID;
BEGIN
  SELECT * INTO v_card FROM public.loyalty_cards WHERE qr_token = trim(COALESCE(p_card_qr_token, ''));
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;
  SELECT customer_id INTO v_cust_id FROM public.business_memberships WHERE id = v_card.membership_id;

  UPDATE public.push_subscriptions
  SET is_active = false, updated_at = NOW()
  WHERE endpoint = p_endpoint AND customer_id = v_cust_id;

  UPDATE public.business_memberships
  SET notifications_enabled = false, updated_at = NOW()
  WHERE id = v_card.membership_id;

  RETURN jsonb_build_object('ok', true);
END;
$function$;

-- Every stamp queues a "stamp added" or "gift ready" push for customers who allowed it
CREATE OR REPLACE FUNCTION public.walaa_queue_stamp_push()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_mem RECORD;
  v_biz RECORD;
  v_prog RECORD;
  v_token TEXT;
  v_gift BOOLEAN;
BEGIN
  IF NEW.type <> 'stamp_add' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_mem FROM public.business_memberships WHERE id = NEW.membership_id;
  IF NOT FOUND OR NOT v_mem.notifications_enabled THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.push_subscriptions WHERE customer_id = v_mem.customer_id AND is_active) THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_biz FROM public.businesses WHERE id = NEW.business_id;
  SELECT lc.qr_token, lp.stamps_required, lp.reward_title, lp.reward_title_ar
  INTO v_prog
  FROM public.loyalty_cards lc
  JOIN public.loyalty_programs lp ON lp.id = lc.program_id
  WHERE lc.id = NEW.card_id;
  v_token := v_prog.qr_token;
  v_gift := NEW.stamps_after = 0 AND NEW.rewards_after > 0;

  INSERT INTO public.notification_logs (business_id, membership_id, customer_id, channel, kind, status, title, body, title_en, body_en, url)
  VALUES (
    NEW.business_id, NEW.membership_id, v_mem.customer_id, 'web_push',
    CASE WHEN v_gift THEN 'reward_unlocked' ELSE 'stamp_added' END,
    'queued',
    COALESCE(v_biz.name_ar, v_biz.name),
    CASE WHEN v_gift
      THEN '🎁 هديتك جاهزة: ' || COALESCE(v_prog.reward_title_ar, v_prog.reward_title) || ' — اطلبها في زيارتك الجاية'
      ELSE '✓ تم إضافة ختم — ' || NEW.stamps_after || ' من ' || v_prog.stamps_required
    END,
    v_biz.name,
    CASE WHEN v_gift
      THEN '🎁 Your gift is ready: ' || v_prog.reward_title || ' — ask for it on your next visit'
      ELSE '✓ Stamp added — ' || NEW.stamps_after || ' of ' || v_prog.stamps_required
    END,
    '/card/' || v_biz.slug || '?t=' || v_token
  );
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_stamp_transactions_push ON public.stamp_transactions;
CREATE TRIGGER trg_stamp_transactions_push
  AFTER INSERT ON public.stamp_transactions
  FOR EACH ROW EXECUTE FUNCTION public.walaa_queue_stamp_push();

-- Queue inactivity reminders for shops whose reminder hour (Cairo) is now.
-- Safe to call as often as you like: each client gets one reminder per absence.
CREATE OR REPLACE FUNCTION public.push_enqueue_due_reminders(p_ignore_hour boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_hour INT := EXTRACT(HOUR FROM (NOW() AT TIME ZONE 'Africa/Cairo'))::INT;
  v_count INT;
BEGIN
  WITH due AS (
    SELECT bm.id AS membership_id, bm.customer_id, b.id AS business_id, b.slug,
           b.name, COALESCE(b.name_ar, b.name) AS name_ar,
           b.reminder_message, b.reminder_message_ar,
           COALESCE(bm.last_visit_at, bm.created_at) AS visit_at,
           lc.qr_token
    FROM public.businesses b
    JOIN public.business_memberships bm ON bm.business_id = b.id
    JOIN public.loyalty_cards lc ON lc.membership_id = bm.id
    JOIN public.owner_profiles op ON op.business_id = b.id AND op.role = 'owner'
    WHERE b.reminders_enabled
      AND (p_ignore_hour OR b.reminder_hour = v_hour)
      AND op.access_expires_at > NOW()
      AND bm.notifications_enabled
      AND COALESCE(bm.last_visit_at, bm.created_at) <= NOW() - make_interval(days => b.inactivity_days)
      AND (bm.inactivity_reminder_sent_for_visit_at IS NULL
           OR bm.inactivity_reminder_sent_for_visit_at < COALESCE(bm.last_visit_at, bm.created_at))
      AND (bm.last_reminder_sent_at IS NULL
           OR bm.last_reminder_sent_at < NOW() - make_interval(days => b.min_days_between_reminders))
      AND EXISTS (SELECT 1 FROM public.push_subscriptions ps WHERE ps.customer_id = bm.customer_id AND ps.is_active)
    FOR UPDATE OF bm SKIP LOCKED
  ),
  marked AS (
    UPDATE public.business_memberships bm
    SET last_reminder_sent_at = NOW(),
        inactivity_reminder_sent_for_visit_at = due.visit_at,
        updated_at = bm.updated_at
    FROM due
    WHERE bm.id = due.membership_id
    RETURNING due.*
  ),
  ins AS (
    INSERT INTO public.notification_logs (business_id, membership_id, customer_id, channel, kind, status, title, body, title_en, body_en, url)
    SELECT business_id, membership_id, customer_id, 'web_push', 'inactivity_reminder', 'queued',
           name_ar, replace(reminder_message_ar, '{shop}', name_ar),
           name, replace(reminder_message, '{shop}', name),
           '/card/' || slug || '?t=' || qr_token
    FROM marked
    RETURNING 1
  )
  SELECT COUNT(*) INTO v_count FROM ins;
  RETURN v_count;
END;
$function$;

-- The sender takes a batch of queued messages with the devices to send them to
CREATE OR REPLACE FUNCTION public.push_claim_batch(p_limit integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_rows JSONB;
BEGIN
  -- Give up on messages that keep failing or are older than a day
  UPDATE public.notification_logs
  SET status = 'expired'
  WHERE status IN ('queued', 'sending')
    AND (created_at < NOW() - INTERVAL '1 day' OR attempts >= 3);

  WITH picked AS (
    SELECT id
    FROM public.notification_logs
    WHERE channel = 'web_push'
      AND (status = 'queued'
           OR (status = 'sending' AND sent_at IS NULL AND created_at < NOW() - INTERVAL '5 minutes'))
    ORDER BY created_at
    LIMIT LEAST(500, GREATEST(1, COALESCE(p_limit, 100)))
    FOR UPDATE SKIP LOCKED
  ),
  upd AS (
    UPDATE public.notification_logs nl
    SET status = 'sending', attempts = nl.attempts + 1
    FROM picked
    WHERE nl.id = picked.id
    RETURNING nl.*
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', upd.id,
    'title', upd.title,
    'body', upd.body,
    'titleEn', COALESCE(upd.title_en, upd.title),
    'bodyEn', COALESCE(upd.body_en, upd.body),
    'url', COALESCE(upd.url, '/'),
    'kind', upd.kind,
    'subscriptions', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', ps.id, 'endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth', ps.auth, 'lang', ps.lang
      )), '[]'::jsonb)
      FROM public.push_subscriptions ps
      WHERE ps.customer_id = upd.customer_id AND ps.is_active
    )
  )), '[]'::jsonb)
  INTO v_rows
  FROM upd;

  RETURN v_rows;
END;
$function$;

-- The sender reports back: [{id, status: sent|failed|skipped, error, goneSubscriptionIds: [...]}]
CREATE OR REPLACE FUNCTION public.push_report_results(p_results jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r JSONB;
  v_count INT := 0;
BEGIN
  FOR r IN SELECT * FROM jsonb_array_elements(COALESCE(p_results, '[]'::jsonb)) LOOP
    UPDATE public.notification_logs
    SET status = CASE WHEN r->>'status' IN ('sent', 'failed', 'skipped') THEN r->>'status' ELSE 'failed' END,
        error_message = LEFT(r->>'error', 500),
        sent_at = CASE WHEN r->>'status' = 'sent' THEN NOW() ELSE sent_at END
    WHERE id = (r->>'id')::uuid AND status = 'sending';
    v_count := v_count + 1;

    UPDATE public.push_subscriptions
    SET is_active = false, last_error = 'gone', updated_at = NOW()
    WHERE id IN (SELECT (x)::uuid FROM jsonb_array_elements_text(COALESCE(r->'goneSubscriptionIds', '[]'::jsonb)) x);
  END LOOP;
  RETURN v_count;
END;
$function$;

-- Owner sent a WhatsApp reminder by hand: take the client off the due list
CREATE OR REPLACE FUNCTION public.owner_mark_whatsapp_reminded(p_card_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz_id UUID := public.walaa_owner_business();
  v_card RECORD;
  v_mem RECORD;
  v_biz RECORD;
BEGIN
  SELECT * INTO v_card FROM public.loyalty_cards WHERE id = p_card_id AND business_id = v_biz_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CARD_NOT_FOUND');
  END IF;
  SELECT * INTO v_mem FROM public.business_memberships WHERE id = v_card.membership_id;
  SELECT * INTO v_biz FROM public.businesses WHERE id = v_biz_id;

  UPDATE public.business_memberships
  SET last_reminder_sent_at = NOW(),
      inactivity_reminder_sent_for_visit_at = COALESCE(last_visit_at, created_at)
  WHERE id = v_mem.id;

  INSERT INTO public.notification_logs (business_id, membership_id, customer_id, channel, kind, status, title, body, sent_at)
  VALUES (v_biz_id, v_mem.id, v_mem.customer_id, 'whatsapp', 'inactivity_reminder', 'sent',
          COALESCE(v_biz.name_ar, v_biz.name),
          replace(v_biz.reminder_message_ar, '{shop}', COALESCE(v_biz.name_ar, v_biz.name)), NOW());

  RETURN jsonb_build_object('ok', true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.owner_set_reminder_hour(p_hour integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz_id UUID := public.walaa_owner_business();
BEGIN
  IF p_hour IS NULL OR p_hour < 0 OR p_hour > 23 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_HOUR');
  END IF;
  UPDATE public.businesses SET reminder_hour = p_hour, updated_at = NOW() WHERE id = v_biz_id;
  RETURN jsonb_build_object('ok', true);
END;
$function$;

-- ------------------------------------------------------------------------------
-- 7. Privileges
-- ------------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.walaa_new_stamp_code() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_set_stamp_code() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_queue_stamp_push() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_card_json(public.loyalty_cards, public.business_memberships, public.customers) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_owner_business() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.owner_get_workspace() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owner_search_cards(TEXT, INT, INT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owner_delete_recent_customers(INT, BOOLEAN) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owner_find_card_by_code(TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owner_mark_whatsapp_reminded(UUID) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owner_set_reminder_hour(INT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_set_owner_password(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_get_workspace() TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_search_cards(TEXT, INT, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_delete_recent_customers(INT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_find_card_by_code(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_mark_whatsapp_reminded(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_set_reminder_hour(INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_owner_password(UUID, TEXT) TO authenticated;

GRANT EXECUTE ON FUNCTION public.public_enroll_customer(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_get_card_by_token(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_save_push_subscription(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_remove_push_subscription(TEXT, TEXT) TO anon, authenticated;

-- The push sender runs on the server with the service role key only
REVOKE EXECUTE ON FUNCTION public.push_enqueue_due_reminders(BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.push_claim_batch(INT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.push_report_results(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.push_enqueue_due_reminders(BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.push_claim_batch(INT) TO service_role;
GRANT EXECUTE ON FUNCTION public.push_report_results(JSONB) TO service_role;

COMMIT;
