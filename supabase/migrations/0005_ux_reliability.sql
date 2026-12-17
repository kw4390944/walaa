-- ==============================================================================
-- Walaa (ولاء) — 0005 UX & Reliability
-- Run AFTER 0004 in the Supabase SQL Editor. Safe to re-run (idempotent).
--
-- 1. owner_get_stamp_token_status: lets the counter screen see that its live QR
--    was just used, so it can show who got stamped and rotate to a fresh code.
-- 2. Every stamp is now written to the stamp_transactions ledger (sign-up with a
--    live QR and "add client with first stamp" were missing), so history is complete.
-- 3. Two people enrolling the same phone at the same moment no longer error out.
-- 4. public_get_card_by_token no longer returns the customer's phone number.
-- 5. owner_get_monthly_stats: real month-by-month visitors / returning customers
--    for the overview chart (Cairo time).
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Live QR status for the counter screen
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_get_stamp_token_status(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_biz_id UUID;
  v_tok RECORD;
  v_name TEXT;
  v_stamps INT;
  v_rewards INT;
BEGIN
  IF v_uid IS NULL OR NOT public.has_active_owner_access() THEN
    RAISE EXCEPTION 'ACCESS_REQUIRED';
  END IF;

  SELECT business_id INTO v_biz_id FROM public.owner_profiles WHERE id = v_uid;

  SELECT * INTO v_tok
  FROM public.stamp_qr_tokens
  WHERE token = trim(p_token) AND business_id = v_biz_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_TOKEN');
  END IF;

  IF v_tok.used_at IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'used', false, 'expired', v_tok.expires_at <= NOW());
  END IF;

  SELECT COALESCE(c.full_name, c.phone_e164), lc.current_stamps, lc.rewards_available
  INTO v_name, v_stamps, v_rewards
  FROM public.loyalty_cards lc
  JOIN public.business_memberships bm ON bm.id = lc.membership_id
  JOIN public.customers c ON c.id = bm.customer_id
  WHERE lc.id = v_tok.used_by_card_id;

  RETURN jsonb_build_object(
    'ok', true,
    'used', true,
    'expired', false,
    'cardId', v_tok.used_by_card_id,
    'customerName', v_name,
    'currentStamps', v_stamps,
    'rewardsAvailable', v_rewards
  );
END;
$function$
;

-- ------------------------------------------------------------------------------
-- 2 + 3. Enrollment: ledger row for live-QR sign-ups, safe under concurrent sign-ups
-- ------------------------------------------------------------------------------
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
  v_card_id UUID;
  v_token TEXT;
  v_stamp_row RECORD;
  v_member_id UUID;
  v_init_stamps INT := 0;
  v_init_visits INT := 0;
  v_stamped BOOLEAN := FALSE;
BEGIN
  SELECT * INTO v_biz FROM public.businesses WHERE slug = trim(p_slug) LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;

  IF p_phone_e164 IS NULL OR trim(p_phone_e164) !~ '^\+[1-9][0-9]{7,14}$' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PHONE');
  END IF;

  SELECT * INTO v_prog FROM public.loyalty_programs WHERE business_id = v_biz.id AND is_active = true LIMIT 1;

  INSERT INTO public.customers (phone_e164, full_name)
  VALUES (trim(p_phone_e164), NULLIF(LEFT(TRIM(p_full_name), 60), ''))
  ON CONFLICT (phone_e164) DO UPDATE
    SET full_name = COALESCE(public.customers.full_name, EXCLUDED.full_name), updated_at = NOW()
  RETURNING id INTO v_cust_id;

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

  -- ON CONFLICT makes a simultaneous second sign-up for the same phone a clean "already registered"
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
  v_member_id UUID;
  v_cust_id UUID;
  v_mem_id UUID;
  v_card_id UUID;
  v_stamps INT := CASE WHEN p_grant_first_stamp THEN 1 ELSE 0 END;
BEGIN
  IF v_uid IS NULL OR NOT public.has_active_owner_access() THEN
    RAISE EXCEPTION 'ACCESS_REQUIRED';
  END IF;

  IF p_phone_e164 IS NULL OR trim(p_phone_e164) !~ '^\+[1-9][0-9]{7,14}$' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PHONE');
  END IF;

  SELECT business_id INTO v_biz_id FROM public.owner_profiles WHERE id = v_uid;
  SELECT id INTO v_prog_id FROM public.loyalty_programs WHERE business_id = v_biz_id AND is_active = true LIMIT 1;
  SELECT inactivity_days INTO v_inactivity FROM public.businesses WHERE id = v_biz_id;
  SELECT id INTO v_member_id FROM public.business_members WHERE business_id = v_biz_id AND user_id = v_uid LIMIT 1;

  INSERT INTO public.customers (phone_e164, full_name)
  VALUES (trim(p_phone_e164), NULLIF(LEFT(TRIM(p_full_name), 60), ''))
  ON CONFLICT (phone_e164) DO UPDATE
    SET full_name = COALESCE(public.customers.full_name, EXCLUDED.full_name), updated_at = NOW()
  RETURNING id INTO v_cust_id;

  INSERT INTO public.business_memberships (business_id, customer_id, last_visit_at, total_visits, next_reminder_at)
  VALUES (v_biz_id, v_cust_id, NOW(), v_stamps, NOW() + make_interval(days => COALESCE(v_inactivity, 20)))
  ON CONFLICT (business_id, customer_id) DO NOTHING
  RETURNING id INTO v_mem_id;

  IF v_mem_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_EXISTS');
  END IF;

  INSERT INTO public.loyalty_cards (business_id, membership_id, program_id, current_stamps)
  VALUES (v_biz_id, v_mem_id, v_prog_id, v_stamps)
  RETURNING id INTO v_card_id;

  IF p_grant_first_stamp AND v_member_id IS NOT NULL THEN
    INSERT INTO public.stamp_transactions (business_id, card_id, membership_id, performed_by_member_id, type, delta, stamps_after, rewards_after)
    VALUES (v_biz_id, v_card_id, v_mem_id, v_member_id, 'stamp_add', 1, v_stamps, 0);
  END IF;

  RETURN jsonb_build_object('ok', true, 'card_id', v_card_id);
END;
$function$
;

-- ------------------------------------------------------------------------------
-- 4. Public card lookup without the phone number
-- ------------------------------------------------------------------------------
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
$function$
;

-- ------------------------------------------------------------------------------
-- 5. Real monthly stats for the overview chart
--    visitors  = clients who joined or got a stamp that month
--    returning = of those, clients who joined before that month or got 2+ stamps in it
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_get_monthly_stats(p_months integer DEFAULT 6)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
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

  SELECT business_id INTO v_biz_id FROM public.owner_profiles WHERE id = v_uid;
  v_first := (date_trunc('month', NOW() AT TIME ZONE 'Africa/Cairo') - make_interval(months => v_months - 1))::date;

  RETURN (
    WITH months AS (
      SELECT generate_series(v_first, date_trunc('month', NOW() AT TIME ZONE 'Africa/Cairo')::date, interval '1 month')::date AS m
    ),
    events AS (
      SELECT st.membership_id, date_trunc('month', st.created_at AT TIME ZONE 'Africa/Cairo')::date AS m, 1 AS stamps
      FROM public.stamp_transactions st
      WHERE st.business_id = v_biz_id
        AND st.type = 'stamp_add'
        AND st.created_at AT TIME ZONE 'Africa/Cairo' >= v_first
      UNION ALL
      SELECT bm.id, date_trunc('month', bm.created_at AT TIME ZONE 'Africa/Cairo')::date, 0
      FROM public.business_memberships bm
      WHERE bm.business_id = v_biz_id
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
$function$
;

-- ------------------------------------------------------------------------------
-- Privileges
-- ------------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.owner_get_stamp_token_status(TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owner_get_monthly_stats(INT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owner_add_customer(TEXT,TEXT,BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_get_stamp_token_status(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_get_monthly_stats(INT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_add_customer(TEXT,TEXT,BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.public_enroll_customer(TEXT,TEXT,TEXT,TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_get_card_by_token(TEXT) TO anon, authenticated;

COMMIT;
