-- ==============================================================================
-- 0018: data that loads once, a daily copy, sign-up checks, faults by email, and a clean-up
-- of rights and indexes. Apply after 0017b. Safe to run again.
-- ==============================================================================
BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Shared columns and tables
-- ------------------------------------------------------------------------------
-- updated_at orders the customer list, so some changes leave it alone on purpose. changed_at
-- moves on every change: it is how a phone asks for only what is new.
ALTER TABLE public.business_memberships ADD COLUMN IF NOT EXISTS changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE public.loyalty_cards ADD COLUMN IF NOT EXISTS changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE OR REPLACE FUNCTION public.walaa_mark_changed()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $$ BEGIN NEW.changed_at := NOW(); RETURN NEW; END; $$;

DROP TRIGGER IF EXISTS trg_memberships_changed ON public.business_memberships;
CREATE TRIGGER trg_memberships_changed BEFORE UPDATE ON public.business_memberships
  FOR EACH ROW EXECUTE FUNCTION public.walaa_mark_changed();
DROP TRIGGER IF EXISTS trg_cards_changed ON public.loyalty_cards;
CREATE TRIGGER trg_cards_changed BEFORE UPDATE ON public.loyalty_cards
  FOR EACH ROW EXECUTE FUNCTION public.walaa_mark_changed();

-- Owners who signed up by themselves show that the email is theirs. No row: nothing was asked.
CREATE TABLE IF NOT EXISTS public.owner_email_checks (
  owner_id UUID PRIMARY KEY REFERENCES public.owner_profiles(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sends INT NOT NULL DEFAULT 1,
  confirmed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS owner_email_checks_token_idx ON public.owner_email_checks (token_hash);

-- Who tried to register a shop in the last day. `who` is a keyed hash of the address, never the address.
CREATE TABLE IF NOT EXISTS public.signup_tries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  who TEXT NOT NULL,
  at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS signup_tries_at_idx ON public.signup_tries (at);

ALTER TABLE public.system_beats ADD COLUMN IF NOT EXISTS detail JSONB;
ALTER TABLE public.app_errors ADD COLUMN IF NOT EXISTS mailed_at TIMESTAMPTZ;

ALTER TABLE public.owner_email_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.signup_tries ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- 2. The shop's data: everything once, then only what changed
-- ------------------------------------------------------------------------------
-- p_since is the 'at' of the last answer. Shops with more customers than the full limit get
-- one short page every time, so for them it changes nothing.
DROP FUNCTION IF EXISTS public.owner_get_workspace();
CREATE OR REPLACE FUNCTION public.owner_get_workspace(p_since timestamptz DEFAULT NULL)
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
  v_since TIMESTAMPTZ;   -- set when only the changes are sent
  v_gone JSONB := '[]'::jsonb;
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
      'clients', COUNT(*) FILTER (WHERE bm.hidden_at IS NULL),
      'visits', COALESCE(SUM(bm.total_visits), 0),
      'returning', COUNT(*) FILTER (WHERE bm.total_visits >= 2),
      'giftsReady', COALESCE(SUM(lc.rewards_available) FILTER (WHERE bm.hidden_at IS NULL), 0),
      'giftsRedeemed', COALESCE(SUM(lc.total_rewards_redeemed), 0)
    ), COUNT(*) FILTER (WHERE bm.hidden_at IS NULL)
    INTO v_totals, v_total
    FROM public.loyalty_cards lc
    JOIN public.business_memberships bm ON bm.id = lc.membership_id
    WHERE lc.business_id = v_biz_id;

    v_paged := v_total > c_full_limit;
    IF NOT v_paged AND v_see_cards AND p_since > NOW() - INTERVAL '12 hours' THEN
      v_since := p_since - INTERVAL '30 seconds';   -- a change that was still being saved at that moment
      SELECT COALESCE(jsonb_agg(lc.id), '[]'::jsonb) INTO v_gone
      FROM public.business_memberships bm JOIN public.loyalty_cards lc ON lc.membership_id = bm.id
      WHERE bm.business_id = v_biz_id AND bm.hidden_at IS NOT NULL AND bm.changed_at > v_since;
    END IF;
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
        JOIN public.customers c0 ON c0.id = bm0.customer_id
        WHERE lc0.business_id = v_biz_id AND bm0.hidden_at IS NULL
          AND (v_since IS NULL OR GREATEST(bm0.changed_at, lc0.changed_at, c0.updated_at) > v_since)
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
          AND bm0.hidden_at IS NULL AND NOT bm0.pending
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
        SELECT nl.id, COALESCE(bm.display_name, c.phone_e164) AS customer_name,
               nl.kind, nl.channel, nl.status, nl.body, nl.created_at
        FROM public.notification_logs nl
        JOIN public.customers c ON c.id = nl.customer_id
        LEFT JOIN public.business_memberships bm ON bm.id = nl.membership_id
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
    'at', NOW(),
    'changesOnly', v_since IS NOT NULL,
    'gone', v_gone,
    'emailWaiting', v_is_owner AND EXISTS (SELECT 1 FROM public.owner_email_checks ec WHERE ec.owner_id = v_uid AND ec.confirmed_at IS NULL),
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
$function$;

CREATE OR REPLACE FUNCTION public.walaa_admin_shop_row(op public.owner_profiles)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT jsonb_build_object(
    'ownerId', op.id,
    'businessId', op.business_id,
    'slug', b.slug,
    'ownerName', COALESCE(op.full_name, op.shop_name, op.email),
    'shopName', COALESCE(b.name_ar, b.name, op.shop_name),
    'category', COALESCE(b.category, op.category, 'barbershop'),
    'email', op.email,
    'emailWaiting', EXISTS (SELECT 1 FROM public.owner_email_checks ec WHERE ec.owner_id = op.id AND ec.confirmed_at IS NULL),
    'phoneWa', op.phone_wa,
    'role', op.role,
    'accessExpiresAt', op.access_expires_at,
    'createdAt', op.created_at,
    'planId', op.plan_id,
    'features', public.walaa_plan_features(op.business_id),
    'clientCount', (SELECT COUNT(*) FROM public.loyalty_cards lc WHERE lc.business_id = op.business_id),
    'status', CASE
      WHEN op.access_expires_at > NOW() + INTERVAL '7 days' THEN 'active'
      WHEN op.access_expires_at > NOW() THEN 'ending'
      WHEN op.suspended_at IS NOT NULL THEN 'suspended'
      WHEN op.access_expires_at IS NOT NULL THEN 'expired'
      WHEN g.any_grant THEN 'suspended'   -- stopped by the old button, which threw the days away
      ELSE 'new' END,
    'daysLeft', GREATEST(0, CEIL(EXTRACT(EPOCH FROM op.access_expires_at - NOW()) / 86400))::INT,
    'suspendedAt', op.suspended_at,
    'suspendedDays', CEIL(COALESCE(op.suspended_seconds, 0) / 86400.0)::INT,
    'suspendedSeconds', COALESCE(op.suspended_seconds, 0),
    'lastStampAt', s.last_at,
    'stampsWeek', COALESCE(s.week, 0),
    'idle', op.access_expires_at > NOW()
            AND COALESCE(s.last_at, g.first_at, op.created_at) < NOW() - INTERVAL '7 days',
    'lastPaidAt', g.last_paid,
    'owed', COALESCE(g.owed, 0),
    'unverified', COALESCE(g.unverified, 0),
    'contactId', c.id,
    'stage', c.stage,
    'followUpOn', c.follow_up_on,
    'snoozedUntil', c.snoozed_until,
    'lastContactAt', (SELECT MAX(n.created_at) FROM public.crm_notes n WHERE n.contact_id = c.id AND n.kind <> 'note')
  )
  FROM (SELECT 1) one
  LEFT JOIN public.businesses b ON b.id = op.business_id
  LEFT JOIN public.crm_contacts c ON c.owner_id = op.id
  LEFT JOIN LATERAL (
    SELECT MAX(t.created_at) AS last_at,
           COUNT(*) FILTER (WHERE t.created_at > NOW() - INTERVAL '7 days') AS week
    FROM public.stamp_transactions t
    WHERE t.business_id = op.business_id AND t.delta > 0 AND t.reversed_at IS NULL
  ) s ON TRUE
  LEFT JOIN LATERAL (
    SELECT COUNT(*) > 0 AS any_grant, MIN(ag.granted_at) AS first_at,
           MAX(ag.paid_at) FILTER (WHERE ag.verified AND ag.status = 'paid') AS last_paid,
           SUM(ag.amount_egp) FILTER (WHERE ag.verified AND ag.status = 'owed') AS owed,
           COUNT(*) FILTER (WHERE NOT ag.verified) AS unverified
    FROM public.access_grants ag WHERE ag.owner_id = op.id AND ag.undone_at IS NULL
  ) g ON TRUE;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_system()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_today TIMESTAMPTZ := public.walaa_cairo_day()::timestamp AT TIME ZONE 'Africa/Cairo';
BEGIN
  PERFORM public.walaa_admin_only();
  RETURN jsonb_build_object(
    'errorsToday', (SELECT COUNT(*) FROM public.app_errors e WHERE e.last_seen_at >= v_today AND e.resolved_at IS NULL),
    'errors', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                 'id', e.id, 'source', e.source, 'area', e.area, 'message', LEFT(e.message, 300), 'detail', LEFT(e.detail, 1500),
                 'path', e.path, 'times', e.times, 'lastSeenAt', e.last_seen_at,
                 'shopName', (SELECT COALESCE(b.name_ar, b.name) FROM public.businesses b WHERE b.id = e.business_id))
                 ORDER BY e.last_seen_at DESC), '[]'::jsonb)
               FROM (SELECT * FROM public.app_errors WHERE resolved_at IS NULL ORDER BY last_seen_at DESC LIMIT 50) e),
    'push', (SELECT jsonb_build_object(
               'sentToday', COUNT(*) FILTER (WHERE nl.status = 'sent' AND nl.created_at >= v_today),
               'failedToday', COUNT(*) FILTER (WHERE nl.status = 'failed' AND nl.created_at >= v_today),
               'sentWeek', COUNT(*) FILTER (WHERE nl.status = 'sent'),
               'failedWeek', COUNT(*) FILTER (WHERE nl.status = 'failed'),
               'stuck', COUNT(*) FILTER (WHERE nl.status IN ('queued', 'sending') AND nl.created_at < NOW() - INTERVAL '1 hour'))
             FROM public.notification_logs nl WHERE nl.channel = 'web_push' AND nl.created_at > NOW() - INTERVAL '7 days'),
    'lastRunAt', (SELECT at FROM public.system_beats WHERE name = 'push'),
    'backup', jsonb_build_object(
      'at', (SELECT at FROM public.system_beats WHERE name = 'backup'),
      'bytes', (SELECT (detail->>'bytes')::BIGINT FROM public.system_beats WHERE name = 'backup'),
      'failed', (SELECT t.detail->>'error' FROM public.system_beats t WHERE t.name = 'backup_try' AND t.at > COALESCE((SELECT at FROM public.system_beats WHERE name = 'backup'), '-infinity'))),
    'dbBytes', pg_database_size(current_database()),
    'dbLimitBytes', 500::BIGINT * 1024 * 1024,
    'log', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', l.id, 'at', l.at, 'action', l.action, 'ownerId', l.owner_id,
                                                         'subject', l.subject, 'detail', l.detail) ORDER BY l.at DESC), '[]'::jsonb)
            FROM (SELECT * FROM public.admin_log ORDER BY at DESC LIMIT 200) l)
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 3. The daily copy (src/lib/backup.ts reads it, encrypts it and puts it away)
-- ------------------------------------------------------------------------------
-- Every table worth keeping, the ones that point at others first. Read in that order, a row
-- that is read never points at one added after its table was read.
CREATE OR REPLACE FUNCTION public.walaa_backup_tables()
RETURNS TABLE (tbl REGCLASS, cols TEXT[], keys TEXT[], page INT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  WITH RECURSIVE t AS (
    SELECT c.oid, c.relname FROM pg_class c
    WHERE c.relkind = 'r'
      AND ((c.relnamespace = 'public'::regnamespace AND c.relname NOT IN ('stamp_qr_tokens', 'signup_tries'))
        OR (c.relnamespace = 'auth'::regnamespace AND c.relname IN ('users', 'identities')))
      AND EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.oid AND i.indisprimary)
  ), depth AS (
    SELECT oid, 0 AS d FROM t
    UNION
    SELECT f.confrelid, depth.d + 1 FROM depth JOIN pg_constraint f ON f.conrelid = depth.oid AND f.contype = 'f' AND f.confrelid <> f.conrelid
    WHERE depth.d < 20
  )
  SELECT t.oid::regclass,
         (SELECT array_agg(a.attname::text ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''),
         (SELECT array_agg(a.attname::text ORDER BY array_position(i.indkey::int2[], a.attnum)) FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
          WHERE i.indrelid = t.oid AND i.indisprimary),
         -- Receipts hold pictures
         CASE WHEN t.relname = 'payment_receipts' THEN 5 ELSE 1000 END
  FROM t JOIN depth USING (oid) GROUP BY t.oid, t.relname ORDER BY MAX(depth.d), t.relname;
$$;

-- Answers the list of tables when it is time for a copy, or NULL. One copy a Cairo day, in the
-- quiet hours from 4 in the morning; a failed one is tried again an hour later.
CREATE OR REPLACE FUNCTION public.service_backup_start()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE v_last TIMESTAMPTZ;
BEGIN
  SELECT at INTO v_last FROM public.system_beats WHERE name = 'backup';
  IF v_last IS NOT NULL AND (public.walaa_cairo_day(v_last) >= public.walaa_cairo_day()
     OR (EXTRACT(HOUR FROM NOW() AT TIME ZONE 'Africa/Cairo') < 4 AND v_last > NOW() - INTERVAL '30 hours')) THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.system_beats (name, at) VALUES ('backup_try', NOW())
  ON CONFLICT (name) DO UPDATE SET at = NOW(), detail = NULL WHERE system_beats.at < NOW() - INTERVAL '1 hour';
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN (SELECT jsonb_agg(jsonb_build_object('table', (SELECT format('%s.%s', c.relnamespace::regnamespace, c.relname) FROM pg_class c WHERE c.oid = b.tbl),
                                              'cols', b.cols, 'keys', b.keys)) FROM public.walaa_backup_tables() b);
END;
$$;

-- One page of a table. Rows come as text, so no number is changed on the way.
CREATE OR REPLACE FUNCTION public.service_backup_page(p_table TEXT, p_after JSONB DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  b RECORD;
  v_keys TEXT; v_from TEXT := ''; v_out JSONB;
BEGIN
  SELECT * INTO b FROM public.walaa_backup_tables() x WHERE x.tbl = to_regclass(p_table);
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_IN_BACKUP'; END IF;
  SELECT string_agg(format('%I', k), ', ') INTO v_keys FROM unnest(b.keys) k;
  IF p_after IS NOT NULL THEN
    SELECT format('WHERE (%s) > (%s)', v_keys, string_agg(format('($1->>%s)::%s', n - 1,
             (SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a WHERE a.attrelid = b.tbl AND a.attname = k)), ', ' ORDER BY n))
    INTO v_from FROM unnest(b.keys) WITH ORDINALITY u(k, n);
  END IF;
  EXECUTE format(
    'WITH p AS (SELECT %1$s FROM %2$s %3$s ORDER BY %4$s LIMIT %5$s)
     SELECT jsonb_build_object(''rows'', COALESCE((SELECT jsonb_agg(to_jsonb(p))::text FROM p), ''[]''), ''n'', (SELECT COUNT(*) FROM p),
                               ''after'', (SELECT jsonb_build_array(%4$s) FROM p ORDER BY %6$s LIMIT 1), ''more'', (SELECT COUNT(*) FROM p) = %5$s)',
    (SELECT string_agg(format('%I', c), ', ') FROM unnest(b.cols) c), b.tbl, v_from, v_keys, b.page,
    (SELECT string_agg(format('%I DESC', k), ', ') FROM unnest(b.keys) k)) INTO v_out USING p_after;
  RETURN v_out;
END;
$$;

CREATE OR REPLACE FUNCTION public.service_backup_done(p_bytes BIGINT, p_rows BIGINT, p_error TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF p_error IS NOT NULL THEN
    UPDATE public.system_beats SET detail = jsonb_build_object('error', LEFT(p_error, 300)) WHERE name = 'backup_try';
    RETURN;
  END IF;
  INSERT INTO public.system_beats (name, at, detail) VALUES ('backup', NOW(), jsonb_build_object('bytes', p_bytes, 'rows', p_rows))
  ON CONFLICT (name) DO UPDATE SET at = NOW(), detail = EXCLUDED.detail;
END;
$$;

-- ------------------------------------------------------------------------------
-- 4. Registering a shop (src/app/api/signup, src/app/api/confirm-email)
-- ------------------------------------------------------------------------------
-- Many phones in Egypt share one address, so the limit for one is not tight.
CREATE OR REPLACE FUNCTION public.service_signup_allowed(p_who TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('service_signup_allowed'));
  DELETE FROM public.signup_tries WHERE at < NOW() - INTERVAL '1 day';
  IF (SELECT COUNT(*) FROM public.signup_tries WHERE who = p_who AND at > NOW() - INTERVAL '1 hour') >= 10
     OR (SELECT COUNT(*) FROM public.signup_tries WHERE at > NOW() - INTERVAL '1 hour') >= 60 THEN
    RETURN FALSE;
  END IF;
  INSERT INTO public.signup_tries (who) VALUES (LEFT(p_who, 80));
  RETURN TRUE;
END;
$$;

-- A new link for the owner's email, once a minute and 6 times a day at most. The older link stops working.
CREATE OR REPLACE FUNCTION public.service_email_check(p_owner_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  v_token TEXT := encode(gen_random_bytes(32), 'hex');
  v_hash TEXT := encode(sha256(convert_to(v_token, 'UTF8')), 'hex');
  op public.owner_profiles;
  c public.owner_email_checks;
BEGIN
  SELECT * INTO op FROM public.owner_profiles WHERE id = p_owner_id AND role = 'owner';
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'OWNER_NOT_FOUND'); END IF;
  SELECT * INTO c FROM public.owner_email_checks WHERE owner_id = op.id FOR UPDATE;
  IF c.confirmed_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'CONFIRMED'); END IF;
  IF c.sent_at > NOW() - INTERVAL '1 minute' OR (c.sent_at > NOW() - INTERVAL '1 day' AND c.sends >= 6) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TOO_MANY');
  END IF;
  INSERT INTO public.owner_email_checks (owner_id, token_hash) VALUES (op.id, v_hash)
  ON CONFLICT (owner_id) DO UPDATE SET token_hash = v_hash, sent_at = NOW(),
    sends = CASE WHEN owner_email_checks.sent_at > NOW() - INTERVAL '1 day' THEN owner_email_checks.sends + 1 ELSE 1 END;
  RETURN jsonb_build_object('ok', true, 'token', v_token, 'email', op.email, 'shopName', op.shop_name);
END;
$$;

-- Opening the link twice is fine
CREATE OR REPLACE FUNCTION public.service_confirm_email(p_token TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  UPDATE public.owner_email_checks SET confirmed_at = COALESCE(confirmed_at, NOW())
  WHERE token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') AND (confirmed_at IS NOT NULL OR sent_at > NOW() - INTERVAL '7 days');
  RETURN FOUND;
END;
$$;

-- ------------------------------------------------------------------------------
-- 5. Faults by email: new ones only, one message an hour at most
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.service_errors_to_mail()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE v_out JSONB;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.app_errors WHERE mailed_at IS NULL AND resolved_at IS NULL AND last_seen_at > NOW() - INTERVAL '2 days') THEN RETURN '[]'::jsonb; END IF;
  INSERT INTO public.system_beats (name, at) VALUES ('error_mail', NOW())
  ON CONFLICT (name) DO UPDATE SET at = NOW() WHERE system_beats.at < NOW() - INTERVAL '1 hour';
  IF NOT FOUND THEN RETURN '[]'::jsonb; END IF;
  WITH mine AS (
    UPDATE public.app_errors SET mailed_at = NOW()
    WHERE mailed_at IS NULL AND resolved_at IS NULL AND last_seen_at > NOW() - INTERVAL '2 days' RETURNING *
  )
  SELECT jsonb_agg(jsonb_build_object('id', m.id, 'area', m.area, 'message', LEFT(m.message, 300), 'path', m.path, 'times', m.times, 'at', m.last_seen_at,
           'shopName', (SELECT COALESCE(b.name_ar, b.name) FROM public.businesses b WHERE b.id = m.business_id)) ORDER BY m.last_seen_at DESC)
  INTO v_out FROM mine m;
  RETURN COALESCE(v_out, '[]'::jsonb);
END;
$$;

-- The message didn't leave: these are news again
CREATE OR REPLACE FUNCTION public.service_errors_not_mailed(p_ids UUID[])
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$ UPDATE public.app_errors SET mailed_at = NULL WHERE id = ANY (p_ids); $$;

-- A fault that was solved and came back is news too
CREATE OR REPLACE FUNCTION public.walaa_error_back()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $$ BEGIN NEW.mailed_at := NULL; RETURN NEW; END; $$;
DROP TRIGGER IF EXISTS trg_error_back ON public.app_errors;
CREATE TRIGGER trg_error_back BEFORE UPDATE OF resolved_at ON public.app_errors
  FOR EACH ROW WHEN (OLD.resolved_at IS NOT NULL AND NEW.resolved_at IS NULL AND NEW.times > OLD.times)
  EXECUTE FUNCTION public.walaa_error_back();

-- ------------------------------------------------------------------------------
-- 6. Rights: the app reaches tables only through functions, so nobody needs the tables
-- ------------------------------------------------------------------------------
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;
-- The same for whatever is added later: a new table or function is closed until a file opens it
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

DO $$
DECLARE f REGPROCEDURE;
BEGIN
  -- Used inside other functions only, or by nothing any more
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
           AND (p.proname LIKE 'walaa\_%' OR p.proname IN ('is_admin', 'has_active_owner_access', 'is_business_owner', 'redeem_access_code')) LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'service\_%' LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $$;
REVOKE EXECUTE ON FUNCTION public.owner_get_workspace(TIMESTAMPTZ), public.admin_get_system() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_get_workspace(TIMESTAMPTZ), public.admin_get_system() TO authenticated;

-- ------------------------------------------------------------------------------
-- 7. Missing indexes: every column that points at another table has one
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS business_members_business_id_fk_idx ON public.business_members (business_id);
CREATE INDEX IF NOT EXISTS business_members_user_id_fk_idx ON public.business_members (user_id);
CREATE INDEX IF NOT EXISTS business_members_branch_id_fk_idx ON public.business_members (branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS business_memberships_customer_id_fk_idx ON public.business_memberships (customer_id);
CREATE INDEX IF NOT EXISTS business_memberships_added_by_member_id_fk_idx ON public.business_memberships (added_by_member_id) WHERE added_by_member_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS card_rewards_card_id_fk_idx ON public.card_rewards (card_id);
CREATE INDEX IF NOT EXISTS loyalty_cards_program_id_fk_idx ON public.loyalty_cards (program_id);
CREATE INDEX IF NOT EXISTS loyalty_programs_business_id_fk_idx ON public.loyalty_programs (business_id);
CREATE INDEX IF NOT EXISTS notification_logs_customer_id_fk_idx ON public.notification_logs (customer_id);
CREATE INDEX IF NOT EXISTS notification_logs_membership_id_fk_idx ON public.notification_logs (membership_id);
CREATE INDEX IF NOT EXISTS notification_logs_sent_by_member_id_fk_idx ON public.notification_logs (sent_by_member_id) WHERE sent_by_member_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS notification_logs_subscription_id_fk_idx ON public.notification_logs (subscription_id) WHERE subscription_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS push_subscriptions_customer_id_fk_idx ON public.push_subscriptions (customer_id);
CREATE INDEX IF NOT EXISTS push_subscriptions_membership_id_fk_idx ON public.push_subscriptions (membership_id);
CREATE INDEX IF NOT EXISTS stamp_qr_tokens_created_by_fk_idx ON public.stamp_qr_tokens (created_by);
CREATE INDEX IF NOT EXISTS stamp_qr_tokens_used_by_card_id_fk_idx ON public.stamp_qr_tokens (used_by_card_id) WHERE used_by_card_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS stamp_transactions_branch_id_fk_idx ON public.stamp_transactions (branch_id) WHERE branch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS stamp_transactions_reversed_by_member_id_fk_idx ON public.stamp_transactions (reversed_by_member_id) WHERE reversed_by_member_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS owner_profiles_plan_id_fk_idx ON public.owner_profiles (plan_id);
CREATE INDEX IF NOT EXISTS access_grants_granted_by_fk_idx ON public.access_grants (granted_by);
CREATE INDEX IF NOT EXISTS access_codes_created_by_fk_idx ON public.access_codes (created_by);
CREATE INDEX IF NOT EXISTS access_codes_used_by_fk_idx ON public.access_codes (used_by);
CREATE INDEX IF NOT EXISTS admin_devices_admin_id_fk_idx ON public.admin_devices (admin_id);
CREATE INDEX IF NOT EXISTS announcement_closes_owner_id_fk_idx ON public.announcement_closes (owner_id);
CREATE INDEX IF NOT EXISTS customer_recovery_tokens_business_id_fk_idx ON public.customer_recovery_tokens (business_id);
CREATE INDEX IF NOT EXISTS customer_recovery_tokens_customer_id_fk_idx ON public.customer_recovery_tokens (customer_id);
CREATE INDEX IF NOT EXISTS customer_recovery_tokens_issued_by_member_id_fk_idx ON public.customer_recovery_tokens (issued_by_member_id);

COMMIT;
