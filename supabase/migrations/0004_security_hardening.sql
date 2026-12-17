-- ==============================================================================
-- Walaa (ولاء) — 0004 Security Hardening & Schema Drift Fixes
-- Run AFTER 0003 in the Supabase SQL Editor. Safe to re-run (idempotent).
--
-- 1. Adds owner_profiles.email (used by 0003 but never created), so a fresh
--    project built from these migrations no longer breaks on sign-up.
-- 2. Stops granting the admin role from a hard-coded email in the signup trigger.
-- 3. Removes direct owner writes on tenant tables and gates direct reads behind
--    active (paid) access. All app writes already go through SECURITY DEFINER RPCs.
-- 4. owner_get_workspace returns client data only while access is active, and
--    its notification log is really capped at 25 rows.
-- 5. Enforces the per-program stamp cooldown on customer self-claims.
-- 6. Validates admin_grant_access durations.
-- 7. Revokes default PUBLIC / anon EXECUTE on owner, admin and trigger functions.
--
-- Bootstrapping an admin on a NEW project (the live admin already exists):
--   UPDATE public.owner_profiles
--   SET role = 'admin', access_expires_at = '2099-12-31'
--   WHERE email = '<admin email>';
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Schema drift: owner_profiles.email
-- ------------------------------------------------------------------------------
ALTER TABLE public.owner_profiles ADD COLUMN IF NOT EXISTS email TEXT;

UPDATE public.owner_profiles op
SET email = u.email
FROM auth.users u
WHERE u.id = op.id
  AND op.email IS NULL;

-- ------------------------------------------------------------------------------
-- 2. Signup trigger: every new account is an owner; admin is granted by hand only
-- ------------------------------------------------------------------------------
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
$function$
;

-- ------------------------------------------------------------------------------
-- 3. Tenant table RLS: read-only for owners with active access, no direct writes
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "businesses_owner_all" ON public.businesses;
DROP POLICY IF EXISTS "businesses_owner_read" ON public.businesses;
CREATE POLICY "businesses_owner_read"
  ON public.businesses
  FOR SELECT
  TO authenticated
  USING (public.is_business_owner(id) AND public.has_active_owner_access());

DROP POLICY IF EXISTS "business_members_owner_all" ON public.business_members;
DROP POLICY IF EXISTS "business_members_owner_read" ON public.business_members;
CREATE POLICY "business_members_owner_read"
  ON public.business_members
  FOR SELECT
  TO authenticated
  USING (public.is_business_owner(business_id) AND public.has_active_owner_access());

DROP POLICY IF EXISTS "loyalty_programs_owner_all" ON public.loyalty_programs;
DROP POLICY IF EXISTS "loyalty_programs_owner_read" ON public.loyalty_programs;
CREATE POLICY "loyalty_programs_owner_read"
  ON public.loyalty_programs
  FOR SELECT
  TO authenticated
  USING (public.is_business_owner(business_id) AND public.has_active_owner_access());

DROP POLICY IF EXISTS "memberships_owner_read" ON public.business_memberships;
CREATE POLICY "memberships_owner_read"
  ON public.business_memberships
  FOR SELECT
  TO authenticated
  USING (public.is_business_owner(business_id) AND public.has_active_owner_access());

DROP POLICY IF EXISTS "loyalty_cards_owner_read" ON public.loyalty_cards;
CREATE POLICY "loyalty_cards_owner_read"
  ON public.loyalty_cards
  FOR SELECT
  TO authenticated
  USING (public.is_business_owner(business_id) AND public.has_active_owner_access());

DROP POLICY IF EXISTS "stamp_transactions_owner_read" ON public.stamp_transactions;
CREATE POLICY "stamp_transactions_owner_read"
  ON public.stamp_transactions
  FOR SELECT
  TO authenticated
  USING (public.is_business_owner(business_id) AND public.has_active_owner_access());

DROP POLICY IF EXISTS "notification_logs_owner_read" ON public.notification_logs;
CREATE POLICY "notification_logs_owner_read"
  ON public.notification_logs
  FOR SELECT
  TO authenticated
  USING (public.is_business_owner(business_id) AND public.has_active_owner_access());

-- ------------------------------------------------------------------------------
-- 4. owner_get_workspace: profile always (login gate needs it), clients only when active
-- ------------------------------------------------------------------------------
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
  v_cards JSONB := '[]'::jsonb;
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
      'id', l.id,
      'customerName', l.customer_name,
      'kind', l.kind,
      'status', l.status,
      'preview', l.body,
      'createdAt', l.created_at
    ) ORDER BY l.created_at DESC), '[]'::jsonb)
    INTO v_logs
    FROM (
      SELECT nl.id, COALESCE(c.full_name, c.phone_e164) AS customer_name,
             nl.kind, nl.status, nl.body, nl.created_at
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
    'logs', v_logs
  );
END;
$function$
;

-- ------------------------------------------------------------------------------
-- 5. Customer self-claim honours loyalty_programs.stamp_cooldown_minutes.
--    A blocked claim does NOT consume the live token.
-- ------------------------------------------------------------------------------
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
  v_last_stamp_at TIMESTAMPTZ;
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

  IF COALESCE(v_prog.stamp_cooldown_minutes, 0) > 0 THEN
    SELECT MAX(created_at) INTO v_last_stamp_at
    FROM public.stamp_transactions
    WHERE card_id = v_card.id AND type = 'stamp_add';

    IF v_last_stamp_at IS NOT NULL
      AND v_last_stamp_at > NOW() - make_interval(mins => v_prog.stamp_cooldown_minutes) THEN
      RETURN jsonb_build_object('ok', false, 'code', 'COOLDOWN_ACTIVE');
    END IF;
  END IF;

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

-- ------------------------------------------------------------------------------
-- 6. admin_grant_access: reject zero, negative or absurd durations
-- ------------------------------------------------------------------------------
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

  IF p_days IS NULL OR p_days < 1 OR p_days > 3660 THEN
    RAISE EXCEPTION 'INVALID_DURATION';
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

-- ------------------------------------------------------------------------------
-- 7. Function privileges: signed-in only for owner/admin RPCs, nobody for triggers
-- ------------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.owner_create_stamp_token() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owner_get_workspace() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owner_update_settings(TEXT,TEXT,TEXT,TEXT,INT,TEXT,TEXT,BOOLEAN,INT,TEXT,TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owner_add_customer(TEXT,TEXT,BOOLEAN) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owner_delete_card(UUID) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owner_issue_stamp(UUID,BOOLEAN) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owner_redeem_reward(UUID) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_roster() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_grant_access(UUID,INT,TEXT,NUMERIC,TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_revoke_access(UUID) FROM PUBLIC, anon;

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

REVOKE EXECUTE ON FUNCTION public.handle_new_owner() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.auto_confirm_owner() FROM PUBLIC, anon, authenticated;

COMMIT;
