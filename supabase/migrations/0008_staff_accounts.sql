-- ==============================================================================
-- 0008 — Staff accounts and permissions
--
-- * Staff sign in with a username + password (an auth user whose email is
--   <username>@staff.walaa.app, created by the app's server with the service key)
-- * Each staff member has a preset role (cashier / manager) plus per-person
--   permissions the owner can switch on or off
-- * Every owner_* function now goes through walaa_require(<permissions>):
--   the owner can do everything; active staff only what they are allowed;
--   staff lose access when the shop's subscription ends or the owner turns them off
--
-- Permissions:
--   stamp            add stamps (stamp screen, scan / search a card)
--   redeem           hand out gifts
--   add_customers    register new customers
--   view_customers   see the customer list
--   delete_customers delete customers / clean up fake sign-ups
--   send_reminders   WhatsApp reminders and the "to remind" lists
--   view_reports     today's numbers and the activity log
--   edit_settings    loyalty program and reminder settings
-- Only the owner manages staff.
--
-- Safe to run more than once.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Columns
-- ------------------------------------------------------------------------------
ALTER TABLE public.business_members ADD COLUMN IF NOT EXISTS username TEXT;
ALTER TABLE public.business_members ADD COLUMN IF NOT EXISTS staff_role TEXT;
ALTER TABLE public.business_members ADD COLUMN IF NOT EXISTS permissions JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.business_members DROP CONSTRAINT IF EXISTS business_members_staff_role_check;
ALTER TABLE public.business_members ADD CONSTRAINT business_members_staff_role_check
  CHECK (staff_role IS NULL OR staff_role IN ('cashier', 'manager'));
ALTER TABLE public.business_members DROP CONSTRAINT IF EXISTS business_members_username_check;
ALTER TABLE public.business_members ADD CONSTRAINT business_members_username_check
  CHECK (username IS NULL OR username ~ '^[a-z0-9][a-z0-9._-]{2,29}$');

CREATE UNIQUE INDEX IF NOT EXISTS idx_business_members_username ON public.business_members (username)
  WHERE username IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_business_members_user ON public.business_members (user_id)
  WHERE user_id IS NOT NULL;

-- ------------------------------------------------------------------------------
-- 2. Permission presets and the gate
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.walaa_role_permissions(p_role TEXT)
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT CASE p_role
    WHEN 'manager' THEN jsonb_build_object(
      'stamp', true, 'redeem', true, 'add_customers', true, 'view_customers', true,
      'delete_customers', true, 'send_reminders', true, 'view_reports', true, 'edit_settings', true)
    ELSE jsonb_build_object(
      'stamp', true, 'redeem', true, 'add_customers', true, 'view_customers', false,
      'delete_customers', false, 'send_reminders', false, 'view_reports', false, 'edit_settings', false)
  END;
$$;

-- Keep only known permission keys, as booleans, filled from the role preset
CREATE OR REPLACE FUNCTION public.walaa_clean_permissions(p_role TEXT, p_perms JSONB)
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT jsonb_object_agg(k,
           CASE WHEN p_perms ? k AND jsonb_typeof(p_perms->k) = 'boolean' THEN p_perms->k ELSE v END)
  FROM jsonb_each(public.walaa_role_permissions(p_role)) AS e(k, v);
$$;

-- Who is signed in, for which shop, allowed to do what
CREATE OR REPLACE FUNCTION public.walaa_actor()
RETURNS TABLE (business_id UUID, member_id UUID, is_owner BOOLEAN, permissions JSONB, active BOOLEAN)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT op.business_id,
         (SELECT m.id FROM public.business_members m
          WHERE m.business_id = op.business_id AND m.user_id = op.id
          ORDER BY (m.role = 'owner') DESC LIMIT 1),
         TRUE,
         '{}'::jsonb,
         (op.role = 'admin' OR (op.access_expires_at IS NOT NULL AND op.access_expires_at > NOW()))
  FROM public.owner_profiles op
  WHERE op.id = auth.uid() AND op.business_id IS NOT NULL
  UNION ALL
  SELECT m.business_id, m.id, FALSE, m.permissions,
         m.is_active AND EXISTS (
           SELECT 1 FROM public.owner_profiles op
           WHERE op.business_id = m.business_id AND op.role = 'owner'
             AND op.access_expires_at IS NOT NULL AND op.access_expires_at > NOW())
  FROM public.business_members m
  WHERE m.user_id = auth.uid() AND m.role = 'staff'
    AND NOT EXISTS (SELECT 1 FROM public.owner_profiles op WHERE op.id = auth.uid())
  LIMIT 1;
$$;

-- Returns the shop id if the signed-in owner, or active staff with ANY of the
-- given permissions, may act. No permissions given = any active member.
CREATE OR REPLACE FUNCTION public.walaa_require(VARIADIC p_perms TEXT[] DEFAULT ARRAY[]::TEXT[])
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  a RECORD;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'ACCESS_REQUIRED';
  END IF;
  SELECT * INTO a FROM public.walaa_actor();
  IF NOT FOUND OR NOT a.active THEN
    RAISE EXCEPTION 'ACCESS_REQUIRED';
  END IF;
  IF a.business_id IS NULL THEN
    RAISE EXCEPTION 'BUSINESS_NOT_FOUND';
  END IF;
  IF a.is_owner OR COALESCE(array_length(p_perms, 1), 0) = 0 THEN
    RETURN a.business_id;
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(p_perms) p WHERE COALESCE((a.permissions->>p)::BOOLEAN, FALSE)) THEN
    RETURN a.business_id;
  END IF;
  RAISE EXCEPTION 'PERMISSION_DENIED';
END;
$$;

-- Owner-only actions (managing staff)
CREATE OR REPLACE FUNCTION public.walaa_require_owner()
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  a RECORD;
BEGIN
  SELECT * INTO a FROM public.walaa_actor();
  IF NOT FOUND OR NOT a.active THEN
    RAISE EXCEPTION 'ACCESS_REQUIRED';
  END IF;
  IF NOT a.is_owner THEN
    RAISE EXCEPTION 'PERMISSION_DENIED';
  END IF;
  RETURN a.business_id;
END;
$$;

-- Active owner OR active staff (the old name is used by the owner_* functions)
CREATE OR REPLACE FUNCTION public.has_active_owner_access()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.owner_profiles
    WHERE id = auth.uid()
      AND (role = 'admin' OR (access_expires_at IS NOT NULL AND access_expires_at > NOW()))
  ) OR EXISTS (
    SELECT 1 FROM public.walaa_actor() a WHERE NOT a.is_owner AND a.active
  );
$$;

-- RLS read policies stay owner-only: is_business_owner() does not match staff.

CREATE OR REPLACE FUNCTION public.walaa_owner_business()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT public.walaa_require();
$$;

-- ------------------------------------------------------------------------------
-- 3. Every owner_* function goes through the permission gate
-- ------------------------------------------------------------------------------
-- owner_add_customer: add_customers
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

  v_biz_id := public.walaa_require('add_customers');
  SELECT id INTO v_prog_id FROM public.loyalty_programs WHERE business_id = v_biz_id AND is_active = true LIMIT 1;
  SELECT inactivity_days INTO v_inactivity FROM public.businesses WHERE id = v_biz_id;
  v_member_id := public.walaa_current_member(v_biz_id);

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
$function$;

-- owner_create_stamp_token: stamp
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

  v_biz_id := public.walaa_require('stamp');
  IF v_biz_id IS NULL THEN
    RAISE EXCEPTION 'BUSINESS_NOT_FOUND';
  END IF;

  DELETE FROM public.stamp_qr_tokens WHERE business_id = v_biz_id AND expires_at < NOW() - INTERVAL '5 minutes';

  v_token := encode(extensions.gen_random_bytes(16), 'hex');
  INSERT INTO public.stamp_qr_tokens (token, business_id, created_by, expires_at)
  VALUES (v_token, v_biz_id, v_uid, v_exp);

  RETURN jsonb_build_object('ok', true, 'token', v_token, 'expiresAt', v_exp);
END;
$function$;

-- owner_get_stamp_token_status: stamp
CREATE OR REPLACE FUNCTION public.owner_get_stamp_token_status(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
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

  v_biz_id := public.walaa_require('stamp');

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
$function$;

-- owner_issue_stamp: stamp
CREATE OR REPLACE FUNCTION public.owner_issue_stamp(p_card_id uuid, p_override_cooldown boolean DEFAULT false, p_source text DEFAULT NULL::text)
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

  v_biz_id := public.walaa_require('stamp');
  v_member_id := public.walaa_current_member(v_biz_id);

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
    INSERT INTO public.stamp_transactions
      (business_id, card_id, membership_id, performed_by_member_id, type, delta, stamps_after, rewards_after, source)
    VALUES
      (v_biz_id, v_card.id, v_card.membership_id, v_member_id, 'stamp_add', 1, v_new_stamps, v_new_rewards,
       CASE WHEN p_source IN ('staff_scan', 'phone') THEN p_source ELSE 'staff' END);
  END IF;

  RETURN jsonb_build_object('ok', true, 'current_stamps', v_new_stamps, 'rewards_available', v_new_rewards, 'reward_unlocked', v_unlocked);
END;
$function$;

-- owner_redeem_reward: redeem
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

  v_biz_id := public.walaa_require('redeem');
  v_member_id := public.walaa_current_member(v_biz_id);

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
$function$;

-- owner_delete_card: delete_customers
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

  v_biz_id := public.walaa_require('delete_customers');
  SELECT membership_id INTO v_mem_id FROM public.loyalty_cards WHERE id = p_card_id AND business_id = v_biz_id;
  IF v_mem_id IS NULL THEN
    RETURN jsonb_build_object('ok', false);
  END IF;

  DELETE FROM public.business_memberships WHERE id = v_mem_id;
  RETURN jsonb_build_object('ok', true);
END;
$function$;

-- owner_get_monthly_stats: view_reports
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
$function$;

-- owner_update_settings: edit_settings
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

  v_biz_id := public.walaa_require('edit_settings');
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
$function$;

-- owner_delete_recent_customers: delete_customers
CREATE OR REPLACE FUNCTION public.owner_delete_recent_customers(p_hours integer, p_dry_run boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz_id UUID := public.walaa_require('delete_customers');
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

-- owner_find_card_by_code: stamp, redeem
CREATE OR REPLACE FUNCTION public.owner_find_card_by_code(p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz_id UUID := public.walaa_require('stamp', 'redeem');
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

-- owner_mark_whatsapp_reminded: send_reminders
CREATE OR REPLACE FUNCTION public.owner_mark_whatsapp_reminded(p_card_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz_id UUID := public.walaa_require('send_reminders');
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

-- owner_search_cards: stamp, redeem, view_customers, send_reminders
CREATE OR REPLACE FUNCTION public.owner_search_cards(p_query text DEFAULT ''::text, p_offset integer DEFAULT 0, p_limit integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz_id UUID := public.walaa_require('stamp', 'redeem', 'view_customers', 'send_reminders');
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

-- owner_set_reminder_hour: edit_settings
CREATE OR REPLACE FUNCTION public.owner_set_reminder_hour(p_hour integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz_id UUID := public.walaa_require('edit_settings');
BEGIN
  IF p_hour IS NULL OR p_hour < 0 OR p_hour > 23 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_HOUR');
  END IF;
  UPDATE public.businesses SET reminder_hour = p_hour, updated_at = NOW() WHERE id = v_biz_id;
  RETURN jsonb_build_object('ok', true);
END;
$function$;

-- owner_get_overview: view_reports, send_reminders
CREATE OR REPLACE FUNCTION public.owner_get_overview()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz UUID;
  v_required INT;
  v_today_start TIMESTAMPTZ := date_trunc('day', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo';
  v_week_start TIMESTAMPTZ;
  v_week_now TIMESTAMPTZ := now() - INTERVAL '7 days';
  v_today JSONB;
  v_last_week JSONB;
  v_late JSONB;
  v_almost JSONB;
BEGIN
  v_biz := public.walaa_require('view_reports', 'send_reminders');
  v_week_start := v_today_start - INTERVAL '7 days';
  SELECT stamps_required INTO v_required FROM public.loyalty_programs
  WHERE business_id = v_biz AND is_active ORDER BY created_at DESC LIMIT 1;

  SELECT jsonb_build_object(
    'visits', COUNT(DISTINCT card_id) FILTER (WHERE type = 'stamp_add'),
    'stamps', COALESCE(SUM(delta) FILTER (WHERE type = 'stamp_add'), 0),
    'gifts', COUNT(*) FILTER (WHERE type = 'reward_redeem'))
  INTO v_today
  FROM public.stamp_transactions
  WHERE business_id = v_biz AND created_at >= v_today_start;

  SELECT jsonb_build_object(
    'visits', COUNT(DISTINCT card_id) FILTER (WHERE type = 'stamp_add'),
    'stamps', COALESCE(SUM(delta) FILTER (WHERE type = 'stamp_add'), 0),
    'gifts', COUNT(*) FILTER (WHERE type = 'reward_redeem'))
  INTO v_last_week
  FROM public.stamp_transactions
  WHERE business_id = v_biz AND created_at >= v_week_start AND created_at < v_week_now;

  v_today := v_today || jsonb_build_object('newClients',
    (SELECT COUNT(*) FROM public.business_memberships WHERE business_id = v_biz AND created_at >= v_today_start));
  v_last_week := v_last_week || jsonb_build_object('newClients',
    (SELECT COUNT(*) FROM public.business_memberships
     WHERE business_id = v_biz AND created_at >= v_week_start AND created_at < v_week_now));

  -- Regulars whose expected visit passed (30 min grace) and who haven't come since
  SELECT COALESCE(jsonb_agg(x ORDER BY (x->>'expectedAt') DESC), '[]'::jsonb) INTO v_late
  FROM (
    SELECT public.walaa_card_json(lc, bm, c) || jsonb_build_object(
             'expectedAt', bm.next_expected_at,
             'usualMinute', bm.usual_minute,
             'usualGapDays', bm.usual_gap_days,
             'patternVisits', bm.pattern_visits) AS x
    FROM public.business_memberships bm
    JOIN public.loyalty_cards lc ON lc.membership_id = bm.id
    JOIN public.customers c ON c.id = bm.customer_id
    WHERE bm.business_id = v_biz
      AND bm.pattern_regular
      AND bm.next_expected_at <= now() - INTERVAL '30 minutes'
      AND bm.next_expected_at >= now() - INTERVAL '45 days'
      AND (bm.last_visit_at IS NULL OR bm.last_visit_at < bm.next_expected_at - INTERVAL '3 hours')
    ORDER BY bm.next_expected_at DESC
    LIMIT 30
  ) t;

  SELECT COALESCE(jsonb_agg(x), '[]'::jsonb) INTO v_almost
  FROM (
    SELECT public.walaa_card_json(lc, bm, c) AS x
    FROM public.loyalty_cards lc
    JOIN public.business_memberships bm ON bm.id = lc.membership_id
    JOIN public.customers c ON c.id = bm.customer_id
    WHERE lc.business_id = v_biz AND v_required IS NOT NULL
      AND lc.current_stamps = v_required - 1 AND v_required > 1
    ORDER BY bm.last_visit_at DESC NULLS LAST
    LIMIT 12
  ) t;

  RETURN jsonb_build_object(
    'today', v_today,
    'lastWeek', v_last_week,
    'late', v_late,
    'almost', v_almost,
    'regulars', (SELECT COUNT(*) FROM public.business_memberships WHERE business_id = v_biz AND pattern_regular),
    'now', now()
  );
END;
$function$;

-- owner_get_activity: view_reports
CREATE OR REPLACE FUNCTION public.owner_get_activity(p_before timestamp with time zone DEFAULT NULL::timestamp with time zone, p_limit integer DEFAULT 40, p_member uuid DEFAULT NULL::uuid, p_day date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz UUID;
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 40), 1), 100);
  v_from TIMESTAMPTZ;
  v_to TIMESTAMPTZ;
  v_events JSONB;
  v_members JSONB;
BEGIN
  v_biz := public.walaa_require('view_reports');

  IF p_day IS NOT NULL THEN
    v_from := p_day::TIMESTAMP AT TIME ZONE 'Africa/Cairo';
    v_to := (p_day + 1)::TIMESTAMP AT TIME ZONE 'Africa/Cairo';
  ELSE
    v_from := '-infinity';
    v_to := 'infinity';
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
             'customerName', c.full_name,
             'phone', c.phone_e164,
             'memberId', st.performed_by_member_id,
             'memberName', m.display_name,
             'memberRole', m.role,
             'source', st.source,
             'delta', st.delta,
             'stampsAfter', st.stamps_after,
             'rewardsAfter', st.rewards_after,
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
             'customerName', c.full_name,
             'phone', c.phone_e164,
             'memberId', bm.added_by_member_id,
             'memberName', m.display_name,
             'memberRole', m.role,
             'source', bm.joined_via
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
             'customerName', c.full_name,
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

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'id', m.id, 'name', m.display_name, 'role', m.role, 'active', m.is_active)
         ORDER BY (m.role = 'owner') DESC, m.display_name), '[]'::jsonb)
  INTO v_members
  FROM public.business_members m
  WHERE m.business_id = v_biz;

  RETURN jsonb_build_object(
    'events', v_events,
    'members', v_members,
    'hasMore', jsonb_array_length(v_events) = v_limit
  );
END;
$function$;

-- handle_new_owner: skip staff logins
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
    'owner',
    NULL
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$function$;

-- ------------------------------------------------------------------------------
-- 4. Workspace: owner as before; staff get the shop plus only what they may see
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_get_workspace()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  c_full_limit CONSTANT INT := 300;
  c_page CONSTANT INT := 50;
  v_uid UUID := auth.uid();
  v_profile RECORD;
  v_actor RECORD;
  v_member RECORD;
  v_biz_id UUID;
  v_biz RECORD;
  v_prog RECORD;
  v_perms JSONB;
  v_is_owner BOOLEAN;
  v_profile_json JSONB;
  v_see_cards BOOLEAN;
  v_see_due BOOLEAN;
  v_see_totals BOOLEAN;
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
  IF FOUND THEN
    v_is_owner := TRUE;
    v_biz_id := v_profile.business_id;
    v_profile_json := to_jsonb(v_profile) || jsonb_build_object('kind', 'owner');
    v_perms := public.walaa_role_permissions('manager');
  ELSE
    SELECT * INTO v_member FROM public.business_members
    WHERE user_id = v_uid AND role = 'staff' LIMIT 1;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('profile', NULL);
    END IF;
    SELECT * INTO v_actor FROM public.walaa_actor();
    v_is_owner := FALSE;
    v_biz_id := v_member.business_id;
    v_perms := v_member.permissions;
    -- Staff see the shop's subscription end as their own access window
    v_profile_json := jsonb_build_object(
      'kind', 'staff',
      'id', v_uid,
      'role', 'staff',
      'member_id', v_member.id,
      'full_name', v_member.display_name,
      'username', v_member.username,
      'staff_role', v_member.staff_role,
      'permissions', v_member.permissions,
      'is_active', v_member.is_active,
      'business_id', v_member.business_id,
      'access_expires_at', CASE WHEN COALESCE(v_actor.active, FALSE)
        THEN (SELECT MAX(access_expires_at) FROM public.owner_profiles
              WHERE business_id = v_member.business_id AND role = 'owner')
        ELSE NULL END);
  END IF;

  SELECT * INTO v_biz FROM public.businesses WHERE id = v_biz_id;
  SELECT * INTO v_prog FROM public.loyalty_programs WHERE business_id = v_biz_id AND is_active = true LIMIT 1;

  v_see_cards := v_is_owner OR COALESCE((v_perms->>'view_customers')::BOOLEAN, FALSE)
                 OR COALESCE((v_perms->>'send_reminders')::BOOLEAN, FALSE)
                 OR COALESCE((v_perms->>'view_reports')::BOOLEAN, FALSE);
  v_see_due := v_is_owner OR COALESCE((v_perms->>'send_reminders')::BOOLEAN, FALSE);
  v_see_totals := v_is_owner OR COALESCE((v_perms->>'view_reports')::BOOLEAN, FALSE)
                  OR COALESCE((v_perms->>'view_customers')::BOOLEAN, FALSE);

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
    WHERE lc.business_id = v_biz_id;

    v_paged := v_total > c_full_limit;
    IF NOT v_see_totals THEN
      v_totals := NULL;
    END IF;

    IF v_see_cards THEN
      SELECT COALESCE(jsonb_agg(public.walaa_card_json(lc, bm, c) ORDER BY bm.updated_at DESC, lc.id), '[]'::jsonb)
      INTO v_cards
      FROM (
        SELECT lc0.id
        FROM public.loyalty_cards lc0
        JOIN public.business_memberships bm0 ON bm0.id = lc0.membership_id
        WHERE lc0.business_id = v_biz_id
        ORDER BY bm0.updated_at DESC, lc0.id
        LIMIT CASE WHEN v_paged THEN c_page ELSE c_full_limit END
      ) pick
      JOIN public.loyalty_cards lc ON lc.id = pick.id
      JOIN public.business_memberships bm ON bm.id = lc.membership_id
      JOIN public.customers c ON c.id = bm.customer_id;
    ELSE
      v_paged := TRUE;  -- staff without the list search the server instead
    END IF;

    IF v_see_due THEN
      SELECT COALESCE(jsonb_agg(public.walaa_card_json(lc, bm, c) ORDER BY COALESCE(bm.last_visit_at, bm.created_at)), '[]'::jsonb)
      INTO v_due
      FROM (
        SELECT lc0.id
        FROM public.loyalty_cards lc0
        JOIN public.business_memberships bm0 ON bm0.id = lc0.membership_id
        WHERE lc0.business_id = v_biz_id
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
        WHERE nl.business_id = v_biz_id
        ORDER BY nl.created_at DESC
        LIMIT 25
      ) l;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'profile', v_profile_json,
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
$$;

-- ------------------------------------------------------------------------------
-- 5. Managing staff (owner only)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.walaa_staff_json(m public.business_members)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT jsonb_build_object(
    'id', m.id,
    'name', m.display_name,
    'username', m.username,
    'role', m.role,
    'staffRole', m.staff_role,
    'permissions', CASE WHEN m.role = 'owner' THEN public.walaa_role_permissions('manager') ELSE m.permissions END,
    'active', m.is_active,
    'hasLogin', m.user_id IS NOT NULL,
    'createdAt', m.created_at,
    'lastActionAt', (SELECT MAX(created_at) FROM public.stamp_transactions st WHERE st.performed_by_member_id = m.id),
    'stampsToday', (SELECT COUNT(*) FROM public.stamp_transactions st
                    WHERE st.performed_by_member_id = m.id AND st.type = 'stamp_add'
                      AND st.created_at >= date_trunc('day', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo')
  );
$$;

CREATE OR REPLACE FUNCTION public.owner_list_staff()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz UUID := public.walaa_require_owner();
BEGIN
  RETURN jsonb_build_object(
    'staff', COALESCE((
      SELECT jsonb_agg(public.walaa_staff_json(m) ORDER BY (m.role = 'owner') DESC, m.is_active DESC, m.created_at)
      FROM public.business_members m WHERE m.business_id = v_biz), '[]'::jsonb),
    'presets', jsonb_build_object(
      'cashier', public.walaa_role_permissions('cashier'),
      'manager', public.walaa_role_permissions('manager'))
  );
END;
$$;

-- Name, role, permissions, on/off. Changing the role resets permissions to its preset
-- unless p_permissions is given.
CREATE OR REPLACE FUNCTION public.owner_update_staff(
  p_member_id UUID,
  p_name TEXT DEFAULT NULL,
  p_staff_role TEXT DEFAULT NULL,
  p_permissions JSONB DEFAULT NULL,
  p_active BOOLEAN DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz UUID := public.walaa_require_owner();
  v_m public.business_members;
  v_role TEXT;
  v_name TEXT := NULLIF(TRIM(p_name), '');
BEGIN
  SELECT * INTO v_m FROM public.business_members
  WHERE id = p_member_id AND business_id = v_biz AND role = 'staff'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'STAFF_NOT_FOUND';
  END IF;
  IF v_name IS NOT NULL AND length(v_name) > 40 THEN
    RAISE EXCEPTION 'NAME_TOO_LONG';
  END IF;
  IF p_staff_role IS NOT NULL AND p_staff_role NOT IN ('cashier', 'manager') THEN
    RAISE EXCEPTION 'INVALID_ROLE';
  END IF;

  v_role := COALESCE(p_staff_role, v_m.staff_role, 'cashier');

  UPDATE public.business_members SET
    display_name = COALESCE(v_name, display_name),
    display_name_ar = COALESCE(v_name, display_name_ar),
    staff_role = v_role,
    permissions = CASE
      WHEN p_permissions IS NOT NULL THEN public.walaa_clean_permissions(v_role, p_permissions)
      WHEN p_staff_role IS NOT NULL AND p_staff_role IS DISTINCT FROM v_m.staff_role THEN public.walaa_role_permissions(v_role)
      ELSE permissions END,
    is_active = COALESCE(p_active, is_active),
    updated_at = NOW()
  WHERE id = v_m.id
  RETURNING * INTO v_m;

  RETURN public.walaa_staff_json(v_m);
END;
$$;

-- Called by the app's server (service key) after it verified the owner's session
-- and created the login. Checks everything again here.
CREATE OR REPLACE FUNCTION public.service_add_staff(
  p_owner_id UUID,
  p_user_id UUID,
  p_username TEXT,
  p_name TEXT,
  p_staff_role TEXT DEFAULT 'cashier',
  p_permissions JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz UUID;
  v_role TEXT := COALESCE(p_staff_role, 'cashier');
  v_name TEXT := NULLIF(TRIM(p_name), '');
  v_m public.business_members;
BEGIN
  SELECT business_id INTO v_biz FROM public.owner_profiles
  WHERE id = p_owner_id AND role IN ('owner', 'admin')
    AND (role = 'admin' OR (access_expires_at IS NOT NULL AND access_expires_at > NOW()));
  IF v_biz IS NULL THEN
    RAISE EXCEPTION 'ACCESS_REQUIRED';
  END IF;
  IF v_role NOT IN ('cashier', 'manager') THEN
    RAISE EXCEPTION 'INVALID_ROLE';
  END IF;
  IF v_name IS NULL OR length(v_name) > 40 THEN
    RAISE EXCEPTION 'INVALID_NAME';
  END IF;
  IF (SELECT COUNT(*) FROM public.business_members WHERE business_id = v_biz AND role = 'staff') >= 30 THEN
    RAISE EXCEPTION 'TOO_MANY_STAFF';
  END IF;

  INSERT INTO public.business_members
    (business_id, user_id, role, display_name, display_name_ar, username, staff_role, permissions)
  VALUES
    (v_biz, p_user_id, 'staff', v_name, v_name, lower(p_username), v_role,
     public.walaa_clean_permissions(v_role, COALESCE(p_permissions, '{}'::jsonb)))
  RETURNING * INTO v_m;

  RETURN public.walaa_staff_json(v_m);
END;
$$;

-- For a password reset: the login of a staff member of this owner's shop
CREATE OR REPLACE FUNCTION public.service_staff_login(p_owner_id UUID, p_member_id UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT m.user_id FROM public.business_members m
  JOIN public.owner_profiles op ON op.business_id = m.business_id
  WHERE op.id = p_owner_id AND m.id = p_member_id AND m.role = 'staff'
    AND (op.role = 'admin' OR (op.access_expires_at IS NOT NULL AND op.access_expires_at > NOW()));
$$;

-- Staff rows made before this migration start as cashiers
UPDATE public.business_members
SET staff_role = 'cashier', permissions = public.walaa_role_permissions('cashier')
WHERE role = 'staff' AND staff_role IS NULL;

-- ------------------------------------------------------------------------------
-- 6. Grants
-- ------------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.walaa_role_permissions(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_clean_permissions(TEXT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_actor() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_require(TEXT[]) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_require_owner() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_owner_business() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_staff_json(public.business_members) FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.service_add_staff(UUID, UUID, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.service_staff_login(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.service_add_staff(UUID, UUID, TEXT, TEXT, TEXT, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_staff_login(UUID, UUID) TO service_role;

REVOKE EXECUTE ON FUNCTION public.owner_list_staff() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owner_update_staff(UUID, TEXT, TEXT, JSONB, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_list_staff() TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_update_staff(UUID, TEXT, TEXT, JSONB, BOOLEAN) TO authenticated;

COMMIT;
