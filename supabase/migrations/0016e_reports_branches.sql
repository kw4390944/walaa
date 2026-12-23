-- Reports for the owner (week and month) and several branches under one shop.
-- Apply after 0016d. Only adds things, so the app that is live before it keeps working.
BEGIN;

-- The branch the shop started with. Its phone and map link stay on the shop itself.
ALTER TABLE public.branches ADD COLUMN IF NOT EXISTS is_main BOOLEAN NOT NULL DEFAULT FALSE;
CREATE UNIQUE INDEX IF NOT EXISTS branches_one_main_idx ON public.branches (business_id) WHERE is_main;
CREATE INDEX IF NOT EXISTS stamp_transactions_membership_idx ON public.stamp_transactions (membership_id);

-- ------------------------------------------------------------------- branches

-- The open branches, the first one on top. Empty for a shop with one place.
CREATE OR REPLACE FUNCTION public.walaa_branches_json(p_biz UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT CASE WHEN COUNT(*) < 2 THEN '[]'::jsonb ELSE jsonb_agg(jsonb_build_object(
    'id', br.id,
    'name', br.name,
    'main', br.is_main,
    'phone', NULLIF(btrim(CASE WHEN br.is_main THEN b.phone ELSE br.phone END), ''),
    'mapUrl', CASE WHEN (CASE WHEN br.is_main THEN b.map_url ELSE br.map_url END) ~* '^https?://'
                   THEN (CASE WHEN br.is_main THEN b.map_url ELSE br.map_url END) END
  ) ORDER BY br.is_main DESC, br.created_at, br.id) END
  FROM public.branches br JOIN public.businesses b ON b.id = br.business_id
  WHERE br.business_id = p_biz AND br.is_active;
$$;

-- Any helper of the shop may ask: a customer sees the same list on their card
CREATE OR REPLACE FUNCTION public.owner_list_branches()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz UUID := public.walaa_require();
BEGIN
  RETURN jsonb_build_object(
    'ok', true,
    'branches', public.walaa_branches_json(v_biz),
    -- Where the person asking stands now
    'mine', (SELECT m.branch_id FROM public.business_members m JOIN public.walaa_actor() a ON a.member_id = m.id));
END;
$$;

-- Adds a branch (p_id empty) or changes one. The first added branch also turns the shop
-- itself into a branch, named p_main_name, which gets everything done so far.
CREATE OR REPLACE FUNCTION public.owner_save_branch(
  p_id UUID DEFAULT NULL, p_name TEXT DEFAULT NULL, p_phone TEXT DEFAULT NULL, p_map_url TEXT DEFAULT NULL, p_main_name TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz UUID := public.walaa_require_owner();
  v_name TEXT := left(btrim(COALESCE(p_name, '')), 40);
  v_main_name TEXT := left(btrim(COALESCE(p_main_name, '')), 40);
  v_phone TEXT := regexp_replace(public.walaa_latin_digits(COALESCE(p_phone, '')), '[\s().-]', '', 'g');
  v_map TEXT := btrim(COALESCE(p_map_url, ''));
  v_main UUID;
  v_old public.branches;
  v_id UUID;
BEGIN
  IF v_name = '' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NAME_REQUIRED');
  END IF;
  -- Same checks as the shop's own phone and map link (owner_update_settings)
  IF v_phone <> '' THEN
    IF v_phone ~ '^(\+?20|0020)?0?1[0125][0-9]{8}$' THEN
      v_phone := '+20' || right(v_phone, 10);
    ELSIF v_phone !~ '^\+?[0-9]{3,15}$' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PHONE');
    END IF;
  END IF;
  IF v_map <> '' AND (length(v_map) > 600 OR v_map !~* '^https://[^\s/@"''<>]+\.[^\s"''<>]+$') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_MAP_URL');
  END IF;

  PERFORM 1 FROM public.businesses WHERE id = v_biz FOR UPDATE;
  SELECT id INTO v_main FROM public.branches WHERE business_id = v_biz AND is_main;

  IF p_id IS NOT NULL THEN
    SELECT * INTO v_old FROM public.branches WHERE id = p_id AND business_id = v_biz AND is_active;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', false, 'code', 'BRANCH_NOT_FOUND');
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.branches WHERE business_id = v_biz AND is_active AND id IS DISTINCT FROM p_id AND lower(name) = lower(v_name))
     OR (v_main IS NULL AND lower(v_main_name) = lower(v_name)) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NAME_TAKEN');
  END IF;

  IF p_id IS NULL THEN
    IF (SELECT COUNT(*) FROM public.branches WHERE business_id = v_biz AND is_active) >= 20 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'TOO_MANY_BRANCHES');
    END IF;
    IF v_main IS NULL THEN
      IF v_main_name = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'MAIN_NAME_REQUIRED');
      END IF;
      INSERT INTO public.branches (business_id, name, is_main) VALUES (v_biz, v_main_name, TRUE) RETURNING id INTO v_main;
      UPDATE public.business_members SET branch_id = v_main WHERE business_id = v_biz;
      UPDATE public.stamp_transactions SET branch_id = v_main WHERE business_id = v_biz AND branch_id IS NULL;
    ELSIF v_main_name <> '' THEN
      -- Back to several places after the others were removed: the first one may have a new name
      UPDATE public.branches SET name = v_main_name WHERE id = v_main;
    END IF;
    -- A branch that was removed and comes back keeps its numbers
    UPDATE public.branches SET is_active = TRUE, name = v_name, phone = NULLIF(v_phone, ''), map_url = NULLIF(v_map, '')
    WHERE id = (SELECT id FROM public.branches WHERE business_id = v_biz AND NOT is_active AND lower(name) = lower(v_name)
                ORDER BY created_at DESC, id LIMIT 1)
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
      INSERT INTO public.branches (business_id, name, phone, map_url)
      VALUES (v_biz, v_name, NULLIF(v_phone, ''), NULLIF(v_map, '')) RETURNING id INTO v_id;
    END IF;
  ELSE
    v_id := p_id;
    UPDATE public.branches SET
      name = v_name,
      phone = CASE WHEN is_main THEN phone ELSE NULLIF(v_phone, '') END,
      map_url = CASE WHEN is_main THEN map_url ELSE NULLIF(v_map, '') END
    WHERE id = v_id;
    IF v_old.is_main THEN
      UPDATE public.businesses SET phone = NULLIF(v_phone, ''), map_url = NULLIF(v_map, ''), updated_at = NOW() WHERE id = v_biz;
    END IF;
  END IF;

  RETURN jsonb_build_object('ok', true, 'id', v_id, 'branches', public.walaa_branches_json(v_biz));
END;
$$;

-- Closes a branch. Its helpers go to the first branch; its stamps stay in the shop's totals.
CREATE OR REPLACE FUNCTION public.owner_remove_branch(p_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz UUID := public.walaa_require_owner();
BEGIN
  PERFORM 1 FROM public.businesses WHERE id = v_biz FOR UPDATE;
  UPDATE public.branches SET is_active = FALSE WHERE id = p_id AND business_id = v_biz AND is_active AND NOT is_main;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BRANCH_NOT_FOUND');
  END IF;
  UPDATE public.business_members
  SET branch_id = (SELECT id FROM public.branches WHERE business_id = v_biz AND is_main), updated_at = NOW()
  WHERE business_id = v_biz AND branch_id = p_id;
  RETURN jsonb_build_object('ok', true, 'branches', public.walaa_branches_json(v_biz));
END;
$$;

-- The owner moves between branches: their next stamps count for this one
CREATE OR REPLACE FUNCTION public.owner_set_my_branch(p_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz UUID := public.walaa_require_owner();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.branches WHERE id = p_id AND business_id = v_biz AND is_active) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BRANCH_NOT_FOUND');
  END IF;
  UPDATE public.business_members SET branch_id = p_id
  WHERE id = (SELECT member_id FROM public.walaa_actor()) AND business_id = v_biz;
  RETURN jsonb_build_object('ok', true, 'mine', p_id);
END;
$$;

-- A new helper starts in the first branch until the owner moves them
CREATE OR REPLACE FUNCTION public.walaa_member_branch()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF NEW.branch_id IS NULL THEN
    NEW.branch_id := (SELECT id FROM public.branches WHERE business_id = NEW.business_id AND is_main);
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_business_members_branch ON public.business_members;
CREATE TRIGGER trg_business_members_branch
  BEFORE INSERT ON public.business_members
  FOR EACH ROW EXECUTE FUNCTION public.walaa_member_branch();

-- Customers see where the shop is: every branch with its phone and way there
CREATE OR REPLACE FUNCTION public.walaa_public_extras(p_biz UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_f JSONB := public.walaa_features(p_biz);
  v_cat JSONB := '{}'::jsonb;
  v_menu BOOLEAN := COALESCE((v_f->>'menu')::BOOLEAN, FALSE);
  v_service BOOLEAN := COALESCE((v_f->>'service_stamps')::BOOLEAN, FALSE);
  b public.businesses;
BEGIN
  SELECT * INTO b FROM public.businesses WHERE id = p_biz;
  IF v_menu OR v_service THEN
    v_cat := public.walaa_catalog_json(p_biz, TRUE);
  END IF;
  RETURN jsonb_build_object(
    'stampMode', CASE WHEN v_service THEN 'service' ELSE 'visit' END,
    'menu', CASE WHEN v_menu THEN v_cat->'services' ELSE '[]'::jsonb END,
    'gifts', CASE WHEN v_service THEN v_cat->'gifts' ELSE '[]'::jsonb END,
    'active', public.walaa_shop_active(p_biz),
    'logoUrl', b.logo_url,
    'phone', NULLIF(btrim(b.phone), ''),
    'mapUrl', CASE WHEN b.map_url ~* '^https?://' THEN b.map_url END,
    'openingHours', NULLIF(btrim(COALESCE(b.opening_hours, b.opening_hours_ar)), ''),
    'openingHoursAr', NULLIF(btrim(COALESCE(b.opening_hours_ar, b.opening_hours)), ''),
    'googleReviewUrl', CASE WHEN b.google_review_url ~* '^https?://' THEN b.google_review_url END,
    'firstStampGift', b.first_stamp_gift,
    'referralEnabled', b.referral_enabled,
    -- Counts in visit mode only (walaa_apply_stamp)
    'doubleStampDay', CASE WHEN NOT v_service THEN b.double_stamp_day END,
    'branches', public.walaa_branches_json(p_biz)
  );
END;
$$;

-- -------------------------------------------------------------------- numbers

-- A new customer belongs to the branch of their first stamp
CREATE OR REPLACE FUNCTION public.walaa_new_customers(p_biz UUID, p_from TIMESTAMPTZ, p_to TIMESTAMPTZ, p_branch UUID)
RETURNS INT LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT COUNT(*)::INT FROM public.business_memberships bm
  WHERE bm.business_id = p_biz AND NOT bm.pending AND bm.created_at >= p_from AND bm.created_at < p_to
    AND (p_branch IS NULL OR p_branch = (
      SELECT st.branch_id FROM public.stamp_transactions st
      WHERE st.membership_id = bm.id AND st.type = 'stamp_add' AND st.reversed_at IS NULL
      ORDER BY st.created_at, st.id LIMIT 1));
$$;

-- The home page's numbers, for the whole shop or one branch. A visit is a stamp given in the
-- shop: a stamp for sending a friend is not one.
DROP FUNCTION IF EXISTS public.walaa_day_numbers(UUID, TIMESTAMPTZ, TIMESTAMPTZ);
CREATE OR REPLACE FUNCTION public.walaa_day_numbers(p_biz UUID, p_from TIMESTAMPTZ, p_to TIMESTAMPTZ, p_branch UUID DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT jsonb_build_object(
    'visits', COUNT(DISTINCT card_id) FILTER (WHERE public.walaa_is_visit(type, source, reversed_at)),
    'stamps', COALESCE(SUM(delta) FILTER (WHERE type = 'stamp_add'), 0),
    'gifts', COUNT(*) FILTER (WHERE type = 'reward_redeem'),
    'newClients', public.walaa_new_customers(p_biz, p_from, p_to, p_branch))
  FROM public.stamp_transactions
  WHERE business_id = p_biz AND reversed_at IS NULL AND created_at >= p_from AND created_at < p_to
    AND (p_branch IS NULL OR branch_id = p_branch);
$function$;

-- Today and the same day last week, for one branch
CREATE OR REPLACE FUNCTION public.owner_get_branch_day(p_branch UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz UUID := public.walaa_require('view_reports');
  v_today TIMESTAMPTZ := date_trunc('day', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.branches WHERE id = p_branch AND business_id = v_biz) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BRANCH_NOT_FOUND');
  END IF;
  RETURN jsonb_build_object('ok', true,
    'today', public.walaa_day_numbers(v_biz, v_today, 'infinity', p_branch),
    'lastWeek', public.walaa_day_numbers(v_biz, v_today - INTERVAL '7 days', now() - INTERVAL '7 days', p_branch));
END;
$$;

-- One visit per customer per day, new customers, and how many customers came back
CREATE OR REPLACE FUNCTION public.walaa_period_numbers(p_biz UUID, p_from TIMESTAMPTZ, p_to TIMESTAMPTZ, p_branch UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
  WITH v AS (
    SELECT card_id, (created_at AT TIME ZONE 'Africa/Cairo')::date AS d
    FROM public.stamp_transactions
    WHERE business_id = p_biz AND created_at >= p_from AND created_at < p_to
      AND public.walaa_is_visit(type, source, reversed_at) AND (p_branch IS NULL OR branch_id = p_branch)
    GROUP BY 1, 2
  ), c AS (
    SELECT card_id, COUNT(*) AS n, MAX(d) AS last FROM v GROUP BY card_id
  )
  SELECT jsonb_build_object(
    'visits', (SELECT COALESCE(SUM(n), 0) FROM c),
    'newClients', public.walaa_new_customers(p_biz, p_from, p_to, p_branch),
    -- Were in the shop on an earlier day too, in any branch
    'returned', (SELECT COUNT(*) FROM c WHERE EXISTS (
      SELECT 1 FROM public.stamp_transactions st
      WHERE st.card_id = c.card_id AND public.walaa_is_visit(st.type, st.source, st.reversed_at)
        AND st.created_at < c.last::timestamp AT TIME ZONE 'Africa/Cairo')));
$$;

-- A week (from Saturday) or a month, p_back periods ago, next to the one before it.
-- A period that isn't over is compared with the same part of the one before.
CREATE OR REPLACE FUNCTION public.owner_get_report(p_kind TEXT DEFAULT 'week', p_back INT DEFAULT 0, p_branch UUID DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz UUID := public.walaa_require('view_reports');
  v_now TIMESTAMP := now() AT TIME ZONE 'Africa/Cairo';
  v_step INTERVAL;
  v_from TIMESTAMP;
  v_to TIMESTAMP;
  v_before_to TIMESTAMP;
  v_born TIMESTAMP;
  v_back INT := LEAST(520, GREATEST(0, COALESCE(p_back, 0)));
  a TIMESTAMPTZ;
  z TIMESTAMPTZ;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('week', 'month') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_KIND');
  END IF;
  IF p_branch IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.branches WHERE id = p_branch AND business_id = v_biz) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BRANCH_NOT_FOUND');
  END IF;

  IF p_kind = 'week' THEN
    v_step := INTERVAL '7 days';
    v_from := date_trunc('day', v_now) - make_interval(days => ((EXTRACT(DOW FROM v_now)::INT + 1) % 7) + 7 * v_back);
  ELSE
    v_step := INTERVAL '1 month';
    v_from := date_trunc('month', v_now) - make_interval(months => v_back);
  END IF;
  v_to := v_from + v_step;
  v_before_to := CASE WHEN v_back = 0 THEN LEAST(v_from, v_from - v_step + (v_now - v_from)) ELSE v_from END;
  a := v_from AT TIME ZONE 'Africa/Cairo';
  z := v_to AT TIME ZONE 'Africa/Cairo';
  -- The first day there is something to show
  SELECT LEAST(b.created_at, (SELECT MIN(st.created_at) FROM public.stamp_transactions st WHERE st.business_id = v_biz))
         AT TIME ZONE 'Africa/Cairo' INTO v_born
  FROM public.businesses b WHERE b.id = v_biz;

  RETURN jsonb_build_object(
    'ok', true,
    'from', v_from::date,
    'to', (v_to - INTERVAL '1 day')::date,
    'now', public.walaa_period_numbers(v_biz, a, z, p_branch),
    -- NULL in the shop's first week or month: there is nothing to compare with
    'before', CASE WHEN v_born < v_from THEN
      public.walaa_period_numbers(v_biz, (v_from - v_step) AT TIME ZONE 'Africa/Cairo', v_before_to AT TIME ZONE 'Africa/Cairo', p_branch) END,
    'more', v_born < v_from,
    -- Stamps each person gave; those who left are listed only if they gave some
    'staff', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'owner', s.is_owner, 'stamps', s.n) ORDER BY s.n DESC, s.is_owner, s.name), '[]'::jsonb)
      FROM (
        SELECT m.id, m.display_name AS name, m.role = 'owner' AS is_owner, m.is_active, m.branch_id,
               (SELECT COUNT(*) FROM public.stamp_transactions st
                WHERE st.business_id = v_biz AND st.performed_by_member_id = m.id AND st.created_at >= a AND st.created_at < z
                  AND public.walaa_is_visit(st.type, st.source, st.reversed_at)
                  AND (p_branch IS NULL OR st.branch_id = p_branch)) AS n
        FROM public.business_members m WHERE m.business_id = v_biz
      ) s
      WHERE s.n > 0 OR (s.is_active AND NOT s.is_owner AND (p_branch IS NULL OR s.branch_id = p_branch))),
    -- Visits by the hour they began, only hours that had some
    'hours', (SELECT COALESCE(jsonb_object_agg(h.h, h.n), '{}'::jsonb) FROM (
      SELECT EXTRACT(HOUR FROM f.t AT TIME ZONE 'Africa/Cairo')::INT AS h, COUNT(*) AS n
      FROM (
        SELECT MIN(created_at) AS t FROM public.stamp_transactions
        WHERE business_id = v_biz AND created_at >= a AND created_at < z
          AND public.walaa_is_visit(type, source, reversed_at) AND (p_branch IS NULL OR branch_id = p_branch)
        GROUP BY card_id, (created_at AT TIME ZONE 'Africa/Cairo')::date
      ) f GROUP BY 1) h)
  );
END;
$$;

-- --------------------------------------------------------------------- grants

DO $grants$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'walaa_branches_json(UUID)', 'walaa_member_branch()', 'walaa_public_extras(UUID)',
    'walaa_day_numbers(UUID,TIMESTAMPTZ,TIMESTAMPTZ,UUID)', 'walaa_new_customers(UUID,TIMESTAMPTZ,TIMESTAMPTZ,UUID)',
    'walaa_period_numbers(UUID,TIMESTAMPTZ,TIMESTAMPTZ,UUID)'
  ] LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY[
    'owner_list_branches()', 'owner_save_branch(UUID,TEXT,TEXT,TEXT,TEXT)', 'owner_remove_branch(UUID)',
    'owner_set_my_branch(UUID)', 'owner_get_branch_day(UUID)', 'owner_get_report(TEXT,INT,UUID)'
  ] LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $grants$;

COMMIT;
