-- ==============================================================================
-- 0014: one place where a stamp is given, taken back, or a gift handed out
--
-- * walaa_apply_stamp(): the only code that adds stamps. Carries extra stamps to
--   the next card, keeps a started card's own number of stamps, remembers the
--   gift's name, double-stamp day, first real stamp of a waiting card, and the
--   friend's stamp for whoever sent them.
-- * owner_undo_transaction(): takes a stamp or a handed-out gift back.
-- * Two stamps too close together ask first, and are marked when given anyway.
-- * Search: 4 digits = the end of the number only. Staff who may not see the
--   customer list get nothing without typing.
--
-- Answers of the older functions only gain fields, so the app that is live today
-- keeps working. Safe to run more than once. Run after 0013.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Columns
-- ------------------------------------------------------------------------------
-- 'welcome' = the shop's free first stamp, 'referral' = a friend came. Neither is a visit.
ALTER TABLE public.stamp_transactions DROP CONSTRAINT IF EXISTS stamp_transactions_source_check;
ALTER TABLE public.stamp_transactions ADD CONSTRAINT stamp_transactions_source_check
  CHECK (source IS NULL OR source IN ('counter_qr', 'staff_scan', 'phone', 'staff', 'join_self', 'join_staff', 'welcome', 'referral'));

-- A welcome stamp has no staff member behind it
ALTER TABLE public.stamp_transactions ALTER COLUMN performed_by_member_id DROP NOT NULL;

-- How many stamps the finished card had: needed to take its last stamp back
ALTER TABLE public.card_rewards ADD COLUMN IF NOT EXISTS stamps_required INT;

-- ------------------------------------------------------------------------------
-- 2. Small helpers
-- ------------------------------------------------------------------------------
-- A stamp that means the customer was in the shop
CREATE OR REPLACE FUNCTION public.walaa_is_visit(p_type TEXT, p_source TEXT, p_reversed_at TIMESTAMPTZ)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT p_type = 'stamp_add' AND p_reversed_at IS NULL AND COALESCE(p_source, '') NOT IN ('welcome', 'referral');
$$;

CREATE OR REPLACE FUNCTION public.walaa_last_stamp_at(p_card_id UUID)
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT MAX(created_at) FROM public.stamp_transactions
  WHERE card_id = p_card_id AND public.walaa_is_visit(type, source, reversed_at);
$$;

-- Minutes left before this card may be stamped again (0 = now)
CREATE OR REPLACE FUNCTION public.walaa_cooldown_left(p_card_id UUID)
RETURNS INT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT GREATEST(0, COALESCE(ceil(EXTRACT(EPOCH FROM
           public.walaa_last_stamp_at(lc.id) + make_interval(mins => COALESCE(lp.stamp_cooldown_minutes, 0)) - NOW()) / 60.0), 0))::INT
  FROM public.loyalty_cards lc JOIN public.loyalty_programs lp ON lp.id = lc.program_id
  WHERE lc.id = p_card_id;
$$;

-- Does the signed-in person hold this permission? (owners hold all)
CREATE OR REPLACE FUNCTION public.walaa_may(p_perm TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT COALESCE((SELECT a.active AND (a.is_owner OR COALESCE((a.permissions->>p_perm)::BOOLEAN, FALSE))
                   FROM public.walaa_actor() a), FALSE);
$$;

-- One card for the counter. The owner's private note stays with those who see the customer list.
CREATE OR REPLACE FUNCTION public.walaa_counter_card(p_card_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT CASE WHEN public.walaa_may('view_customers') THEN j ELSE j - 'note' END
         || jsonb_build_object('cooldownLeft', public.walaa_cooldown_left(p_card_id))
  FROM (SELECT public.walaa_card_json(lc, bm, c) AS j
        FROM public.loyalty_cards lc
        JOIN public.business_memberships bm ON bm.id = lc.membership_id
        JOIN public.customers c ON c.id = bm.customer_id
        WHERE lc.id = p_card_id) x;
$$;

-- The gift's name as the shop has it now, never empty
CREATE OR REPLACE FUNCTION public.walaa_reward_names(p public.loyalty_programs)
RETURNS TABLE (title TEXT, title_ar TEXT)
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT COALESCE(NULLIF(btrim(p.reward_title), ''), NULLIF(btrim(p.reward_title_ar), ''), 'Gift'),
         COALESCE(NULLIF(btrim(p.reward_title_ar), ''), NULLIF(btrim(p.reward_title), ''), 'هدية');
$$;

-- Same letters whichever way they were typed: أحمد = احمد, فاطمة = فاطمه
CREATE OR REPLACE FUNCTION public.walaa_plain_name(p TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT translate(lower(btrim(COALESCE(p, ''))), 'أإآٱةىئؤـًٌٍَُِّْ', 'ااااهييو');
$$;

-- Visits only, without the ones taken back (same rules as 0007 otherwise)
CREATE OR REPLACE FUNCTION public.walaa_refresh_pattern(p_card_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_membership UUID;
  v_count INT;
  v_gap NUMERIC;
  v_gap_spread NUMERIC;
  v_minute NUMERIC;
  v_minute_spread NUMERIC;
  v_last TIMESTAMPTZ;
  v_regular BOOLEAN;
  v_days INT;
  v_expected TIMESTAMPTZ;
BEGIN
  SELECT membership_id INTO v_membership FROM public.loyalty_cards WHERE id = p_card_id;
  IF v_membership IS NULL THEN RETURN; END IF;

  WITH raw AS (
    SELECT created_at FROM public.stamp_transactions
    WHERE card_id = p_card_id AND public.walaa_is_visit(type, source, reversed_at)
    ORDER BY created_at DESC
    LIMIT 60
  ), marked AS (
    SELECT created_at, lag(created_at) OVER (ORDER BY created_at) AS prev FROM raw
  ), visits AS (
    SELECT created_at FROM marked
    WHERE prev IS NULL OR created_at - prev > INTERVAL '3 hours'
    ORDER BY created_at DESC
    LIMIT 10
  ), v AS (
    SELECT created_at AS at,
           EXTRACT(EPOCH FROM created_at - lag(created_at) OVER (ORDER BY created_at)) / 86400.0 AS gap,
           EXTRACT(HOUR FROM created_at AT TIME ZONE 'Africa/Cairo') * 60
             + EXTRACT(MINUTE FROM created_at AT TIME ZONE 'Africa/Cairo') AS minute
    FROM visits
  ), s AS (
    SELECT COUNT(*) AS n, MAX(at) AS last_at,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY gap) FILTER (WHERE gap IS NOT NULL) AS gap,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY minute) AS minute
    FROM v
  )
  SELECT s.n, s.last_at, s.gap, s.minute,
         (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY abs(v.gap - s.gap)) FROM v WHERE v.gap IS NOT NULL),
         (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY abs(v.minute - s.minute)) FROM v)
  INTO v_count, v_last, v_gap, v_minute, v_gap_spread, v_minute_spread
  FROM s;

  IF v_count < 3 OR v_gap IS NULL THEN
    UPDATE public.business_memberships
    SET pattern_visits = v_count, usual_gap_days = NULL, usual_minute = NULL,
        pattern_regular = FALSE, next_expected_at = NULL
    WHERE id = v_membership;
    RETURN;
  END IF;

  v_regular := v_gap_spread <= GREATEST(v_gap * 0.4, 0.5) AND v_minute_spread <= 90;

  v_days := GREATEST(1, round(v_gap)::INT);
  v_expected := (((v_last AT TIME ZONE 'Africa/Cairo')::DATE + v_days)::TIMESTAMP
                 + make_interval(mins => round(v_minute)::INT)) AT TIME ZONE 'Africa/Cairo';

  UPDATE public.business_memberships
  SET pattern_visits = v_count,
      usual_gap_days = round(v_gap, 2),
      usual_minute = round(v_minute)::INT,
      pattern_regular = v_regular,
      next_expected_at = CASE WHEN v_regular THEN v_expected ELSE NULL END
  WHERE id = v_membership;
END;
$$;

-- ------------------------------------------------------------------------------
-- 3. The stamp itself
--    Callers check permission, cooldown and shop state first.
--    p_source 'welcome' and 'referral' are not visits: they don't touch the last
--    visit, the waiting mark, the hidden mark or the double day.
--    transaction.details gains: rewards_earned, double, was_pending, prev (for undo),
--    referral_tx_id.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.walaa_apply_stamp(
  p_card_id UUID,
  p_member_id UUID,
  p_source TEXT,
  p_delta INT DEFAULT 1,
  p_details JSONB DEFAULT NULL,
  p_cooldown_overridden BOOLEAN DEFAULT FALSE,
  p_branch_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_card public.loyalty_cards;
  v_mem public.business_memberships;
  v_prog public.loyalty_programs;
  v_biz public.businesses;
  v_visit BOOLEAN := COALESCE(p_source, '') NOT IN ('welcome', 'referral');
  v_service BOOLEAN;
  v_double BOOLEAN := FALSE;
  v_first BOOLEAN;
  v_delta INT := GREATEST(0, COALESCE(p_delta, 1));
  v_req INT;
  v_total INT;
  v_earned INT := 0;
  v_title TEXT;
  v_title_ar TEXT;
  v_gift TEXT;
  v_details JSONB := COALESCE(p_details, '{}'::jsonb);
  v_tx UUID := gen_random_uuid();
  v_ref_card UUID;
  v_ref JSONB;
BEGIN
  SELECT * INTO v_card FROM public.loyalty_cards WHERE id = p_card_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'CARD_NOT_FOUND'; END IF;
  SELECT * INTO v_mem FROM public.business_memberships WHERE id = v_card.membership_id FOR UPDATE;
  SELECT * INTO v_prog FROM public.loyalty_programs WHERE id = v_card.program_id;
  SELECT * INTO v_biz FROM public.businesses WHERE id = v_card.business_id;
  v_service := public.walaa_has_feature(v_biz.id, 'service_stamps');
  SELECT n.title, n.title_ar INTO v_title, v_title_ar FROM public.walaa_reward_names(v_prog) n;

  IF v_visit AND NOT v_service AND v_biz.double_stamp_day IS NOT NULL
     AND EXTRACT(DOW FROM NOW() AT TIME ZONE 'Africa/Cairo')::INT = v_biz.double_stamp_day THEN
    v_delta := v_delta * 2;
    v_double := TRUE;
    v_details := v_details || '{"double": true}'::jsonb;
  END IF;

  v_req := CASE WHEN v_card.current_stamps > 0 THEN COALESCE(v_card.stamps_required, v_prog.stamps_required)
                ELSE v_prog.stamps_required END;
  v_total := v_card.current_stamps + v_delta;

  IF v_service THEN
    -- Stamps are a balance that pays for gifts
    v_gift := public.walaa_gift_reached(v_biz.id, v_card.current_stamps, v_total);
  ELSE
    WHILE v_total >= v_req LOOP
      v_total := v_total - v_req;
      v_earned := v_earned + 1;
      INSERT INTO public.card_rewards (business_id, card_id, title, title_ar, earned_tx_id, stamps_required)
      VALUES (v_biz.id, v_card.id, v_title, v_title_ar, v_tx, v_req);
      v_req := v_prog.stamps_required;
    END LOOP;
    IF v_earned > 0 THEN
      v_details := v_details || jsonb_build_object('rewards_earned', v_earned);
    END IF;
  END IF;

  UPDATE public.loyalty_cards
  SET current_stamps = v_total,
      rewards_available = rewards_available + v_earned,
      stamps_required = CASE WHEN v_total = 0 THEN NULL
                             WHEN v_service THEN stamps_required
                             ELSE v_req END,
      updated_at = NOW()
  WHERE id = v_card.id
  RETURNING * INTO v_card;

  IF v_visit THEN
    v_first := NOT EXISTS (SELECT 1 FROM public.stamp_transactions t
                           WHERE t.card_id = v_card.id AND public.walaa_is_visit(t.type, t.source, t.reversed_at));
    v_details := v_details || jsonb_build_object('prev', jsonb_build_object(
      'last_visit_at', v_mem.last_visit_at, 'reminded_for', v_mem.inactivity_reminder_sent_for_visit_at));
    IF v_mem.pending THEN
      v_details := v_details || '{"was_pending": true}'::jsonb;
    END IF;
    UPDATE public.business_memberships
    SET last_visit_at = NOW(),
        total_visits = total_visits + 1,
        next_reminder_at = NOW() + make_interval(days => COALESCE(v_biz.inactivity_days, 20)),
        inactivity_reminder_sent_for_visit_at = NULL,
        pending = FALSE,
        hidden_at = NULL,
        updated_at = NOW()
    WHERE id = v_mem.id;
  END IF;

  INSERT INTO public.stamp_transactions
    (id, business_id, card_id, membership_id, performed_by_member_id, type, delta, stamps_after, rewards_after,
     source, details, cooldown_overridden, branch_id)
  VALUES
    (v_tx, v_biz.id, v_card.id, v_mem.id, p_member_id, 'stamp_add', v_delta, v_card.current_stamps, v_card.rewards_available,
     p_source, NULLIF(v_details, '{}'::jsonb), COALESCE(p_cooldown_overridden, FALSE),
     COALESCE(p_branch_id, (SELECT m.branch_id FROM public.business_members m WHERE m.id = p_member_id)));

  -- Someone sent this friend: one stamp for them, once, on the friend's first visit
  IF v_visit AND v_first AND v_biz.referral_enabled
     AND v_mem.referred_by_membership_id IS NOT NULL AND v_mem.referred_by_membership_id <> v_mem.id
     AND v_mem.referral_rewarded_at IS NULL THEN
    SELECT lc.id INTO v_ref_card
    FROM public.loyalty_cards lc
    WHERE lc.membership_id = v_mem.referred_by_membership_id AND lc.business_id = v_biz.id;
    IF v_ref_card IS NOT NULL THEN
      v_ref := public.walaa_apply_stamp(v_ref_card, p_member_id, 'referral', 1,
                 jsonb_build_object('friend_membership_id', v_mem.id), FALSE, p_branch_id);
      UPDATE public.business_memberships SET referral_rewarded_at = NOW() WHERE id = v_mem.id;
      UPDATE public.stamp_transactions
      SET details = COALESCE(details, '{}'::jsonb) || jsonb_build_object('referral_tx_id', v_ref->>'transaction_id')
      WHERE id = v_tx;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'current_stamps', v_card.current_stamps,
    'stamps_required', CASE WHEN v_card.current_stamps > 0 THEN COALESCE(v_card.stamps_required, v_prog.stamps_required)
                            ELSE v_prog.stamps_required END,
    'rewards_available', v_card.rewards_available,
    'reward_unlocked', v_earned > 0 OR v_gift IS NOT NULL,
    'rewards_earned', v_earned,
    'reward_title', CASE WHEN v_earned > 0 THEN v_title END,
    'reward_title_ar', CASE WHEN v_earned > 0 THEN v_title_ar END,
    'delta', v_delta,
    'double', v_double,
    'gift', v_gift,
    'transaction_id', v_tx);
END;
$$;

-- The shop's free first stamp on a brand-new card. Call right after making the card.
CREATE OR REPLACE FUNCTION public.walaa_first_stamp_gift(p_card_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.loyalty_cards lc JOIN public.businesses b ON b.id = lc.business_id
                 WHERE lc.id = p_card_id AND b.first_stamp_gift)
     OR EXISTS (SELECT 1 FROM public.stamp_transactions WHERE card_id = p_card_id) THEN
    RETURN FALSE;
  END IF;
  PERFORM public.walaa_apply_stamp(p_card_id, NULL, 'welcome', 1);
  RETURN TRUE;
END;
$$;

-- A gift handed out: closes the chosen one, or the oldest
CREATE OR REPLACE FUNCTION public.walaa_apply_redeem(p_card_id UUID, p_member_id UUID, p_reward_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_card public.loyalty_cards;
  v_prog public.loyalty_programs;
  v_r public.card_rewards;
  v_title TEXT;
  v_title_ar TEXT;
  v_tx UUID := gen_random_uuid();
BEGIN
  SELECT * INTO v_card FROM public.loyalty_cards WHERE id = p_card_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', FALSE, 'code', 'CARD_NOT_FOUND'); END IF;
  IF v_card.rewards_available < 1 THEN RETURN jsonb_build_object('ok', FALSE, 'code', 'NO_GIFT'); END IF;

  SELECT * INTO v_r FROM public.card_rewards
  WHERE card_id = v_card.id AND redeemed_at IS NULL AND (p_reward_id IS NULL OR id = p_reward_id)
  ORDER BY earned_at, id LIMIT 1;
  IF FOUND THEN
    v_title := v_r.title; v_title_ar := v_r.title_ar;
    UPDATE public.card_rewards SET redeemed_at = NOW(), redeemed_tx_id = v_tx WHERE id = v_r.id;
  ELSIF p_reward_id IS NOT NULL THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'NO_GIFT');
  ELSE
    SELECT * INTO v_prog FROM public.loyalty_programs WHERE id = v_card.program_id;
    SELECT n.title, n.title_ar INTO v_title, v_title_ar FROM public.walaa_reward_names(v_prog) n;
  END IF;

  UPDATE public.loyalty_cards
  SET rewards_available = rewards_available - 1, total_rewards_redeemed = total_rewards_redeemed + 1, updated_at = NOW()
  WHERE id = v_card.id RETURNING * INTO v_card;

  INSERT INTO public.stamp_transactions
    (id, business_id, card_id, membership_id, performed_by_member_id, type, delta, stamps_after, rewards_after, details, branch_id)
  VALUES (v_tx, v_card.business_id, v_card.id, v_card.membership_id, p_member_id, 'reward_redeem', -1,
          v_card.current_stamps, v_card.rewards_available,
          jsonb_build_object('reward', jsonb_build_object('id', v_r.id, 'title', v_title, 'titleAr', v_title_ar)),
          (SELECT m.branch_id FROM public.business_members m WHERE m.id = p_member_id));

  RETURN jsonb_build_object('ok', TRUE, 'current_stamps', v_card.current_stamps, 'rewards_available', v_card.rewards_available,
                            'reward_title', v_title, 'reward_title_ar', v_title_ar, 'transaction_id', v_tx);
END;
$$;

-- ------------------------------------------------------------------------------
-- 4. Stamping from the dashboard
-- ------------------------------------------------------------------------------
-- p_confirm_cooldown: "yes, I'm sure" after the COOLDOWN answer.
-- p_override_cooldown: what the older app always sends; still works, but is marked.
-- p_request_id: the same id sent twice (a retry after a lost answer) stamps once.
DROP FUNCTION IF EXISTS public.owner_issue_stamp(UUID, BOOLEAN, TEXT, JSONB);
CREATE OR REPLACE FUNCTION public.owner_issue_stamp(
  p_card_id UUID,
  p_override_cooldown BOOLEAN DEFAULT FALSE,
  p_source TEXT DEFAULT NULL,
  p_services JSONB DEFAULT NULL,
  p_confirm_cooldown BOOLEAN DEFAULT FALSE,
  p_request_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz_id UUID := public.walaa_require('stamp');
  v_member_id UUID := public.walaa_current_member(v_biz_id);
  v_key TEXT := NULLIF(LEFT(btrim(p_request_id), 80), '');
  v_old public.stamp_transactions;
  v_calc RECORD;
  v_delta INT := 1;
  v_details JSONB;
  v_left INT;
  v_res JSONB;
BEGIN
  PERFORM 1 FROM public.loyalty_cards WHERE id = p_card_id AND business_id = v_biz_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'CARD_NOT_FOUND'; END IF;

  IF v_key IS NOT NULL THEN
    SELECT * INTO v_old FROM public.stamp_transactions
    WHERE business_id = v_biz_id AND idempotency_key = v_key AND card_id = p_card_id;
    IF FOUND THEN
      RETURN jsonb_build_object('ok', TRUE, 'repeated', TRUE,
        'current_stamps', v_old.stamps_after, 'rewards_available', v_old.rewards_after,
        'rewards_earned', COALESCE((v_old.details->>'rewards_earned')::INT, 0),
        'reward_unlocked', COALESCE((v_old.details->>'rewards_earned')::INT, 0) > 0,
        'delta', v_old.delta, 'double', COALESCE((v_old.details->>'double')::BOOLEAN, FALSE),
        'transaction_id', v_old.id, 'card', public.walaa_counter_card(p_card_id));
    END IF;
  END IF;

  IF public.walaa_has_feature(v_biz_id, 'service_stamps') THEN
    SELECT * INTO v_calc FROM public.walaa_service_stamps(v_biz_id, p_services);
    IF COALESCE(v_calc.picked, 0) = 0 THEN
      RETURN jsonb_build_object('ok', FALSE, 'code', 'PICK_SERVICE', 'card', public.walaa_counter_card(p_card_id));
    END IF;
    v_delta := v_calc.stamps;
    v_details := v_calc.details;
  END IF;

  v_left := public.walaa_cooldown_left(p_card_id);
  IF v_left > 0 AND NOT COALESCE(p_confirm_cooldown, FALSE) AND NOT COALESCE(p_override_cooldown, FALSE) THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'COOLDOWN', 'minutes_left', v_left,
      'last_stamp_at', public.walaa_last_stamp_at(p_card_id), 'card', public.walaa_counter_card(p_card_id));
  END IF;

  v_res := public.walaa_apply_stamp(p_card_id, v_member_id,
             CASE WHEN p_source IN ('staff_scan', 'phone', 'join_staff') THEN p_source ELSE 'staff' END,
             v_delta, v_details, v_left > 0);
  IF v_key IS NOT NULL THEN
    UPDATE public.stamp_transactions SET idempotency_key = v_key WHERE id = (v_res->>'transaction_id')::UUID;
  END IF;
  RETURN v_res || jsonb_build_object('cooldown_overridden', v_left > 0, 'card', public.walaa_counter_card(p_card_id));
END;
$$;

-- Scan = stamp, in one trip. Answers the card too, also when it asks something first.
CREATE OR REPLACE FUNCTION public.staff_scan_stamp(
  p_code TEXT,
  p_services JSONB DEFAULT NULL,
  p_confirm_cooldown BOOLEAN DEFAULT FALSE,
  p_request_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_found JSONB := public.owner_find_card_by_code(p_code);
BEGIN
  IF NOT COALESCE((v_found->>'ok')::BOOLEAN, FALSE) THEN
    RETURN v_found;
  END IF;
  RETURN public.owner_issue_stamp((v_found->'card'->>'id')::UUID, FALSE, 'staff_scan', p_services, p_confirm_cooldown, p_request_id);
END;
$$;

DROP FUNCTION IF EXISTS public.owner_redeem_reward(UUID);
CREATE OR REPLACE FUNCTION public.owner_redeem_reward(
  p_card_id UUID, p_reward_id UUID DEFAULT NULL, p_request_id TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz_id UUID := public.walaa_require('redeem');
  v_key TEXT := NULLIF(LEFT(btrim(p_request_id), 80), '');
  v_old public.stamp_transactions;
  v_res JSONB;
BEGIN
  PERFORM 1 FROM public.loyalty_cards WHERE id = p_card_id AND business_id = v_biz_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'CARD_NOT_FOUND');
  END IF;
  SELECT * INTO v_old FROM public.stamp_transactions
  WHERE business_id = v_biz_id AND idempotency_key = v_key AND card_id = p_card_id;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', TRUE, 'repeated', TRUE, 'current_stamps', v_old.stamps_after,
      'rewards_available', v_old.rewards_after, 'reward_title', v_old.details->'reward'->>'title',
      'reward_title_ar', v_old.details->'reward'->>'titleAr', 'transaction_id', v_old.id,
      'card', public.walaa_counter_card(p_card_id));
  END IF;
  v_res := public.walaa_apply_redeem(p_card_id, public.walaa_current_member(v_biz_id), p_reward_id);
  IF (v_res->>'ok')::BOOLEAN THEN
    UPDATE public.stamp_transactions SET idempotency_key = v_key WHERE id = (v_res->>'transaction_id')::UUID;
  END IF;
  RETURN v_res || jsonb_build_object('card', public.walaa_counter_card(p_card_id));
END;
$$;

-- A gift from the list, paid with stamps
DROP FUNCTION IF EXISTS public.owner_redeem_gift(UUID, UUID);
CREATE OR REPLACE FUNCTION public.owner_redeem_gift(p_card_id UUID, p_gift_id UUID, p_request_id TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz_id UUID := public.walaa_require('redeem');
  v_member_id UUID := public.walaa_current_member(v_biz_id);
  v_key TEXT := NULLIF(LEFT(btrim(p_request_id), 80), '');
  v_card public.loyalty_cards;
  v_gift RECORD;
  v_old public.stamp_transactions;
  v_tx UUID;
BEGIN
  SELECT * INTO v_card FROM public.loyalty_cards WHERE id = p_card_id AND business_id = v_biz_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'CARD_NOT_FOUND');
  END IF;
  SELECT * INTO v_old FROM public.stamp_transactions
  WHERE business_id = v_biz_id AND idempotency_key = v_key AND card_id = p_card_id;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', TRUE, 'repeated', TRUE, 'current_stamps', v_old.stamps_after,
      'rewards_available', v_old.rewards_after, 'transaction_id', v_old.id, 'card', public.walaa_counter_card(p_card_id));
  END IF;
  SELECT * INTO v_gift FROM public.shop_gifts WHERE id = p_gift_id AND business_id = v_biz_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'GIFT_NOT_FOUND');
  END IF;
  IF v_card.current_stamps < v_gift.cost_stamps THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'NOT_ENOUGH_STAMPS', 'current_stamps', v_card.current_stamps);
  END IF;

  UPDATE public.loyalty_cards
  SET current_stamps = current_stamps - v_gift.cost_stamps,
      stamps_required = CASE WHEN current_stamps = v_gift.cost_stamps THEN NULL ELSE stamps_required END,
      total_rewards_redeemed = total_rewards_redeemed + 1, updated_at = NOW()
  WHERE id = v_card.id RETURNING * INTO v_card;

  INSERT INTO public.stamp_transactions
    (business_id, card_id, membership_id, performed_by_member_id, type, delta, stamps_after, rewards_after, details, branch_id, idempotency_key)
  VALUES (v_biz_id, v_card.id, v_card.membership_id, v_member_id, 'reward_redeem', -v_gift.cost_stamps, v_card.current_stamps,
          v_card.rewards_available,
          jsonb_build_object('gift', jsonb_build_object('id', v_gift.id, 'title', v_gift.title, 'cost', v_gift.cost_stamps)),
          (SELECT m.branch_id FROM public.business_members m WHERE m.id = v_member_id), v_key)
  RETURNING id INTO v_tx;

  RETURN jsonb_build_object('ok', TRUE, 'current_stamps', v_card.current_stamps, 'rewards_available', v_card.rewards_available,
                            'transaction_id', v_tx, 'card', public.walaa_counter_card(p_card_id));
END;
$$;

-- ------------------------------------------------------------------------------
-- 5. Take one back
-- ------------------------------------------------------------------------------
-- Moves the card back by exactly what the transaction did. If the stamps fall below
-- zero, the finished card they came from is reopened and its gift removed, unless the
-- customer already has the gift (GIFT_TAKEN).
CREATE OR REPLACE FUNCTION public.walaa_reverse_transaction(p_tx_id UUID, p_member_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_tx public.stamp_transactions;
  v_card public.loyalty_cards;
  v_mem public.business_memberships;
  v_prog public.loyalty_programs;
  v_r public.card_rewards;
  v_cur INT;
  v_req INT;
  v_drop UUID[] := ARRAY[]::UUID[];
  v_last TIMESTAMPTZ;
  v_prev JSONB;
  v_service BOOLEAN;
BEGIN
  SELECT card_id INTO v_card.id FROM public.stamp_transactions WHERE id = p_tx_id;
  SELECT * INTO v_card FROM public.loyalty_cards WHERE id = v_card.id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', FALSE, 'code', 'NOT_FOUND'); END IF;
  SELECT * INTO v_tx FROM public.stamp_transactions WHERE id = p_tx_id FOR UPDATE;
  IF v_tx.type NOT IN ('stamp_add', 'reward_redeem') THEN RETURN jsonb_build_object('ok', FALSE, 'code', 'NOT_FOUND'); END IF;
  IF v_tx.reversed_at IS NOT NULL THEN RETURN jsonb_build_object('ok', FALSE, 'code', 'ALREADY_UNDONE'); END IF;
  SELECT * INTO v_mem FROM public.business_memberships WHERE id = v_card.membership_id FOR UPDATE;
  SELECT * INTO v_prog FROM public.loyalty_programs WHERE id = v_card.program_id;

  IF v_tx.type = 'reward_redeem' THEN
    IF v_tx.details ? 'gift' THEN
      -- Paid with stamps: give the stamps back
      UPDATE public.loyalty_cards
      SET current_stamps = current_stamps - v_tx.delta, total_rewards_redeemed = GREATEST(0, total_rewards_redeemed - 1), updated_at = NOW()
      WHERE id = v_card.id;
    ELSE
      UPDATE public.card_rewards SET redeemed_at = NULL, redeemed_tx_id = NULL WHERE redeemed_tx_id = v_tx.id AND card_id = v_card.id;
      IF NOT FOUND THEN
        -- Handed out before gifts had their own rows
        INSERT INTO public.card_rewards (business_id, card_id, title, title_ar, earned_at)
        SELECT v_card.business_id, v_card.id, n.title, n.title_ar, v_tx.created_at FROM public.walaa_reward_names(v_prog) n;
      END IF;
      UPDATE public.loyalty_cards
      SET rewards_available = rewards_available + 1, total_rewards_redeemed = GREATEST(0, total_rewards_redeemed - 1), updated_at = NOW()
      WHERE id = v_card.id;
    END IF;
    UPDATE public.stamp_transactions SET reversed_at = NOW(), reversed_by_member_id = p_member_id WHERE id = v_tx.id;
    RETURN jsonb_build_object('ok', TRUE);
  END IF;

  v_service := COALESCE(v_tx.details ? 'services', FALSE) OR public.walaa_has_feature(v_card.business_id, 'service_stamps');
  v_cur := v_card.current_stamps - v_tx.delta;
  v_req := v_card.stamps_required;
  WHILE v_cur < 0 LOOP
    v_r := NULL;
    IF NOT v_service THEN
      SELECT * INTO v_r FROM public.card_rewards
      WHERE card_id = v_card.id AND redeemed_at IS NULL AND earned_at >= v_tx.created_at AND NOT (id = ANY (v_drop))
      ORDER BY earned_at DESC, id DESC LIMIT 1;
    END IF;
    IF v_r.id IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'code', 'GIFT_TAKEN'); END IF;
    v_drop := v_drop || v_r.id;
    v_req := COALESCE(v_r.stamps_required, v_prog.stamps_required);
    v_cur := v_cur + v_req;
  END LOOP;

  DELETE FROM public.card_rewards WHERE id = ANY (v_drop);
  UPDATE public.loyalty_cards
  SET current_stamps = v_cur,
      stamps_required = CASE WHEN v_cur = 0 THEN NULL ELSE v_req END,
      rewards_available = GREATEST(0, rewards_available - cardinality(v_drop)),
      updated_at = NOW()
  WHERE id = v_card.id;
  UPDATE public.stamp_transactions SET reversed_at = NOW(), reversed_by_member_id = p_member_id WHERE id = v_tx.id;

  IF COALESCE(v_tx.source, '') NOT IN ('welcome', 'referral') THEN
    v_prev := v_tx.details->'prev';
    v_last := public.walaa_last_stamp_at(v_card.id);
    UPDATE public.business_memberships
    SET total_visits = GREATEST(0, total_visits - 1),
        -- Only when it was the latest visit does the last visit move back
        last_visit_at = CASE WHEN last_visit_at > v_tx.created_at THEN last_visit_at
                             ELSE COALESCE(v_last, (v_prev->>'last_visit_at')::TIMESTAMPTZ, created_at) END,
        inactivity_reminder_sent_for_visit_at = CASE WHEN last_visit_at > v_tx.created_at THEN inactivity_reminder_sent_for_visit_at
                             ELSE (v_prev->>'reminded_for')::TIMESTAMPTZ END,
        pending = pending OR (v_last IS NULL AND COALESCE((v_tx.details->>'was_pending')::BOOLEAN, FALSE)),
        updated_at = NOW()
    WHERE id = v_mem.id;
    UPDATE public.business_memberships bm
    SET next_reminder_at = COALESCE(bm.last_visit_at, bm.created_at) + make_interval(days => COALESCE(b.inactivity_days, 20))
    FROM public.businesses b WHERE b.id = bm.business_id AND bm.id = v_mem.id;

    -- The friend's stamp goes back too, so it is paid on the real first visit.
    -- If it already became a gift that was taken, it stays paid.
    IF v_tx.details ? 'referral_tx_id' THEN
      IF COALESCE((public.walaa_reverse_transaction((v_tx.details->>'referral_tx_id')::UUID, p_member_id)->>'ok')::BOOLEAN, FALSE) THEN
        UPDATE public.business_memberships SET referral_rewarded_at = NULL WHERE id = v_mem.id;
      END IF;
    END IF;
  END IF;

  PERFORM public.walaa_refresh_pattern(v_card.id);
  -- Don't tell the customer about a stamp that is gone
  UPDATE public.notification_logs SET status = 'skipped'
  WHERE membership_id = v_mem.id AND created_at = v_tx.created_at AND status = 'queued'
    AND kind IN ('stamp_added', 'reward_unlocked');
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_undo_transaction(p_tx_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz_id UUID := public.walaa_require('stamp', 'redeem');
  v_tx public.stamp_transactions;
  v_card public.loyalty_cards;
  v_res JSONB;
BEGIN
  SELECT * INTO v_tx FROM public.stamp_transactions WHERE id = p_tx_id AND business_id = v_biz_id;
  IF NOT FOUND OR v_tx.type NOT IN ('stamp_add', 'reward_redeem') THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'NOT_FOUND');
  END IF;
  PERFORM public.walaa_require(CASE WHEN v_tx.type = 'stamp_add' THEN 'stamp' ELSE 'redeem' END);
  IF v_tx.reversed_at IS NULL AND v_tx.created_at < NOW() - INTERVAL '10 minutes' AND NOT public.walaa_may('edit_settings') THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'TOO_LATE');
  END IF;

  v_res := public.walaa_reverse_transaction(p_tx_id, public.walaa_current_member(v_biz_id));
  IF NOT (v_res->>'ok')::BOOLEAN THEN RETURN v_res; END IF;

  SELECT * INTO v_card FROM public.loyalty_cards WHERE id = v_tx.card_id;
  RETURN jsonb_build_object('ok', TRUE, 'type', v_tx.type,
    'current_stamps', v_card.current_stamps, 'rewards_available', v_card.rewards_available,
    'stamps_required', public.walaa_counter_card(v_card.id)->'stampsRequired',
    'card', public.walaa_counter_card(v_card.id));
END;
$$;

-- ------------------------------------------------------------------------------
-- 6. The code on the counter
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_get_stamp_token_status(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz_id UUID := public.walaa_require('stamp');
  v_tok RECORD;
  v_card JSONB;
  v_tx public.stamp_transactions;
BEGIN
  SELECT * INTO v_tok FROM public.stamp_qr_tokens WHERE token = trim(p_token) AND business_id = v_biz_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'INVALID_TOKEN');
  END IF;
  IF v_tok.used_at IS NULL THEN
    RETURN jsonb_build_object('ok', TRUE, 'used', FALSE, 'expired', v_tok.expires_at <= NOW());
  END IF;

  v_card := public.walaa_counter_card(v_tok.used_by_card_id);
  SELECT * INTO v_tx FROM public.stamp_transactions
  WHERE card_id = v_tok.used_by_card_id AND created_at = v_tok.used_at
    AND public.walaa_is_visit(type, source, NULL)
  LIMIT 1;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'used', TRUE,
    'expired', FALSE,
    'cardId', v_tok.used_by_card_id,
    'customerName', COALESCE(v_card->>'customerName', v_card->>'phoneE164'),
    'currentStamps', (v_card->>'currentStamps')::INT,
    'rewardsAvailable', (v_card->>'rewardsAvailable')::INT,
    'stampsRequired', (v_card->>'stampsRequired')::INT,
    'delta', v_tx.delta,
    'rewardsEarned', COALESCE((v_tx.details->>'rewards_earned')::INT, 0),
    'transactionId', v_tx.id,
    'reversed', v_tx.reversed_at IS NOT NULL,
    'card', v_card
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.public_claim_stamp_token(p_token TEXT, p_card_qr_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_tok RECORD;
  v_card public.loyalty_cards;
  v_member_id UUID;
  v_left INT;
  v_res JSONB;
BEGIN
  SELECT * INTO v_card FROM public.loyalty_cards WHERE qr_token = trim(p_card_qr_token) FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'CARD_NOT_FOUND');
  END IF;
  SELECT * INTO v_tok FROM public.stamp_qr_tokens
  WHERE token = trim(p_token) AND business_id = v_card.business_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'INVALID_TOKEN');
  END IF;
  IF v_tok.used_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'ALREADY_USED');
  END IF;
  IF v_tok.expires_at <= NOW() THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'EXPIRED');
  END IF;

  v_left := public.walaa_cooldown_left(v_card.id);
  IF v_left > 0 THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'COOLDOWN_ACTIVE', 'minutesLeft', v_left);
  END IF;

  SELECT id INTO v_member_id FROM public.business_members
  WHERE business_id = v_card.business_id AND user_id = v_tok.created_by LIMIT 1;

  v_res := public.walaa_apply_stamp(v_card.id, v_member_id, 'counter_qr', COALESCE(v_tok.stamps, 1), v_tok.details);
  UPDATE public.stamp_qr_tokens SET used_at = NOW(), used_by_card_id = v_card.id WHERE token = v_tok.token;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'currentStamps', v_res->'current_stamps',
    'stampsRequired', v_res->'stamps_required',
    'rewardsAvailable', v_res->'rewards_available',
    'rewardUnlocked', v_res->'reward_unlocked',
    'rewardTitle', v_res->'reward_title',
    'rewardTitleAr', v_res->'reward_title_ar',
    'delta', v_res->'delta',
    'double', v_res->'double',
    'gift', v_res->'gift'
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 7. A new customer at the counter
-- ------------------------------------------------------------------------------
-- Someone the owner had hidden, or who joined from the poster and was never stamped,
-- simply gets their stamp. Anyone else already here comes back with their card, so the
-- screen can offer to stamp it.
CREATE OR REPLACE FUNCTION public.owner_add_customer(p_phone_e164 TEXT, p_full_name TEXT DEFAULT NULL, p_grant_first_stamp BOOLEAN DEFAULT TRUE)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz_id UUID := public.walaa_require('add_customers');
  v_member_id UUID := public.walaa_current_member(v_biz_id);
  v_phone TEXT := btrim(COALESCE(p_phone_e164, ''));
  v_name TEXT := NULLIF(LEFT(btrim(p_full_name), 60), '');
  v_prog_id UUID;
  v_cust_id UUID;
  v_mem public.business_memberships;
  v_card_id UUID;
  v_new BOOLEAN := FALSE;
  v_res JSONB := '{}'::jsonb;
BEGIN
  IF v_phone !~ '^\+[1-9][0-9]{7,14}$' THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'INVALID_PHONE');
  END IF;

  -- A shop that hasn't written its gift yet has nothing to promise
  IF NOT public.walaa_has_feature(v_biz_id, 'service_stamps')
     AND EXISTS (SELECT 1 FROM public.loyalty_programs p WHERE p.business_id = v_biz_id AND p.is_active
                 AND btrim(COALESCE(p.reward_title_ar, '')) = '' AND btrim(COALESCE(p.reward_title, '')) = '') THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'GIFT_NOT_SET');
  END IF;

  -- The person is shared by all shops, the name is not
  INSERT INTO public.customers (phone_e164) VALUES (v_phone)
  ON CONFLICT (phone_e164) DO UPDATE SET updated_at = NOW()
  RETURNING id INTO v_cust_id;

  INSERT INTO public.business_memberships (business_id, customer_id, display_name, last_visit_at, next_reminder_at)
  SELECT v_biz_id, v_cust_id, v_name, NOW(), NOW() + make_interval(days => COALESCE(b.inactivity_days, 20))
  FROM public.businesses b WHERE b.id = v_biz_id
  ON CONFLICT (business_id, customer_id) DO NOTHING
  RETURNING * INTO v_mem;

  IF v_mem.id IS NOT NULL THEN
    v_new := TRUE;
    SELECT id INTO v_prog_id FROM public.loyalty_programs WHERE business_id = v_biz_id AND is_active LIMIT 1;
    INSERT INTO public.loyalty_cards (business_id, membership_id, program_id)
    VALUES (v_biz_id, v_mem.id, v_prog_id)
    RETURNING id INTO v_card_id;
    PERFORM public.walaa_first_stamp_gift(v_card_id);
  ELSE
    SELECT * INTO v_mem FROM public.business_memberships WHERE business_id = v_biz_id AND customer_id = v_cust_id FOR UPDATE;
    SELECT id INTO v_card_id FROM public.loyalty_cards WHERE membership_id = v_mem.id;
    IF v_mem.hidden_at IS NULL AND NOT v_mem.pending THEN
      RETURN jsonb_build_object('ok', FALSE, 'code', 'ALREADY_EXISTS', 'card_id', v_card_id,
                                'card', public.walaa_counter_card(v_card_id));
    END IF;
    UPDATE public.business_memberships
    SET display_name = COALESCE(v_name, display_name), hidden_at = NULL, updated_at = NOW()
    WHERE id = v_mem.id;
  END IF;

  IF COALESCE(p_grant_first_stamp, TRUE) THEN
    v_res := public.walaa_apply_stamp(v_card_id, v_member_id, 'join_staff', 1);
  END IF;

  RETURN jsonb_build_object('ok', TRUE) || v_res
         || jsonb_build_object('card_id', v_card_id, 'is_new', v_new, 'card', public.walaa_counter_card(v_card_id));
END;
$$;

-- ------------------------------------------------------------------------------
-- 8. Finding a customer
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_find_card_by_code(p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz_id UUID := public.walaa_require('stamp', 'redeem');
  v_code TEXT;
  v_lc public.loyalty_cards;
BEGIN
  -- Accepts "walaa:card:K74QXZ", "K74-QXZ", "k74qxz"
  v_code := regexp_replace(upper(COALESCE(p_code, '')), '^WALAA:CARD:', '');
  v_code := regexp_replace(v_code, '[^0-9A-Z]', '', 'g');
  IF length(v_code) <> 6 THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'INVALID_CODE');
  END IF;
  SELECT * INTO v_lc FROM public.loyalty_cards WHERE stamp_code = v_code;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'NOT_FOUND');
  END IF;
  IF v_lc.business_id <> v_biz_id THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'OTHER_SHOP');
  END IF;
  RETURN jsonb_build_object(
    'ok', TRUE,
    'card', public.walaa_counter_card(v_lc.id),
    'lastStampAt', public.walaa_last_stamp_at(v_lc.id),
    'stampedRecently', public.walaa_cooldown_left(v_lc.id) > 0
  );
END;
$$;

-- One customer by the card's id (the "stamp" button on the customer's page)
CREATE OR REPLACE FUNCTION public.staff_get_card(p_card_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz_id UUID := public.walaa_require('stamp', 'redeem');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.loyalty_cards WHERE id = p_card_id AND business_id = v_biz_id) THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'CARD_NOT_FOUND');
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'card', public.walaa_counter_card(p_card_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_search_cards(p_query TEXT DEFAULT ''::text, p_offset INTEGER DEFAULT 0, p_limit INTEGER DEFAULT 50)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz_id UUID := public.walaa_require('stamp', 'redeem', 'view_customers', 'send_reminders');
  v_list BOOLEAN := public.walaa_may('view_customers') OR public.walaa_may('send_reminders') OR public.walaa_may('view_reports');
  v_q TEXT := translate(btrim(COALESCE(p_query, '')), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
  v_name TEXT;
  v_digits TEXT;
  v_end TEXT;
  v_any TEXT;
  v_limit INT := LEAST(100, GREATEST(1, COALESCE(p_limit, 50)));
  v_offset INT := GREATEST(0, COALESCE(p_offset, 0));
  v_total INT;
  v_rows JSONB;
BEGIN
  v_name := public.walaa_plain_name(v_q);
  IF v_q ~ '^[0-9+() .-]+$' THEN
    v_digits := regexp_replace(v_q, '[^0-9]', '', 'g');
    v_name := NULL;
    IF length(v_digits) = 4 THEN
      v_end := v_digits;              -- "the last 4 digits"
    ELSIF length(v_digits) > 4 OR (v_list AND length(v_digits) = 3) THEN
      v_any := ltrim(v_digits, '0');  -- a local 010... number matches +2010...
      IF length(v_any) < 3 THEN v_any := NULL; END IF;
    END IF;
  END IF;

  -- Staff without the customer list must type something real, and see a short answer
  IF NOT v_list THEN
    IF v_end IS NULL AND v_any IS NULL AND length(COALESCE(v_name, '')) < 2 THEN
      RETURN jsonb_build_object('total', 0, 'cards', '[]'::jsonb);
    END IF;
    v_limit := LEAST(v_limit, 10);
    v_offset := 0;
  END IF;

  WITH matches AS (
    SELECT lc.id, bm.updated_at
    FROM public.loyalty_cards lc
    JOIN public.business_memberships bm ON bm.id = lc.membership_id
    JOIN public.customers c ON c.id = bm.customer_id
    WHERE lc.business_id = v_biz_id
      AND bm.hidden_at IS NULL
      AND (
        v_q = ''
        OR (v_name <> '' AND position(v_name IN public.walaa_plain_name(bm.display_name)) > 0)
        OR (v_end IS NOT NULL AND right(c.phone_e164, 4) = v_end)
        OR (v_any IS NOT NULL AND position(v_any IN c.phone_e164) > 0)
        OR upper(replace(v_q, '-', '')) = lc.stamp_code
      )
  ),
  page AS (
    SELECT id, updated_at FROM matches ORDER BY updated_at DESC, id OFFSET v_offset LIMIT v_limit
  )
  SELECT (SELECT COUNT(*) FROM matches),
         COALESCE(jsonb_agg(public.walaa_counter_card(page.id) ORDER BY page.updated_at DESC, page.id), '[]'::jsonb)
  INTO v_total, v_rows
  FROM page;

  RETURN jsonb_build_object('total', COALESCE(CASE WHEN v_list THEN v_total ELSE LEAST(v_total, v_limit) END, 0), 'cards', v_rows);
END;
$$;

-- ------------------------------------------------------------------------------
-- 9. "Stamped today" for the person at the counter
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.staff_my_day()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz_id UUID := public.walaa_require('stamp', 'redeem');
  v_member UUID := public.walaa_current_member(v_biz_id);
  v_any_time BOOLEAN := public.walaa_may('edit_settings');
  v_today TIMESTAMPTZ := date_trunc('day', NOW() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo';
BEGIN
  RETURN jsonb_build_object(
    'ok', TRUE,
    'count', (SELECT COUNT(*) FROM public.stamp_transactions st
              WHERE st.performed_by_member_id = v_member AND st.business_id = v_biz_id AND st.created_at >= v_today
                AND public.walaa_is_visit(st.type, st.source, st.reversed_at)),
    'last', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', t.id, 'at', t.created_at, 'type', t.type, 'delta', t.delta,
               'name', COALESCE(bm.display_name, c.phone_e164),
               'stampsAfter', t.stamps_after, 'rewardsEarned', COALESCE((t.details->>'rewards_earned')::INT, 0),
               'gift', COALESCE(t.details->'reward'->>'titleAr', t.details->'gift'->>'title'),
               'reversed', t.reversed_at IS NOT NULL,
               'canUndo', t.reversed_at IS NULL AND (v_any_time OR t.created_at > NOW() - INTERVAL '10 minutes')
             ) ORDER BY t.created_at DESC)
      FROM (SELECT * FROM public.stamp_transactions st
            WHERE st.performed_by_member_id = v_member AND st.business_id = v_biz_id
              AND st.type IN ('stamp_add', 'reward_redeem') AND COALESCE(st.source, '') NOT IN ('welcome', 'referral')
            ORDER BY st.created_at DESC LIMIT 10) t
      JOIN public.business_memberships bm ON bm.id = t.membership_id
      JOIN public.customers c ON c.id = bm.customer_id), '[]'::jsonb)
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 10. Team list: today's stamps without the ones taken back, and the branch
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
    -- NULL while the login is still an old username one
    'email', CASE WHEN m.role = 'staff' THEN
      (SELECT u.email FROM auth.users u
       WHERE u.id = m.user_id AND u.email NOT LIKE '%@staff.walaa.app') END,
    'role', m.role,
    'staffRole', m.staff_role,
    'permissions', CASE WHEN m.role = 'owner' THEN public.walaa_role_permissions('manager') ELSE m.permissions END,
    'active', m.is_active,
    'hasLogin', m.user_id IS NOT NULL,
    'createdAt', m.created_at,
    'branchId', m.branch_id,
    'branchName', (SELECT b.name FROM public.branches b WHERE b.id = m.branch_id),
    'lastActionAt', (SELECT MAX(created_at) FROM public.stamp_transactions st WHERE st.performed_by_member_id = m.id),
    'stampsToday', (SELECT COUNT(*) FROM public.stamp_transactions st
                    WHERE st.performed_by_member_id = m.id AND public.walaa_is_visit(st.type, st.source, st.reversed_at)
                      AND st.created_at >= date_trunc('day', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo'),
    'tooSoonToday', (SELECT COUNT(*) FROM public.stamp_transactions st
                    WHERE st.performed_by_member_id = m.id AND st.cooldown_overridden AND st.reversed_at IS NULL
                      AND st.created_at >= date_trunc('day', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo')
  );
$$;

-- p_branch_id moves the person to a branch; p_no_branch takes them out of any
DROP FUNCTION IF EXISTS public.owner_update_staff(UUID, TEXT, TEXT, JSONB, BOOLEAN);
CREATE OR REPLACE FUNCTION public.owner_update_staff(
  p_member_id UUID,
  p_name TEXT DEFAULT NULL,
  p_staff_role TEXT DEFAULT NULL,
  p_permissions JSONB DEFAULT NULL,
  p_active BOOLEAN DEFAULT NULL,
  p_branch_id UUID DEFAULT NULL,
  p_no_branch BOOLEAN DEFAULT FALSE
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
  IF p_branch_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.branches WHERE id = p_branch_id AND business_id = v_biz) THEN
    RAISE EXCEPTION 'BRANCH_NOT_FOUND';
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
    branch_id = CASE WHEN COALESCE(p_no_branch, FALSE) THEN NULL ELSE COALESCE(p_branch_id, branch_id) END,
    updated_at = NOW()
  WHERE id = v_m.id
  RETURNING * INTO v_m;

  RETURN public.walaa_staff_json(v_m);
END;
$$;

-- ------------------------------------------------------------------------------
-- 11. The two server-only functions from 0001, on the same core
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.issue_stamp(
  p_business_id UUID, p_card_id UUID, p_member_id UUID,
  p_idempotency_key TEXT DEFAULT NULL, p_override_cooldown BOOLEAN DEFAULT FALSE)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_old public.stamp_transactions;
  v_left INT;
  v_res JSONB;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.business_members WHERE id = p_member_id AND business_id = p_business_id AND is_active) THEN
    RAISE EXCEPTION 'UNAUTHORIZED_MEMBER';
  END IF;
  PERFORM 1 FROM public.loyalty_cards WHERE id = p_card_id AND business_id = p_business_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'CARD_NOT_FOUND'; END IF;
  SELECT * INTO v_old FROM public.stamp_transactions WHERE business_id = p_business_id AND idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN jsonb_build_object('idempotent', TRUE, 'transaction_id', v_old.id, 'current_stamps', v_old.stamps_after,
                              'rewards_available', v_old.rewards_after, 'reward_unlocked', FALSE);
  END IF;
  v_left := public.walaa_cooldown_left(p_card_id);
  IF v_left > 0 AND NOT COALESCE(p_override_cooldown, FALSE) THEN RAISE EXCEPTION 'COOLDOWN_ACTIVE'; END IF;
  v_res := public.walaa_apply_stamp(p_card_id, p_member_id, 'staff', 1, NULL, v_left > 0);
  UPDATE public.stamp_transactions SET idempotency_key = p_idempotency_key WHERE id = (v_res->>'transaction_id')::UUID;
  RETURN v_res || jsonb_build_object('idempotent', FALSE);
END;
$$;

CREATE OR REPLACE FUNCTION public.redeem_reward(
  p_business_id UUID, p_card_id UUID, p_member_id UUID, p_idempotency_key TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_old public.stamp_transactions;
  v_res JSONB;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.business_members WHERE id = p_member_id AND business_id = p_business_id AND is_active) THEN
    RAISE EXCEPTION 'UNAUTHORIZED_MEMBER';
  END IF;
  PERFORM 1 FROM public.loyalty_cards WHERE id = p_card_id AND business_id = p_business_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'CARD_NOT_FOUND'; END IF;
  SELECT * INTO v_old FROM public.stamp_transactions WHERE business_id = p_business_id AND idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN jsonb_build_object('idempotent', TRUE, 'current_stamps', v_old.stamps_after, 'rewards_available', v_old.rewards_after);
  END IF;
  v_res := public.walaa_apply_redeem(p_card_id, p_member_id);
  IF NOT (v_res->>'ok')::BOOLEAN THEN RAISE EXCEPTION 'NO_REWARD_AVAILABLE'; END IF;
  UPDATE public.stamp_transactions SET idempotency_key = p_idempotency_key WHERE id = (v_res->>'transaction_id')::UUID;
  RETURN v_res || jsonb_build_object('idempotent', FALSE);
END;
$$;

-- ------------------------------------------------------------------------------
-- 12. Grants
-- ------------------------------------------------------------------------------
DO $$
DECLARE f TEXT;
BEGIN
  -- Internal: never callable from outside
  FOREACH f IN ARRAY ARRAY[
    'walaa_is_visit(text, text, timestamptz)', 'walaa_last_stamp_at(uuid)', 'walaa_cooldown_left(uuid)', 'walaa_may(text)',
    'walaa_counter_card(uuid)', 'walaa_reward_names(public.loyalty_programs)', 'walaa_plain_name(text)',
    'walaa_refresh_pattern(uuid)', 'walaa_apply_stamp(uuid, uuid, text, int, jsonb, boolean, uuid)',
    'walaa_first_stamp_gift(uuid)', 'walaa_apply_redeem(uuid, uuid, uuid)', 'walaa_reverse_transaction(uuid, uuid)',
    'walaa_staff_json(public.business_members)'] LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
  -- Signed-in owners and staff
  FOREACH f IN ARRAY ARRAY[
    'owner_issue_stamp(uuid, boolean, text, jsonb, boolean, text)', 'staff_scan_stamp(text, jsonb, boolean, text)',
    'owner_redeem_reward(uuid, uuid, text)', 'owner_redeem_gift(uuid, uuid, text)', 'owner_undo_transaction(uuid)',
    'owner_get_stamp_token_status(text)', 'owner_add_customer(text, text, boolean)', 'owner_find_card_by_code(text)',
    'owner_search_cards(text, int, int)', 'staff_my_day()', 'staff_get_card(uuid)',
    'owner_update_staff(uuid, text, text, jsonb, boolean, uuid, boolean)'] LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY['issue_stamp(uuid, uuid, uuid, text, boolean)', 'redeem_reward(uuid, uuid, uuid, text)'] LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION public.public_claim_stamp_token(TEXT, TEXT) TO anon, authenticated;

COMMIT;
