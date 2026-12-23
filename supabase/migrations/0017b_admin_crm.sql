-- The admin's follow-up, system page, phone alerts, "see their dashboard" and messages to
-- every shop. Needs 0017. Safe to run more than once.
BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Tables
-- ------------------------------------------------------------------------------
-- The admin's own phones. Kept apart from the customers' ones.
CREATE TABLE IF NOT EXISTS public.admin_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID NOT NULL REFERENCES public.owner_profiles(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE CHECK (length(endpoint) <= 1000 AND endpoint LIKE 'https://%'),
  p256dh TEXT NOT NULL CHECK (length(p256dh) <= 200),
  auth TEXT NOT NULL CHECK (length(auth) <= 100),
  lang TEXT NOT NULL DEFAULT 'ar' CHECK (lang IN ('ar', 'en')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One row per thing to tell the admin. The key keeps the same news from going out twice.
CREATE TABLE IF NOT EXISTS public.admin_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  title_en TEXT NOT NULL,
  body_en TEXT NOT NULL,
  url TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  claimed_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  attempts INT NOT NULL DEFAULT 0,
  error TEXT
);
CREATE INDEX IF NOT EXISTS admin_alerts_waiting_idx ON public.admin_alerts (created_at) WHERE sent_at IS NULL;

-- When a job last ran, so a stopped one can be seen
CREATE TABLE IF NOT EXISTS public.system_beats (
  name TEXT PRIMARY KEY,
  at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 400),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS public.announcement_closes (
  announcement_id UUID NOT NULL REFERENCES public.announcements(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES public.owner_profiles(id) ON DELETE CASCADE,
  closed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (announcement_id, owner_id)
);

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['admin_devices', 'admin_alerts', 'system_beats', 'announcements', 'announcement_closes'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
  END LOOP;
END $$;

-- ------------------------------------------------------------------------------
-- 2. Alerts on the admin's phone
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_save_device(p_endpoint TEXT, p_p256dh TEXT, p_auth TEXT, p_lang TEXT DEFAULT 'ar')
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  PERFORM public.walaa_admin_only();
  INSERT INTO public.admin_devices (admin_id, endpoint, p256dh, auth, lang)
  VALUES (auth.uid(), p_endpoint, p_p256dh, p_auth, CASE WHEN p_lang = 'en' THEN 'en' ELSE 'ar' END)
  ON CONFLICT (endpoint) DO UPDATE SET admin_id = EXCLUDED.admin_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, lang = EXCLUDED.lang;
  -- The first alert says that it works
  INSERT INTO public.admin_alerts (key, title, body, title_en, body_en, url)
  VALUES ('hello:' || gen_random_uuid(), 'التنبيهات شغّالة', 'هنقولك لما محل يسجّل، أو اشتراك يقرب يخلص.',
          'Alerts are on', 'We''ll tell you when a shop signs up or a subscription is about to end.', '/admin');
  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_remove_device(p_endpoint TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  PERFORM public.walaa_admin_only();
  DELETE FROM public.admin_devices WHERE endpoint = p_endpoint AND admin_id = auth.uid();
  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_has_device(p_endpoint TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  PERFORM public.walaa_admin_only();
  RETURN jsonb_build_object('ok', true, 'on', EXISTS (SELECT 1 FROM public.admin_devices WHERE endpoint = p_endpoint AND admin_id = auth.uid()));
END;
$$;

-- Called with the customers' alerts: writes down what is new, and hands over what still has to go out
CREATE OR REPLACE FUNCTION public.service_admin_alerts()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_since TIMESTAMPTZ;
  v_today DATE := public.walaa_cairo_day();
  v_out JSONB;
BEGIN
  INSERT INTO public.system_beats (name, at) VALUES ('push', NOW()) ON CONFLICT (name) DO UPDATE SET at = NOW();

  SELECT MIN(d.created_at) INTO v_since
  FROM public.admin_devices d JOIN public.owner_profiles op ON op.id = d.admin_id AND op.role = 'admin';
  IF v_since IS NULL THEN RETURN '[]'::jsonb; END IF;

  -- A shop signed up by itself. The ones the admin added are no news.
  INSERT INTO public.admin_alerts (key, title, body, title_en, body_en, url)
  SELECT 'signup:' || op.id, 'محل جديد سجّل', COALESCE(b.name_ar, b.name, op.shop_name, op.email),
         'A new shop signed up', COALESCE(b.name_ar, b.name, op.shop_name, op.email), '/admin/shops/' || op.id
  FROM public.owner_profiles op LEFT JOIN public.businesses b ON b.id = op.business_id
  WHERE op.role = 'owner' AND op.created_at >= v_since AND op.created_at > NOW() - INTERVAL '2 days'
    AND NOT EXISTS (SELECT 1 FROM public.owner_invites i WHERE i.owner_id = op.id)
  ON CONFLICT (key) DO NOTHING;

  -- Three days or less left. Not in the middle of the night.
  IF EXTRACT(HOUR FROM NOW() AT TIME ZONE 'Africa/Cairo') BETWEEN 9 AND 21 THEN
    INSERT INTO public.admin_alerts (key, title, body, title_en, body_en, url)
    SELECT 'ending:' || x.id || ':' || x.last_day, 'اشتراك قرب يخلص',
           x.shop || ' · ' || CASE x.n WHEN 0 THEN 'بيخلص النهارده' WHEN 1 THEN 'بيخلص بكره' WHEN 2 THEN 'باقي يومين' ELSE 'باقي 3 أيام' END,
           'A subscription is about to end',
           x.shop || ' · ' || CASE x.n WHEN 0 THEN 'ends today' WHEN 1 THEN 'ends tomorrow' ELSE x.n || ' days left' END,
           '/admin/shops/' || x.id
    FROM (SELECT op.id, public.walaa_cairo_day(op.access_expires_at) AS last_day, public.walaa_cairo_day(op.access_expires_at) - v_today AS n,
                 COALESCE(b.name_ar, b.name, op.shop_name, op.email) AS shop
          FROM public.owner_profiles op LEFT JOIN public.businesses b ON b.id = op.business_id
          WHERE op.role = 'owner' AND op.access_expires_at > NOW()) x
    WHERE x.n BETWEEN 0 AND 3
    ON CONFLICT (key) DO NOTHING;
  END IF;

  WITH due AS (
    SELECT id FROM public.admin_alerts
    WHERE sent_at IS NULL AND attempts < 3 AND created_at > NOW() - INTERVAL '2 days'
      AND (claimed_at IS NULL OR claimed_at < NOW() - INTERVAL '10 minutes')
    ORDER BY created_at LIMIT 20 FOR UPDATE SKIP LOCKED
  ), mine AS (
    UPDATE public.admin_alerts a SET claimed_at = NOW(), attempts = a.attempts + 1 FROM due WHERE a.id = due.id RETURNING a.*
  )
  SELECT jsonb_agg(jsonb_build_object('id', m.id, 'tag', m.key, 'title', m.title, 'body', m.body, 'titleEn', m.title_en, 'bodyEn', m.body_en, 'url', m.url,
           'devices', (SELECT jsonb_agg(jsonb_build_object('id', d.id, 'endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth, 'lang', d.lang))
                       FROM public.admin_devices d JOIN public.owner_profiles op ON op.id = d.admin_id AND op.role = 'admin')) ORDER BY m.created_at)
  INTO v_out FROM mine m;
  RETURN COALESCE(v_out, '[]'::jsonb);
END;
$$;

-- p_results: [{id, ok, error, gone: [device ids that no longer exist]}]
CREATE OR REPLACE FUNCTION public.service_admin_alerts_done(p_results JSONB)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  UPDATE public.admin_alerts a
  SET sent_at = CASE WHEN (r->>'ok')::BOOLEAN THEN NOW() END, error = LEFT(r->>'error', 300)
  FROM jsonb_array_elements(p_results) r WHERE a.id = (r->>'id')::UUID;
  DELETE FROM public.admin_devices d USING jsonb_array_elements(p_results) r, jsonb_array_elements_text(COALESCE(r->'gone', '[]'::jsonb)) g
  WHERE d.id = g::UUID;
  DELETE FROM public.admin_alerts WHERE created_at < NOW() - INTERVAL '90 days';
END;
$$;

-- ------------------------------------------------------------------------------
-- 3. The system page
-- ------------------------------------------------------------------------------
-- Faults report themselves here (src/lib/report-error*.ts). Anyone may call it, so it keeps
-- the same fault in one row, takes a limited number of new ones, and drops what could name somebody.
CREATE OR REPLACE FUNCTION public.public_report_error(p_source TEXT, p_area TEXT, p_message TEXT, p_detail TEXT DEFAULT NULL, p_path TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_source TEXT := CASE WHEN p_source IN ('browser', 'server', 'push', 'db') THEN p_source ELSE 'browser' END;
  v_area TEXT := CASE WHEN p_area IN ('admin', 'owner', 'staff', 'customer', 'landing', 'system') THEN p_area ELSE 'system' END;
  v_message TEXT; v_detail TEXT; v_path TEXT; v_print TEXT; v_biz UUID;
  c_email CONSTANT TEXT := '[[:alnum:]_.+-]+@[[:alnum:]-]+\.[[:alnum:].-]+';
  c_number CONSTANT TEXT := '\+?[0-9][0-9 -]{7,}[0-9]';
BEGIN
  v_message := LEFT(regexp_replace(regexp_replace(TRIM(COALESCE(p_message, '')), c_email, '[email]', 'g'), c_number, '[number]', 'g'), 500);
  IF v_message = '' THEN RETURN jsonb_build_object('ok', false, 'code', 'EMPTY'); END IF;
  v_detail := LEFT(regexp_replace(regexp_replace(p_detail, c_email, '[email]', 'g'), c_number, '[number]', 'g'), 4000);
  v_path := LEFT(split_part(p_path, '?', 1), 200);
  v_print := md5(v_source || '|' || v_area || '|' || v_message || '|' || COALESCE(v_path, ''));
  SELECT a.business_id INTO v_biz FROM public.walaa_actor() a;

  PERFORM pg_advisory_xact_lock(hashtext('public_report_error'));
  UPDATE public.app_errors
  SET times = times + 1, last_seen_at = NOW(), resolved_at = NULL, business_id = COALESCE(v_biz, business_id), detail = COALESCE(v_detail, detail)
  WHERE id = (SELECT e.id FROM public.app_errors e WHERE e.fingerprint = v_print ORDER BY e.last_seen_at DESC LIMIT 1);
  IF NOT FOUND THEN
    IF (SELECT COUNT(*) FROM public.app_errors WHERE created_at > NOW() - INTERVAL '1 hour') >= 100 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'TOO_MANY');
    END IF;
    INSERT INTO public.app_errors (source, area, message, detail, path, business_id, fingerprint)
    VALUES (v_source, v_area, v_message, v_detail, v_path, v_biz, v_print);
    DELETE FROM public.app_errors WHERE last_seen_at < NOW() - INTERVAL '60 days';
  END IF;
  RETURN jsonb_build_object('ok', true);
END;
$$;
CREATE INDEX IF NOT EXISTS app_errors_print_idx ON public.app_errors (fingerprint);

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
    'dbBytes', pg_database_size(current_database()),
    'dbLimitBytes', 500::BIGINT * 1024 * 1024,
    'log', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', l.id, 'at', l.at, 'action', l.action, 'ownerId', l.owner_id,
                                                         'subject', l.subject, 'detail', l.detail) ORDER BY l.at DESC), '[]'::jsonb)
            FROM (SELECT * FROM public.admin_log ORDER BY at DESC LIMIT 200) l)
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 4. See a shop's dashboard, without being able to change anything
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_open_view(p_owner_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE op public.owner_profiles;
BEGIN
  PERFORM public.walaa_admin_only();
  SELECT * INTO op FROM public.owner_profiles WHERE id = p_owner_id AND role = 'owner' AND business_id IS NOT NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'OWNER_NOT_FOUND'); END IF;
  IF op.access_expires_at IS NULL OR op.access_expires_at <= NOW() THEN RETURN jsonb_build_object('ok', false, 'code', 'NOT_ACTIVE'); END IF;
  PERFORM public.walaa_admin_log('view', op.id);
  RETURN jsonb_build_object('ok', true, 'shopName', (SELECT COALESCE(b.name_ar, b.name) FROM public.businesses b WHERE b.id = op.business_id));
END;
$$;

-- Runs one of the owner's own functions as that owner. The transaction is made read-only
-- first, so the database itself refuses any change, whatever the function is.
CREATE OR REPLACE FUNCTION public.admin_view(p_owner_id UUID, p_fn TEXT, p_args JSONB DEFAULT '{}'::jsonb)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  f RECORD;
  k TEXT; i INT; t TEXT;
  v_args TEXT[] := '{}';
  v_out JSONB;
BEGIN
  PERFORM public.walaa_admin_only();
  IF NOT EXISTS (SELECT 1 FROM public.owner_profiles WHERE id = p_owner_id AND role = 'owner') THEN RAISE EXCEPTION 'OWNER_NOT_FOUND'; END IF;
  SELECT p.proargnames AS names, p.proargtypes AS types INTO f
  FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = p_fn AND p.proname ~ '^owner_[a-z_]+$' AND NOT p.proretset;
  IF NOT FOUND THEN RAISE EXCEPTION 'VIEW_ONLY'; END IF;

  FOR k IN SELECT jsonb_object_keys(COALESCE(p_args, '{}'::jsonb)) LOOP
    i := array_position(f.names, k);
    IF i IS NULL THEN RAISE EXCEPTION 'VIEW_ONLY'; END IF;
    t := format_type(f.types[i - 1], NULL);
    v_args := v_args || CASE
      WHEN t = 'jsonb' THEN format('%I => NULLIF($1->%L, ''null''::jsonb)', k, k)
      WHEN t LIKE '%[]' THEN format('%I => (SELECT array_agg(x)::%s FROM jsonb_array_elements_text($1->%L) x)', k, t, k)
      ELSE format('%I => ($1->>%L)::%s', k, k, t) END;
  END LOOP;

  PERFORM set_config('transaction_read_only', 'on', true);
  PERFORM set_config('request.jwt.claim.sub', p_owner_id::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', p_owner_id, 'role', 'authenticated')::text, true);
  EXECUTE format('SELECT to_jsonb(public.%I(%s))', p_fn, array_to_string(v_args, ', ')) INTO v_out USING p_args;
  RETURN v_out;
EXCEPTION WHEN read_only_sql_transaction THEN
  RAISE EXCEPTION 'VIEW_ONLY';
END;
$$;

-- ------------------------------------------------------------------------------
-- 5. A message to every shop owner
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_announcements()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  PERFORM public.walaa_admin_only();
  RETURN jsonb_build_object(
    'shops', (SELECT COUNT(*) FROM public.owner_profiles WHERE role = 'owner' AND access_expires_at > NOW()),
    'items', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
                'id', a.id, 'body', a.body, 'at', a.created_at,
                'live', a.ended_at IS NULL AND a.created_at > NOW() - INTERVAL '30 days',
                'closed', (SELECT COUNT(*) FROM public.announcement_closes c WHERE c.announcement_id = a.id)) ORDER BY a.created_at DESC), '[]'::jsonb)
              FROM (SELECT * FROM public.announcements ORDER BY created_at DESC LIMIT 50) a));
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_send_announcement(p_body TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_body TEXT := TRIM(COALESCE(p_body, ''));
  v_id UUID;
BEGIN
  PERFORM public.walaa_admin_only();
  IF length(v_body) NOT BETWEEN 1 AND 400 THEN RETURN jsonb_build_object('ok', false, 'code', 'MESSAGE_REQUIRED'); END IF;
  PERFORM pg_advisory_xact_lock(hashtext('admin_send_announcement'));
  -- A second tap doesn't send it twice
  SELECT id INTO v_id FROM public.announcements WHERE body = v_body AND ended_at IS NULL AND created_at > NOW() - INTERVAL '1 minute';
  IF v_id IS NULL THEN
    INSERT INTO public.announcements (body) VALUES (v_body) RETURNING id INTO v_id;
    PERFORM public.walaa_admin_log('announcement', NULL, jsonb_build_object('body', LEFT(v_body, 120)));
  END IF;
  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_end_announcement(p_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  PERFORM public.walaa_admin_only();
  UPDATE public.announcements SET ended_at = COALESCE(ended_at, NOW()) WHERE id = p_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND'); END IF;
  PERFORM public.walaa_admin_log('announcement_ended');
  RETURN jsonb_build_object('ok', true);
END;
$$;

-- The newest message this owner hasn't closed. Shops that join later don't get old news.
CREATE OR REPLACE FUNCTION public.owner_get_announcement()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  PERFORM public.walaa_require_owner();
  RETURN jsonb_build_object('ok', true, 'message', (
    SELECT jsonb_build_object('id', a.id, 'body', a.body)
    FROM public.announcements a JOIN public.owner_profiles op ON op.id = auth.uid()
    WHERE a.ended_at IS NULL AND a.created_at > NOW() - INTERVAL '30 days' AND a.created_at >= op.created_at
      AND NOT EXISTS (SELECT 1 FROM public.announcement_closes c WHERE c.announcement_id = a.id AND c.owner_id = op.id)
    ORDER BY a.created_at DESC LIMIT 1));
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_close_announcement(p_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  PERFORM public.walaa_require_owner();
  INSERT INTO public.announcement_closes (announcement_id, owner_id)
  SELECT a.id, auth.uid() FROM public.announcements a WHERE a.id = p_id
  ON CONFLICT DO NOTHING;
  RETURN jsonb_build_object('ok', true);
END;
$$;

-- ------------------------------------------------------------------------------
-- 6. Who may call what
-- ------------------------------------------------------------------------------
DO $$
DECLARE f REGPROCEDURE;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
           WHERE p.pronamespace = 'public'::regnamespace
             AND (p.proname LIKE 'admin\_%' OR p.proname IN ('owner_get_announcement', 'owner_close_announcement')) LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
           WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('service_admin_alerts', 'service_admin_alerts_done') LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $$;
REVOKE EXECUTE ON FUNCTION public.public_report_error(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_report_error(TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated, service_role;

COMMIT;
