-- ==============================================================================
-- 0010: smart reminders, learned per client
--
-- 1. Each client is reminded by their own rhythm. Once a client has 3+ visits
--    (pattern learned in 0007), they're due when late for their usual gap:
--    usual gap + a quarter of it (at least 1 day). Every 7 days -> day 9.
--    The reminder goes out at the time of day they usually come (09:00-22:00).
--    Clients without a pattern fall back to the shop's "after N days" and hour.
-- 2. One reminder per absence ("مرة لحد ما ييجي"), then one "we miss you" a
--    cycle later (at least min_days_between_reminders). Nothing more until the
--    client comes back; a new visit starts over.
-- 3. The schedule wakes the app every 15 minutes (see supabase/setup).
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Columns
-- ------------------------------------------------------------------------------
ALTER TABLE public.businesses ADD COLUMN IF NOT EXISTS smart_reminders BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.businesses ADD COLUMN IF NOT EXISTS miss_you_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.businesses ADD COLUMN IF NOT EXISTS miss_you_message TEXT NOT NULL
  DEFAULT 'We really miss you at {shop}! Your card is waiting for you. Drop by any time.';
ALTER TABLE public.businesses ADD COLUMN IF NOT EXISTS miss_you_message_ar TEXT NOT NULL
  DEFAULT 'وحشتنا جدًا في {shop}! بطاقتك مستنياك، عدّي علينا في أي وقت.';

ALTER TABLE public.business_memberships ADD COLUMN IF NOT EXISTS miss_you_sent_for_visit_at TIMESTAMPTZ;

-- Absences already reminded before this change count as done: no sudden wave
-- of "we miss you" for old absences; it starts with the next one
UPDATE public.business_memberships
SET miss_you_sent_for_visit_at = inactivity_reminder_sent_for_visit_at
WHERE inactivity_reminder_sent_for_visit_at IS NOT NULL
  AND miss_you_sent_for_visit_at IS NULL;

ALTER TABLE public.notification_logs DROP CONSTRAINT IF EXISTS notification_logs_kind_check;
ALTER TABLE public.notification_logs ADD CONSTRAINT notification_logs_kind_check
  CHECK (kind IN ('inactivity_reminder', 'miss_you', 'reward_unlocked', 'birthday', 'stamp_added'));

-- ------------------------------------------------------------------------------
-- 2. The plan for one client: which message is next and when
--    stage 1 = reminder, 2 = "we miss you", 0 = both done (wait for a visit)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.walaa_cairo_at(p_day DATE, p_minute INT)
RETURNS TIMESTAMPTZ
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT (p_day::TIMESTAMP + make_interval(mins => p_minute)) AT TIME ZONE 'Africa/Cairo';
$$;

CREATE OR REPLACE FUNCTION public.walaa_reminder_plan(b public.businesses, bm public.business_memberships)
RETURNS TABLE (stage INT, due_at TIMESTAMPTZ, days INT, learned BOOLEAN, send_minute INT)
LANGUAGE sql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $$
  WITH p AS (
    SELECT COALESCE(bm.last_visit_at, bm.created_at) AS visit_at,
           (b.smart_reminders AND bm.pattern_visits >= 3 AND bm.usual_gap_days IS NOT NULL) AS learned,
           GREATEST(540, LEAST(1320,
             CASE WHEN b.smart_reminders AND bm.pattern_visits >= 3 AND bm.usual_minute IS NOT NULL
                  THEN bm.usual_minute ELSE b.reminder_hour * 60 END))::INT AS minute
  ), d AS (
    SELECT p.*,
           CASE WHEN p.learned
                THEN GREATEST(2, LEAST(180, ceil(bm.usual_gap_days + GREATEST(1, bm.usual_gap_days * 0.25))))::INT
                ELSE b.inactivity_days END AS days
    FROM p
  ), s AS (
    SELECT d.*,
           CASE
             WHEN bm.inactivity_reminder_sent_for_visit_at IS NULL
                  OR bm.inactivity_reminder_sent_for_visit_at < d.visit_at THEN 1
             WHEN b.miss_you_enabled
                  AND (bm.miss_you_sent_for_visit_at IS NULL OR bm.miss_you_sent_for_visit_at < d.visit_at) THEN 2
             ELSE 0
           END AS stage
    FROM d
  )
  SELECT s.stage,
         CASE s.stage
           WHEN 1 THEN public.walaa_cairo_at((s.visit_at AT TIME ZONE 'Africa/Cairo')::DATE + s.days, s.minute)
           WHEN 2 THEN public.walaa_cairo_at(
                         (COALESCE(bm.last_reminder_sent_at, s.visit_at) AT TIME ZONE 'Africa/Cairo')::DATE
                           + GREATEST(b.min_days_between_reminders, s.days),
                         s.minute)
         END,
         s.days, s.learned, s.minute
  FROM s;
$$;

-- ------------------------------------------------------------------------------
-- 3. Automatic push: every 15 minutes, send what is due (between 09:00 and 23:00)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.push_enqueue_due_reminders(p_ignore_hour boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_now_min INT := (EXTRACT(HOUR FROM (NOW() AT TIME ZONE 'Africa/Cairo')) * 60
                    + EXTRACT(MINUTE FROM (NOW() AT TIME ZONE 'Africa/Cairo')))::INT;
  v_count INT;
BEGIN
  -- Quiet hours: nothing before 09:00 or after 23:00 Cairo time
  IF NOT p_ignore_hour AND (v_now_min < 540 OR v_now_min >= 1380) THEN
    RETURN 0;
  END IF;

  WITH due AS (
    SELECT bm.id AS membership_id, bm.customer_id, b.id AS business_id, b.slug,
           b.name, COALESCE(b.name_ar, b.name) AS name_ar,
           CASE WHEN rp.stage = 2 THEN b.miss_you_message ELSE b.reminder_message END AS msg,
           CASE WHEN rp.stage = 2 THEN b.miss_you_message_ar ELSE b.reminder_message_ar END AS msg_ar,
           rp.stage,
           COALESCE(bm.last_visit_at, bm.created_at) AS visit_at,
           lc.qr_token
    FROM public.businesses b
    JOIN public.business_memberships bm ON bm.business_id = b.id
    JOIN public.loyalty_cards lc ON lc.membership_id = bm.id
    JOIN public.owner_profiles op ON op.business_id = b.id AND op.role = 'owner'
    CROSS JOIN LATERAL public.walaa_reminder_plan(b, bm) rp
    WHERE b.reminders_enabled
      AND public.walaa_has_feature(b.id, 'reminders')
      AND op.access_expires_at > NOW()
      AND bm.notifications_enabled
      AND rp.stage > 0
      AND rp.due_at <= NOW()
      AND (bm.last_reminder_sent_at IS NULL
           OR bm.last_reminder_sent_at < NOW() - make_interval(days => b.min_days_between_reminders))
      AND EXISTS (SELECT 1 FROM public.push_subscriptions ps WHERE ps.customer_id = bm.customer_id AND ps.is_active)
    FOR UPDATE OF bm SKIP LOCKED
  ),
  marked AS (
    UPDATE public.business_memberships bm
    SET last_reminder_sent_at = NOW(),
        inactivity_reminder_sent_for_visit_at = CASE WHEN due.stage = 1 THEN due.visit_at
                                                     ELSE bm.inactivity_reminder_sent_for_visit_at END,
        miss_you_sent_for_visit_at = CASE WHEN due.stage = 2 THEN due.visit_at
                                          ELSE bm.miss_you_sent_for_visit_at END,
        updated_at = bm.updated_at
    FROM due
    WHERE bm.id = due.membership_id
    RETURNING due.*
  ),
  ins AS (
    INSERT INTO public.notification_logs (business_id, membership_id, customer_id, channel, kind, status, title, body, title_en, body_en, url)
    SELECT business_id, membership_id, customer_id, 'web_push',
           CASE WHEN stage = 2 THEN 'miss_you' ELSE 'inactivity_reminder' END, 'queued',
           name_ar, replace(msg_ar, '{shop}', name_ar),
           name, replace(msg, '{shop}', name),
           '/card/' || slug || '?t=' || qr_token
    FROM marked
    RETURNING 1
  )
  SELECT COUNT(*) INTO v_count FROM ins;
  RETURN v_count;
END;
$function$;

-- ------------------------------------------------------------------------------
-- 4. WhatsApp by hand: mark whichever message was due
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_mark_whatsapp_reminded(p_card_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz_id UUID := public.walaa_require('send_reminders');
  v_card RECORD;
  v_mem public.business_memberships;
  v_biz public.businesses;
  v_stage INT;
  v_visit TIMESTAMPTZ;
BEGIN
  IF NOT public.walaa_has_feature(v_biz_id, 'reminders') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'FEATURE_OFF');
  END IF;
  SELECT * INTO v_card FROM public.loyalty_cards WHERE id = p_card_id AND business_id = v_biz_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CARD_NOT_FOUND');
  END IF;
  SELECT * INTO v_mem FROM public.business_memberships WHERE id = v_card.membership_id FOR UPDATE;
  SELECT * INTO v_biz FROM public.businesses WHERE id = v_biz_id;
  SELECT rp.stage INTO v_stage FROM public.walaa_reminder_plan(v_biz, v_mem) rp;
  v_visit := COALESCE(v_mem.last_visit_at, v_mem.created_at);

  IF v_stage = 2 THEN
    UPDATE public.business_memberships
    SET last_reminder_sent_at = NOW(), miss_you_sent_for_visit_at = v_visit
    WHERE id = v_mem.id;
  ELSE
    UPDATE public.business_memberships
    SET last_reminder_sent_at = NOW(), inactivity_reminder_sent_for_visit_at = v_visit
    WHERE id = v_mem.id;
  END IF;

  INSERT INTO public.notification_logs (business_id, membership_id, customer_id, channel, kind, status, title, body, sent_at)
  VALUES (v_biz_id, v_mem.id, v_mem.customer_id, 'whatsapp',
          CASE WHEN v_stage = 2 THEN 'miss_you' ELSE 'inactivity_reminder' END, 'sent',
          COALESCE(v_biz.name_ar, v_biz.name),
          replace(CASE WHEN v_stage = 2 THEN v_biz.miss_you_message_ar ELSE v_biz.reminder_message_ar END,
                  '{shop}', COALESCE(v_biz.name_ar, v_biz.name)), NOW());

  RETURN jsonb_build_object('ok', true, 'stage', CASE WHEN v_stage = 2 THEN 2 ELSE 1 END);
END;
$function$;

-- ------------------------------------------------------------------------------
-- 5. Owner settings for smart reminders
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_set_reminder_options(
  p_smart BOOLEAN DEFAULT NULL,
  p_miss_you BOOLEAN DEFAULT NULL,
  p_miss_you_message TEXT DEFAULT NULL,
  p_miss_you_message_ar TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz_id UUID := public.walaa_require('edit_settings');
BEGIN
  IF (p_miss_you_message IS NOT NULL AND (length(btrim(p_miss_you_message)) = 0 OR length(p_miss_you_message) > 500))
     OR (p_miss_you_message_ar IS NOT NULL AND (length(btrim(p_miss_you_message_ar)) = 0 OR length(p_miss_you_message_ar) > 500)) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_MESSAGE');
  END IF;
  UPDATE public.businesses
  SET smart_reminders = COALESCE(p_smart, smart_reminders),
      miss_you_enabled = COALESCE(p_miss_you, miss_you_enabled),
      miss_you_message = COALESCE(btrim(p_miss_you_message), miss_you_message),
      miss_you_message_ar = COALESCE(btrim(p_miss_you_message_ar), miss_you_message_ar),
      updated_at = NOW()
  WHERE id = v_biz_id;
  RETURN jsonb_build_object('ok', true);
END;
$$;

-- ------------------------------------------------------------------------------
-- 6. Workspace: the due list follows each client's plan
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
  v_biz public.businesses;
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
      -- Due now, by each client's own rhythm (see walaa_reminder_plan)
      SELECT COALESCE(jsonb_agg(public.walaa_card_json(lc, bm, c)
                                || jsonb_build_object('reminderStage', pick.stage,
                                                      'reminderDays', pick.days,
                                                      'reminderLearned', pick.learned,
                                                      'reminderDueAt', pick.due_at)
                                ORDER BY pick.due_at), '[]'::jsonb)
      INTO v_due
      FROM (
        SELECT lc0.id, rp.stage, rp.days, rp.learned, rp.due_at
        FROM public.loyalty_cards lc0
        JOIN public.business_memberships bm0 ON bm0.id = lc0.membership_id
        CROSS JOIN LATERAL public.walaa_reminder_plan(v_biz, bm0) rp
        WHERE lc0.business_id = v_biz_id
          AND bm0.notifications_enabled
          AND rp.stage > 0
          AND rp.due_at <= NOW()
          AND (bm0.last_reminder_sent_at IS NULL
               OR bm0.last_reminder_sent_at < NOW() - make_interval(days => v_biz.min_days_between_reminders))
        ORDER BY rp.due_at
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
    'logs', v_logs,
    'plan', (SELECT jsonb_build_object('id', pl.id, 'name', pl.name, 'nameAr', pl.name_ar,
                                       'features', public.walaa_plan_features(v_biz_id))
             FROM public.owner_profiles op JOIN public.plans pl ON pl.id = op.plan_id
             WHERE op.business_id = v_biz_id ORDER BY (op.role = 'admin') DESC, op.created_at LIMIT 1),
    'features', public.walaa_features(v_biz_id),
    'switches', public.walaa_owner_switches(v_biz_id),
    'catalog', public.walaa_catalog_json(v_biz_id, FALSE)
  );
END;
$$;



-- ------------------------------------------------------------------------------
-- 7. Grants
-- ------------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.walaa_cairo_at(DATE, INT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_reminder_plan(public.businesses, public.business_memberships) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.owner_set_reminder_options(BOOLEAN, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_set_reminder_options(BOOLEAN, BOOLEAN, TEXT, TEXT) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.push_enqueue_due_reminders(BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.push_enqueue_due_reminders(BOOLEAN) TO service_role;
REVOKE EXECUTE ON FUNCTION public.owner_mark_whatsapp_reminded(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_mark_whatsapp_reminded(UUID) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.owner_get_workspace() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_get_workspace() TO authenticated;
