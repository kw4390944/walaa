-- Who opens the landing page, how far they read, what they press, and which post brought them.
-- Needs 0017. Safe to run more than once.
--
-- Nothing here names a person: a visitor is a random id kept in their own browser. No address,
-- no phone, no device details.
BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Tables
-- ------------------------------------------------------------------------------
-- One row per post or ad. A removed link leaves the list, but keeps working and counting.
CREATE TABLE IF NOT EXISTS public.landing_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9]{4,12}$'),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  removed_at TIMESTAMPTZ
);

-- One row per visit. A new one starts after half an hour away.
-- reached and at_section count the page's sections from the top (SECTIONS in src/lib/landing-visit.ts):
-- 0 top, 1 how it works, 2 in the shop, 3 reminders, 4 price, 5 who it fits, 6 questions, 7 end.
CREATE TABLE IF NOT EXISTS public.landing_visits (
  id UUID PRIMARY KEY,
  visitor UUID NOT NULL,
  source TEXT NOT NULL,
  link_id UUID REFERENCES public.landing_links(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  left_at TIMESTAMPTZ,
  reached SMALLINT NOT NULL DEFAULT 0,
  at_section SMALLINT NOT NULL DEFAULT 0,
  clicks TEXT[] NOT NULL DEFAULT '{}',
  owner_id UUID REFERENCES public.owner_profiles(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS landing_visits_started_idx ON public.landing_visits (started_at);
CREATE INDEX IF NOT EXISTS landing_visits_visitor_idx ON public.landing_visits (visitor);
CREATE INDEX IF NOT EXISTS landing_visits_link_idx ON public.landing_visits (link_id) WHERE link_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS landing_visits_owner_idx ON public.landing_visits (owner_id) WHERE owner_id IS NOT NULL;

ALTER TABLE public.landing_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.landing_visits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.landing_links, public.landing_visits FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 2. The landing page reports itself
-- ------------------------------------------------------------------------------
-- Every call carries all that is known about the visit so far, so a lost one costs nothing.
-- Anyone may call it: it keeps only values it knows, and takes a limited number of new visits.
CREATE OR REPLACE FUNCTION public.public_start_ping(
  p_visit UUID, p_visitor UUID, p_source TEXT DEFAULT 'direct', p_link TEXT DEFAULT NULL,
  p_reached INT DEFAULT 0, p_at INT DEFAULT 0, p_clicks TEXT[] DEFAULT '{}', p_gone BOOLEAN DEFAULT FALSE)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_clicks TEXT[] := ARRAY(SELECT DISTINCT c FROM unnest(p_clicks[1:30]) c WHERE c ~ '^[a-z0-9_-]{1,24}$' ORDER BY c);
  v_reached INT := LEAST(7, GREATEST(0, COALESCE(p_reached, 0), COALESCE(p_at, 0)));
  v_at INT := LEAST(7, GREATEST(0, COALESCE(p_at, 0)));
BEGIN
  IF p_visit IS NULL OR p_visitor IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'EMPTY'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.landing_visits WHERE id = p_visit) THEN
    IF (SELECT COUNT(*) FROM public.landing_visits WHERE started_at > NOW() - INTERVAL '1 hour') >= 3000 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'TOO_MANY');
    END IF;
    IF random() < 0.01 THEN DELETE FROM public.landing_visits WHERE started_at < NOW() - INTERVAL '400 days'; END IF;
  END IF;

  INSERT INTO public.landing_visits AS v (id, visitor, source, link_id, reached, at_section, clicks, left_at)
  VALUES (p_visit, p_visitor,
          CASE WHEN p_source IN ('facebook', 'instagram', 'tiktok', 'whatsapp', 'google', 'youtube', 'telegram', 'x', 'direct') THEN p_source ELSE 'other' END,
          (SELECT l.id FROM public.landing_links l WHERE l.code = LOWER(p_link)),
          v_reached, v_at, v_clicks, CASE WHEN p_gone THEN NOW() END)
  ON CONFLICT (id) DO UPDATE SET
    last_seen_at = NOW(), left_at = EXCLUDED.left_at, at_section = EXCLUDED.at_section,
    reached = GREATEST(v.reached, EXCLUDED.reached),
    clicks = CASE WHEN EXCLUDED.clicks <@ v.clicks OR cardinality(v.clicks) >= 60 THEN v.clicks
                  ELSE ARRAY(SELECT DISTINCT c FROM unnest(v.clicks || EXCLUDED.clicks) c ORDER BY c) END
  WHERE v.visitor = EXCLUDED.visitor;
  RETURN jsonb_build_object('ok', true);
END;
$$;

-- Called by a shop owner who has just signed up: their visit to the landing page ended in an account
CREATE OR REPLACE FUNCTION public.owner_came_from(p_visit UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.owner_profiles WHERE id = auth.uid() AND role = 'owner' AND created_at > NOW() - INTERVAL '1 hour')
     AND NOT EXISTS (SELECT 1 FROM public.landing_visits WHERE owner_id = auth.uid()) THEN
    UPDATE public.landing_visits SET owner_id = auth.uid() WHERE id = p_visit AND owner_id IS NULL;
  END IF;
  RETURN jsonb_build_object('ok', true);
END;
$$;

-- ------------------------------------------------------------------------------
-- 3. The admin's page
-- ------------------------------------------------------------------------------
-- Small enough to ask every few seconds. An open page says so every 20 seconds.
CREATE OR REPLACE FUNCTION public.admin_get_visitors_now()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE v_today TIMESTAMPTZ := public.walaa_cairo_day()::timestamp AT TIME ZONE 'Africa/Cairo';
BEGIN
  PERFORM public.walaa_admin_only();
  RETURN jsonb_build_object(
    'now', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', x.id, 'source', x.source, 'link', x.name, 'section', x.at_section,
                                                         'since', x.started_at, 'whatsapp', x.whatsapp) ORDER BY x.started_at DESC, x.id), '[]'::jsonb)
            FROM (SELECT DISTINCT ON (v.visitor) v.id, v.source, l.name, v.at_section, v.started_at,
                         EXISTS (SELECT 1 FROM unnest(v.clicks) c WHERE c LIKE 'whatsapp%') AS whatsapp
                  FROM public.landing_visits v LEFT JOIN public.landing_links l ON l.id = v.link_id
                  WHERE v.started_at > NOW() - INTERVAL '1 day' AND v.left_at IS NULL AND v.last_seen_at > NOW() - INTERVAL '50 seconds'
                  ORDER BY v.visitor, v.last_seen_at DESC) x),
    'today', (SELECT COUNT(DISTINCT v.visitor) FROM public.landing_visits v WHERE v.started_at >= v_today));
END;
$$;

-- Everything is counted in people, not in visits: someone who came three times is one.
-- p_days: 1 is today, 7 and 30 include today. "before" is the same length of time just before it.
CREATE OR REPLACE FUNCTION public.admin_get_visitors(p_days INT DEFAULT 1)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_days INT := LEAST(90, GREATEST(1, COALESCE(p_days, 1)));
  v_today DATE := public.walaa_cairo_day();
  v_from TIMESTAMPTZ := (v_today - (v_days - 1))::timestamp AT TIME ZONE 'Africa/Cairo';
  v_before_from TIMESTAMPTZ := (v_today - (2 * v_days - 1))::timestamp AT TIME ZONE 'Africa/Cairo';
  v_before_to TIMESTAMPTZ := ((NOW() AT TIME ZONE 'Africa/Cairo') - make_interval(days => v_days)) AT TIME ZONE 'Africa/Cairo';
BEGIN
  PERFORM public.walaa_admin_only();
  RETURN (
    WITH visits AS (
      SELECT v.*, EXISTS (SELECT 1 FROM unnest(v.clicks) c WHERE c LIKE 'whatsapp%') AS whatsapp
      FROM public.landing_visits v WHERE v.started_at >= v_from
    ), people AS (
      SELECT visitor, MAX(reached) AS reached, BOOL_OR(whatsapp) AS whatsapp, BOOL_OR(owner_id IS NOT NULL) AS signup,
             (ARRAY_AGG(source ORDER BY started_at, id))[1] AS source,
             BOOL_OR(left_at IS NULL AND last_seen_at > NOW() - INTERVAL '50 seconds') AS here
      FROM visits GROUP BY visitor
    )
    SELECT jsonb_build_object(
      'before', (SELECT COUNT(DISTINCT v.visitor) FROM public.landing_visits v WHERE v.started_at >= v_before_from AND v.started_at < v_before_to),
      'steps', (SELECT jsonb_build_object('entered', COUNT(*), 'scrolled', COUNT(*) FILTER (WHERE reached >= 1), 'price', COUNT(*) FILTER (WHERE reached >= 4),
                                          'whatsapp', COUNT(*) FILTER (WHERE whatsapp), 'signup', COUNT(*) FILTER (WHERE signup)) FROM people),
      -- Where the ones who left without writing or signing up had got to
      'stopped', (SELECT COALESCE(jsonb_agg(jsonb_build_object('section', s.reached, 'people', s.n) ORDER BY s.reached), '[]'::jsonb)
                  FROM (SELECT reached, COUNT(*) AS n FROM people WHERE NOT whatsapp AND NOT signup AND NOT here GROUP BY reached) s),
      'sources', (SELECT COALESCE(jsonb_agg(jsonb_build_object('source', s.source, 'people', s.n, 'whatsapp', s.w) ORDER BY s.n DESC, s.source), '[]'::jsonb)
                  FROM (SELECT source, COUNT(*) AS n, COUNT(*) FILTER (WHERE whatsapp) AS w FROM people GROUP BY source) s),
      'clicks', (SELECT COALESCE(jsonb_agg(jsonb_build_object('key', s.c, 'people', s.n) ORDER BY s.n DESC, s.c), '[]'::jsonb)
                 FROM (SELECT c, COUNT(DISTINCT visitor) AS n FROM visits, unnest(clicks) c GROUP BY c ORDER BY n DESC LIMIT 60) s),
      'hours', (SELECT COALESCE(jsonb_object_agg(s.h, s.n), '{}'::jsonb)
                FROM (SELECT EXTRACT(HOUR FROM started_at AT TIME ZONE 'Africa/Cairo')::INT AS h, COUNT(DISTINCT visitor) AS n FROM visits GROUP BY 1) s),
      'days', (SELECT jsonb_agg(jsonb_build_object('day', d.day, 'people', COALESCE(s.n, 0)) ORDER BY d.day)
               FROM (SELECT v_today - g AS day FROM generate_series(0, v_days - 1) g) d
               LEFT JOIN (SELECT public.walaa_cairo_day(started_at) AS day, COUNT(DISTINCT visitor) AS n FROM visits GROUP BY 1) s USING (day))));
END;
$$;

-- ------------------------------------------------------------------------------
-- 4. A link for every post or ad
-- ------------------------------------------------------------------------------
-- Counts since the link was made. Someone who came by a post and wrote or signed up on a later
-- visit still belongs to that post.
CREATE OR REPLACE FUNCTION public.admin_get_links()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  PERFORM public.walaa_admin_only();
  RETURN (
    WITH came AS (
      SELECT v.link_id, v.visitor, MIN(v.started_at) AS at FROM public.landing_visits v WHERE v.link_id IS NOT NULL GROUP BY 1, 2
    ), did AS (
      SELECT c.link_id,
             EXISTS (SELECT 1 FROM public.landing_visits v, unnest(v.clicks) k WHERE v.visitor = c.visitor AND v.started_at >= c.at AND k LIKE 'whatsapp%') AS whatsapp,
             EXISTS (SELECT 1 FROM public.landing_visits v WHERE v.visitor = c.visitor AND v.started_at >= c.at AND v.owner_id IS NOT NULL) AS signup
      FROM came c
    )
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', l.id, 'code', l.code, 'name', l.name, 'createdAt', l.created_at,
             'people', COALESCE(s.n, 0), 'whatsapp', COALESCE(s.w, 0), 'signups', COALESCE(s.g, 0)) ORDER BY l.created_at DESC, l.id), '[]'::jsonb)
    FROM public.landing_links l
    LEFT JOIN (SELECT link_id, COUNT(*) AS n, COUNT(*) FILTER (WHERE whatsapp) AS w, COUNT(*) FILTER (WHERE signup) AS g FROM did GROUP BY 1) s ON s.link_id = l.id
    WHERE l.removed_at IS NULL);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_add_link(p_name TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  -- Without the ones that look alike
  c_letters CONSTANT TEXT := 'abcdefghjkmnpqrstuvwxyz23456789';
  v_name TEXT := LEFT(TRIM(COALESCE(p_name, '')), 60);
  v_code TEXT;
  v_id UUID;
BEGIN
  PERFORM public.walaa_admin_only();
  IF v_name = '' THEN RETURN jsonb_build_object('ok', false, 'code', 'NAME_REQUIRED'); END IF;
  LOOP
    SELECT string_agg(substr(c_letters, 1 + floor(random() * length(c_letters))::INT, 1), '') INTO v_code FROM generate_series(1, 5);
    INSERT INTO public.landing_links (code, name) VALUES (v_code, v_name) ON CONFLICT (code) DO NOTHING RETURNING id INTO v_id;
    EXIT WHEN v_id IS NOT NULL;
  END LOOP;
  RETURN jsonb_build_object('ok', true, 'id', v_id, 'code', v_code);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_remove_link(p_id UUID, p_removed BOOLEAN DEFAULT TRUE)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  PERFORM public.walaa_admin_only();
  UPDATE public.landing_links SET removed_at = CASE WHEN p_removed THEN NOW() END WHERE id = p_id;
  RETURN jsonb_build_object('ok', FOUND, 'code', CASE WHEN NOT FOUND THEN 'LINK_NOT_FOUND' END);
END;
$$;

-- ------------------------------------------------------------------------------
-- 5. Who may call what
-- ------------------------------------------------------------------------------
DO $$
DECLARE f REGPROCEDURE;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
           WHERE p.pronamespace = 'public'::regnamespace
             AND p.proname IN ('admin_get_visitors_now', 'admin_get_visitors', 'admin_get_links', 'admin_add_link', 'admin_remove_link', 'owner_came_from') LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
END $$;
REVOKE EXECUTE ON FUNCTION public.public_start_ping(UUID, UUID, TEXT, TEXT, INT, INT, TEXT[], BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_start_ping(UUID, UUID, TEXT, TEXT, INT, INT, TEXT[], BOOLEAN) TO anon, authenticated;

COMMIT;
