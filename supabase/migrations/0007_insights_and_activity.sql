-- ==============================================================================
-- 0007: Insights & activity log (phase 1)
--
-- 1. Records HOW each stamp was given (customer scanned the counter, staff scanned
--    the customer's card, staff searched by phone, first stamp on joining) and
--    WHO sent each WhatsApp reminder.
-- 2. Records how each client joined (by themselves or added by staff).
-- 3. Learns each client's visit pattern (usual time of day, days between visits)
--    so the dashboard can list regulars who missed their usual visit.
-- 4. owner_get_overview(): today's numbers vs. the same day last week, regulars
--    who are late, clients one stamp away from a gift.
-- 5. owner_get_activity(): one timeline of joins, stamps, gifts and notifications
--    with the time, the staff member and the method.
--
-- Safe to run more than once. Run after 0006.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Columns
-- ------------------------------------------------------------------------------
ALTER TABLE public.stamp_transactions ADD COLUMN IF NOT EXISTS source TEXT;
ALTER TABLE public.stamp_transactions DROP CONSTRAINT IF EXISTS stamp_transactions_source_check;
ALTER TABLE public.stamp_transactions ADD CONSTRAINT stamp_transactions_source_check
  CHECK (source IS NULL OR source IN ('counter_qr', 'staff_scan', 'phone', 'staff', 'join_self', 'join_staff'));

ALTER TABLE public.business_memberships ADD COLUMN IF NOT EXISTS joined_via TEXT;
ALTER TABLE public.business_memberships ADD COLUMN IF NOT EXISTS added_by_member_id UUID
  REFERENCES public.business_members(id) ON DELETE SET NULL;
ALTER TABLE public.business_memberships ADD COLUMN IF NOT EXISTS pattern_visits INT NOT NULL DEFAULT 0;
ALTER TABLE public.business_memberships ADD COLUMN IF NOT EXISTS usual_gap_days NUMERIC(7,2);
ALTER TABLE public.business_memberships ADD COLUMN IF NOT EXISTS usual_minute INT;
ALTER TABLE public.business_memberships ADD COLUMN IF NOT EXISTS pattern_regular BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.business_memberships ADD COLUMN IF NOT EXISTS next_expected_at TIMESTAMPTZ;

ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS sent_by_member_id UUID
  REFERENCES public.business_members(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_memberships_expected
  ON public.business_memberships (business_id, next_expected_at)
  WHERE pattern_regular;
CREATE INDEX IF NOT EXISTS idx_stamp_tx_member_created
  ON public.stamp_transactions (performed_by_member_id, created_at DESC);

-- Staff member of the signed-in user for a shop (NULL for customers / anon)
CREATE OR REPLACE FUNCTION public.walaa_current_member(p_business_id UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT id FROM public.business_members
  WHERE business_id = p_business_id AND user_id = auth.uid()
  ORDER BY (role = 'owner') DESC
  LIMIT 1;
$$;

-- ------------------------------------------------------------------------------
-- 2. Fill in the method / joiner automatically
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.walaa_stamp_source()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_joined_now BOOLEAN;
BEGIN
  IF NEW.source IS NOT NULL OR NEW.type <> 'stamp_add' THEN
    RETURN NEW;
  END IF;
  -- First stamp given in the same transaction that created the client
  SELECT created_at = now() INTO v_joined_now
  FROM public.business_memberships WHERE id = NEW.membership_id;

  IF COALESCE(v_joined_now, FALSE) THEN
    NEW.source := CASE WHEN auth.uid() IS NULL THEN 'join_self' ELSE 'join_staff' END;
  ELSIF auth.uid() IS NULL THEN
    NEW.source := 'counter_qr';
  ELSE
    NEW.source := 'staff';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_stamp_transactions_source ON public.stamp_transactions;
CREATE TRIGGER trg_stamp_transactions_source
  BEFORE INSERT ON public.stamp_transactions
  FOR EACH ROW EXECUTE FUNCTION public.walaa_stamp_source();

CREATE OR REPLACE FUNCTION public.walaa_membership_joiner()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF NEW.joined_via IS NULL THEN
    IF auth.uid() IS NULL THEN
      NEW.joined_via := 'self';
    ELSE
      NEW.added_by_member_id := public.walaa_current_member(NEW.business_id);
      NEW.joined_via := CASE WHEN NEW.added_by_member_id IS NULL THEN 'self' ELSE 'staff' END;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_memberships_joiner ON public.business_memberships;
CREATE TRIGGER trg_memberships_joiner
  BEFORE INSERT ON public.business_memberships
  FOR EACH ROW EXECUTE FUNCTION public.walaa_membership_joiner();

CREATE OR REPLACE FUNCTION public.walaa_notification_sender()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF NEW.sent_by_member_id IS NULL AND NEW.channel = 'whatsapp' AND auth.uid() IS NOT NULL THEN
    NEW.sent_by_member_id := public.walaa_current_member(NEW.business_id);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notification_logs_sender ON public.notification_logs;
CREATE TRIGGER trg_notification_logs_sender
  BEFORE INSERT ON public.notification_logs
  FOR EACH ROW EXECUTE FUNCTION public.walaa_notification_sender();

-- ------------------------------------------------------------------------------
-- 3. owner_issue_stamp: same as before, plus how the card was found
--    p_source: 'staff_scan' (scanned the customer's code) or 'phone' (search)
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.owner_issue_stamp(UUID, BOOLEAN);

CREATE OR REPLACE FUNCTION public.owner_issue_stamp(
  p_card_id UUID,
  p_override_cooldown BOOLEAN DEFAULT FALSE,
  p_source TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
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
$$;

-- ------------------------------------------------------------------------------
-- 4. Visit pattern (simple and explainable)
--    * visits = stamps more than 3 hours apart (several stamps in one visit count once)
--    * uses the last 10 visits; needs at least 3
--    * usual gap  = median days between visits
--    * usual time = median time of day (Cairo)
--    * "regular"  = gaps and times don't jump around too much
--    * next expected visit = last visit's day + usual gap, at the usual time
-- ------------------------------------------------------------------------------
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
    WHERE card_id = p_card_id AND type = 'stamp_add'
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

  -- Regular: gaps within ~40% of usual (at least half a day) and times within ~1.5 h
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

CREATE OR REPLACE FUNCTION public.walaa_after_stamp_pattern()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF NEW.type = 'stamp_add' THEN
    PERFORM public.walaa_refresh_pattern(NEW.card_id);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_stamp_transactions_pattern ON public.stamp_transactions;
CREATE TRIGGER trg_stamp_transactions_pattern
  AFTER INSERT ON public.stamp_transactions
  FOR EACH ROW EXECUTE FUNCTION public.walaa_after_stamp_pattern();

-- Backfill clients with 3+ visits
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT lc.id FROM public.loyalty_cards lc
    JOIN public.business_memberships bm ON bm.id = lc.membership_id
    WHERE bm.total_visits >= 3
  LOOP
    PERFORM public.walaa_refresh_pattern(r.id);
  END LOOP;
END $$;

-- ------------------------------------------------------------------------------
-- 5. Overview: today vs. same day last week (up to the same time), late regulars,
--    one stamp away
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_get_overview()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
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
  v_biz := public.walaa_owner_business();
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
$$;

-- ------------------------------------------------------------------------------
-- 6. Activity timeline
--    p_before: page cursor (events older than this time)
--    p_member: only this staff member's actions
--    p_day:    only this day (Cairo)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_get_activity(
  p_before TIMESTAMPTZ DEFAULT NULL,
  p_limit INT DEFAULT 40,
  p_member UUID DEFAULT NULL,
  p_day DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz UUID;
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 40), 1), 100);
  v_from TIMESTAMPTZ;
  v_to TIMESTAMPTZ;
  v_events JSONB;
  v_members JSONB;
BEGIN
  v_biz := public.walaa_owner_business();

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
$$;

-- ------------------------------------------------------------------------------
-- 7. Grants
-- ------------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.walaa_current_member(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_refresh_pattern(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_stamp_source() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_membership_joiner() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_notification_sender() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_after_stamp_pattern() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.owner_issue_stamp(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owner_get_overview() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owner_get_activity(TIMESTAMPTZ, INT, UUID, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_issue_stamp(UUID, BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_get_overview() TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_get_activity(TIMESTAMPTZ, INT, UUID, DATE) TO authenticated;

COMMIT;
