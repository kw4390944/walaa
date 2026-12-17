-- ==============================================================================
-- 0009 — Plans, features, menu & services, stamps per service, gift list
--
-- * plans: the admin decides which features each plan includes; each shop
--   (owner) is on one plan. The owner switches included features on or off.
--   Features: menu, service_stamps, staff, reminders
-- * shop_services: one list per shop. It is the public menu (view only) and,
--   with "stamps per service" on, what the staff pick at the counter. Each
--   service earns its own number of stamps.
-- * shop_gifts: with "stamps per service" on, the card holds a stamp balance
--   and the customer picks a gift priced in stamps.
-- * Visit mode (one stamp per visit, N stamps = the reward) is unchanged.
--
-- Safe to run more than once.
-- ==============================================================================


BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Plans and feature switches
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plans (
  id         TEXT PRIMARY KEY CHECK (id ~ '^[a-z0-9_-]{2,20}$'),
  name       TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  name_ar    TEXT NOT NULL CHECK (length(name_ar) BETWEEN 1 AND 40),
  features   JSONB NOT NULL DEFAULT '{}'::jsonb,
  price_egp  NUMERIC(10, 2) CHECK (price_egp IS NULL OR price_egp >= 0),
  sort       INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;

INSERT INTO public.plans (id, name, name_ar, features, sort) VALUES
  ('basic', 'Basic', 'أساسية',
   '{"menu": false, "service_stamps": false, "staff": false, "reminders": true}'::jsonb, 1),
  ('pro', 'Pro', 'احترافية',
   '{"menu": true, "service_stamps": true, "staff": true, "reminders": true}'::jsonb, 2)
ON CONFLICT (id) DO NOTHING;

-- Everyone starts on Pro (nothing they already use is taken away); the admin changes it
ALTER TABLE public.owner_profiles ADD COLUMN IF NOT EXISTS plan_id TEXT NOT NULL DEFAULT 'pro';
ALTER TABLE public.owner_profiles DROP CONSTRAINT IF EXISTS owner_profiles_plan_id_fkey;
ALTER TABLE public.owner_profiles ADD CONSTRAINT owner_profiles_plan_id_fkey
  FOREIGN KEY (plan_id) REFERENCES public.plans (id) ON UPDATE CASCADE;

-- The owner's own switches (missing key = the default in walaa_feature_defaults)
ALTER TABLE public.businesses ADD COLUMN IF NOT EXISTS features JSONB NOT NULL DEFAULT '{}'::jsonb;

-- ------------------------------------------------------------------------------
-- 2. Services (menu) and gifts
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shop_services (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  UUID NOT NULL REFERENCES public.businesses (id) ON DELETE CASCADE,
  name         TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  section      TEXT CHECK (section IS NULL OR length(section) <= 40),
  description  TEXT CHECK (description IS NULL OR length(description) <= 200),
  price_egp    NUMERIC(10, 2) CHECK (price_egp IS NULL OR (price_egp >= 0 AND price_egp <= 1000000)),
  stamps       INTEGER NOT NULL DEFAULT 1 CHECK (stamps BETWEEN 0 AND 20),
  show_in_menu BOOLEAN NOT NULL DEFAULT TRUE,
  sort         INTEGER NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_shop_services_business ON public.shop_services (business_id, sort);
ALTER TABLE public.shop_services ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.shop_gifts (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses (id) ON DELETE CASCADE,
  title       TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 60),
  cost_stamps INTEGER NOT NULL CHECK (cost_stamps BETWEEN 1 AND 500),
  sort        INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_shop_gifts_business ON public.shop_gifts (business_id, cost_stamps);
ALTER TABLE public.shop_gifts ENABLE ROW LEVEL SECURITY;

-- What a counter QR is worth, and what each stamp / gift was for
ALTER TABLE public.stamp_qr_tokens ADD COLUMN IF NOT EXISTS stamps INTEGER;
ALTER TABLE public.stamp_qr_tokens ADD COLUMN IF NOT EXISTS details JSONB;
ALTER TABLE public.stamp_transactions ADD COLUMN IF NOT EXISTS details JSONB;

-- ------------------------------------------------------------------------------
-- 3. Feature helpers
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.walaa_feature_defaults()
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT '{"menu": true, "service_stamps": false, "staff": true, "reminders": true}'::jsonb;
$$;

-- What the shop's plan allows (an admin's own shop gets everything)
CREATE OR REPLACE FUNCTION public.walaa_plan_features(p_biz UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT jsonb_object_agg(k,
           COALESCE(x.is_admin, FALSE)
           OR COALESCE((x.features->>k)::BOOLEAN, FALSE))
  FROM jsonb_object_keys(public.walaa_feature_defaults()) AS k
  LEFT JOIN LATERAL (
    SELECT op.role = 'admin' AS is_admin, pl.features
    FROM public.owner_profiles op
    LEFT JOIN public.plans pl ON pl.id = op.plan_id
    WHERE op.business_id = p_biz
    ORDER BY (op.role = 'admin') DESC, op.created_at
    LIMIT 1
  ) x ON TRUE;
$$;

-- On = the plan allows it AND the owner has it switched on
CREATE OR REPLACE FUNCTION public.walaa_features(p_biz UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT jsonb_object_agg(d.key,
           COALESCE((pf->>d.key)::BOOLEAN, FALSE)
           AND COALESCE((b.features->>d.key)::BOOLEAN, (d.value)::TEXT::BOOLEAN))
  FROM jsonb_each(public.walaa_feature_defaults()) d
  CROSS JOIN public.walaa_plan_features(p_biz) pf
  LEFT JOIN public.businesses b ON b.id = p_biz;
$$;

CREATE OR REPLACE FUNCTION public.walaa_has_feature(p_biz UUID, p_key TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT COALESCE((public.walaa_features(p_biz)->>p_key)::BOOLEAN, FALSE);
$$;

-- The owner's switches as stored (defaults filled in), plan aside
CREATE OR REPLACE FUNCTION public.walaa_owner_switches(p_biz UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT jsonb_object_agg(d.key, COALESCE((b.features->>d.key)::BOOLEAN, (d.value)::TEXT::BOOLEAN))
  FROM jsonb_each(public.walaa_feature_defaults()) d
  LEFT JOIN public.businesses b ON b.id = p_biz;
$$;

-- Services and gifts for the dashboard (all) or the public page (menu only)
CREATE OR REPLACE FUNCTION public.walaa_catalog_json(p_biz UUID, p_public BOOLEAN DEFAULT FALSE)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT jsonb_build_object(
    'services', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', s.id, 'name', s.name, 'section', s.section, 'description', s.description,
               'price', s.price_egp, 'stamps', s.stamps, 'showInMenu', s.show_in_menu)
             ORDER BY s.sort, s.created_at)
      FROM public.shop_services s
      WHERE s.business_id = p_biz AND (NOT p_public OR s.show_in_menu)), '[]'::jsonb),
    'gifts', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', g.id, 'title', g.title, 'cost', g.cost_stamps)
             ORDER BY g.cost_stamps, g.sort)
      FROM public.shop_gifts g
      WHERE g.business_id = p_biz), '[]'::jsonb)
  );
$$;

-- Stamps earned for the services picked at the counter: [{"id": uuid, "qty": n}]
CREATE OR REPLACE FUNCTION public.walaa_service_stamps(p_biz UUID, p_services JSONB)
RETURNS TABLE (stamps INTEGER, picked INTEGER, details JSONB)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF p_services IS NULL OR jsonb_typeof(p_services) <> 'array' OR jsonb_array_length(p_services) = 0 THEN
    RETURN QUERY SELECT 0, 0, NULL::jsonb;
    RETURN;
  END IF;
  IF jsonb_array_length(p_services) > 30 THEN
    RAISE EXCEPTION 'TOO_MANY_SERVICES';
  END IF;

  RETURN QUERY
  WITH q AS (
    SELECT (e->>'id') AS sid,
           LEAST(GREATEST(COALESCE((e->>'qty')::INT, 1), 1), 20) AS qty
    FROM jsonb_array_elements(p_services) e
    WHERE (e->>'id') ~ '^[0-9a-fA-F-]{36}$'
  )
  SELECT LEAST(COALESCE(SUM(s.stamps * q.qty), 0), 100)::INT,
         COUNT(s.id)::INT,
         jsonb_build_object('services', COALESCE(jsonb_agg(jsonb_build_object(
           'id', s.id, 'name', s.name, 'qty', q.qty, 'stamps', s.stamps, 'price', s.price_egp)
           ORDER BY s.sort) FILTER (WHERE s.id IS NOT NULL), '[]'::jsonb))
  FROM q
  JOIN public.shop_services s ON s.id = q.sid::UUID AND s.business_id = p_biz;
END;
$$;

-- The most expensive gift the balance reached with this stamp (NULL if none)
CREATE OR REPLACE FUNCTION public.walaa_gift_reached(p_biz UUID, p_before INT, p_after INT)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT g.title FROM public.shop_gifts g
  WHERE g.business_id = p_biz AND g.cost_stamps > p_before AND g.cost_stamps <= p_after
  ORDER BY g.cost_stamps DESC LIMIT 1;
$$;

-- ------------------------------------------------------------------------------
-- 4. Owner: feature switches and the services / gifts list
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_set_feature(p_key TEXT, p_on BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz UUID := public.walaa_require_owner();
BEGIN
  IF p_key NOT IN ('menu', 'service_stamps', 'staff') THEN
    RAISE EXCEPTION 'UNKNOWN_FEATURE';
  END IF;
  IF COALESCE(p_on, FALSE) AND NOT COALESCE((public.walaa_plan_features(v_biz)->>p_key)::BOOLEAN, FALSE) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'PLAN_LOCKED');
  END IF;
  IF p_key = 'service_stamps' AND COALESCE(p_on, FALSE)
     AND NOT EXISTS (SELECT 1 FROM public.shop_services WHERE business_id = v_biz) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NEED_SERVICES');
  END IF;

  UPDATE public.businesses
  SET features = features || jsonb_build_object(p_key, COALESCE(p_on, FALSE)), updated_at = NOW()
  WHERE id = v_biz;

  RETURN jsonb_build_object('ok', true, 'features', public.walaa_features(v_biz),
                            'switches', public.walaa_owner_switches(v_biz));
END;
$$;

-- Saves the whole list at once. Rows with a known id are updated, new rows
-- inserted, rows left out deleted. The order given is the menu order.
CREATE OR REPLACE FUNCTION public.owner_save_catalog(p_services JSONB, p_gifts JSONB DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz UUID := public.walaa_require('edit_settings');
  v_keep UUID[] := ARRAY[]::UUID[];
  v_id UUID;
  v_name TEXT;
  v_price NUMERIC;
  e JSONB;
  i INT := 0;
BEGIN
  IF p_services IS NULL OR jsonb_typeof(p_services) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_LIST';
  END IF;
  IF jsonb_array_length(p_services) > 150 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TOO_MANY_SERVICES');
  END IF;
  IF p_gifts IS NOT NULL AND (jsonb_typeof(p_gifts) <> 'array' OR jsonb_array_length(p_gifts) > 30) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TOO_MANY_GIFTS');
  END IF;
  IF jsonb_array_length(p_services) = 0 AND public.walaa_has_feature(v_biz, 'service_stamps') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NEED_SERVICES');
  END IF;

  FOR e IN SELECT value FROM jsonb_array_elements(p_services) LOOP
    i := i + 1;
    v_name := NULLIF(LEFT(TRIM(e->>'name'), 60), '');
    IF v_name IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'code', 'NAME_REQUIRED', 'row', i);
    END IF;
    v_price := CASE WHEN jsonb_typeof(e->'price') = 'number' THEN (e->>'price')::NUMERIC END;
    v_id := NULL;
    IF (e->>'id') ~ '^[0-9a-fA-F-]{36}$' THEN
      UPDATE public.shop_services SET
        name = v_name,
        section = NULLIF(LEFT(TRIM(e->>'section'), 40), ''),
        description = NULLIF(LEFT(TRIM(e->>'description'), 200), ''),
        price_egp = CASE WHEN v_price BETWEEN 0 AND 1000000 THEN v_price END,
        stamps = LEAST(GREATEST(COALESCE((e->>'stamps')::INT, 1), 0), 20),
        show_in_menu = COALESCE((e->>'showInMenu')::BOOLEAN, TRUE),
        sort = i,
        updated_at = NOW()
      WHERE id = (e->>'id')::UUID AND business_id = v_biz
      RETURNING id INTO v_id;
    END IF;
    IF v_id IS NULL THEN
      INSERT INTO public.shop_services (business_id, name, section, description, price_egp, stamps, show_in_menu, sort)
      VALUES (v_biz, v_name,
              NULLIF(LEFT(TRIM(e->>'section'), 40), ''),
              NULLIF(LEFT(TRIM(e->>'description'), 200), ''),
              CASE WHEN v_price BETWEEN 0 AND 1000000 THEN v_price END,
              LEAST(GREATEST(COALESCE((e->>'stamps')::INT, 1), 0), 20),
              COALESCE((e->>'showInMenu')::BOOLEAN, TRUE),
              i)
      RETURNING id INTO v_id;
    END IF;
    v_keep := v_keep || v_id;
  END LOOP;
  DELETE FROM public.shop_services WHERE business_id = v_biz AND NOT (id = ANY (v_keep));

  IF p_gifts IS NOT NULL THEN
    v_keep := ARRAY[]::UUID[];
    i := 0;
    FOR e IN SELECT value FROM jsonb_array_elements(p_gifts) LOOP
      i := i + 1;
      v_name := NULLIF(LEFT(TRIM(e->>'title'), 60), '');
      IF v_name IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'GIFT_TITLE_REQUIRED', 'row', i);
      END IF;
      v_id := NULL;
      IF (e->>'id') ~ '^[0-9a-fA-F-]{36}$' THEN
        UPDATE public.shop_gifts SET
          title = v_name,
          cost_stamps = LEAST(GREATEST(COALESCE((e->>'cost')::INT, 10), 1), 500),
          sort = i,
          updated_at = NOW()
        WHERE id = (e->>'id')::UUID AND business_id = v_biz
        RETURNING id INTO v_id;
      END IF;
      IF v_id IS NULL THEN
        INSERT INTO public.shop_gifts (business_id, title, cost_stamps, sort)
        VALUES (v_biz, v_name, LEAST(GREATEST(COALESCE((e->>'cost')::INT, 10), 1), 500), i)
        RETURNING id INTO v_id;
      END IF;
      v_keep := v_keep || v_id;
    END LOOP;
    DELETE FROM public.shop_gifts WHERE business_id = v_biz AND NOT (id = ANY (v_keep));
  END IF;

  RETURN jsonb_build_object('ok', true, 'catalog', public.walaa_catalog_json(v_biz, FALSE));
END;
$$;

-- ------------------------------------------------------------------------------
-- 5. Stamping: by visit (as before) or by the services picked
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.owner_issue_stamp(UUID, BOOLEAN, TEXT);
CREATE OR REPLACE FUNCTION public.owner_issue_stamp(
  p_card_id UUID,
  p_override_cooldown BOOLEAN DEFAULT FALSE,
  p_source TEXT DEFAULT NULL,
  p_services JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz_id UUID := public.walaa_require('stamp');
  v_member_id UUID;
  v_card RECORD;
  v_prog RECORD;
  v_biz RECORD;
  v_calc RECORD;
  v_service_mode BOOLEAN;
  v_delta INT := 1;
  v_details JSONB;
  v_new_stamps INT;
  v_new_rewards INT;
  v_unlocked BOOLEAN := FALSE;
  v_gift TEXT;
BEGIN
  v_member_id := public.walaa_current_member(v_biz_id);

  SELECT * INTO v_card FROM public.loyalty_cards WHERE id = p_card_id AND business_id = v_biz_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'CARD_NOT_FOUND'; END IF;

  SELECT * INTO v_prog FROM public.loyalty_programs WHERE id = v_card.program_id;
  SELECT * INTO v_biz FROM public.businesses WHERE id = v_biz_id;
  v_service_mode := public.walaa_has_feature(v_biz_id, 'service_stamps');

  IF v_service_mode THEN
    SELECT * INTO v_calc FROM public.walaa_service_stamps(v_biz_id, p_services);
    IF COALESCE(v_calc.picked, 0) = 0 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'PICK_SERVICE');
    END IF;
    v_delta := v_calc.stamps;
    v_details := v_calc.details;
    v_new_stamps := v_card.current_stamps + v_delta;
    v_new_rewards := v_card.rewards_available;
    v_gift := public.walaa_gift_reached(v_biz_id, v_card.current_stamps, v_new_stamps);
    v_unlocked := v_gift IS NOT NULL;
  ELSE
    v_new_stamps := v_card.current_stamps + 1;
    v_new_rewards := v_card.rewards_available;
    IF v_new_stamps >= v_prog.stamps_required THEN
      v_new_stamps := 0;
      v_new_rewards := v_new_rewards + 1;
      v_unlocked := TRUE;
    END IF;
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
      (business_id, card_id, membership_id, performed_by_member_id, type, delta, stamps_after, rewards_after, source, details)
    VALUES
      (v_biz_id, v_card.id, v_card.membership_id, v_member_id, 'stamp_add', v_delta, v_new_stamps, v_new_rewards,
       CASE WHEN p_source IN ('staff_scan', 'phone') THEN p_source ELSE 'staff' END, v_details);
  END IF;

  RETURN jsonb_build_object('ok', true, 'current_stamps', v_new_stamps, 'rewards_available', v_new_rewards,
                            'reward_unlocked', v_unlocked, 'delta', v_delta, 'gift', v_gift);
END;
$$;

DROP FUNCTION IF EXISTS public.owner_create_stamp_token();
CREATE OR REPLACE FUNCTION public.owner_create_stamp_token(p_services JSONB DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_biz_id UUID := public.walaa_require('stamp');
  v_token TEXT;
  v_exp TIMESTAMPTZ := NOW() + INTERVAL '60 seconds';
  v_calc RECORD;
  v_stamps INT;
  v_details JSONB;
BEGIN
  IF public.walaa_has_feature(v_biz_id, 'service_stamps') THEN
    SELECT * INTO v_calc FROM public.walaa_service_stamps(v_biz_id, p_services);
    IF COALESCE(v_calc.picked, 0) = 0 THEN
      RETURN jsonb_build_object('ok', false, 'code', 'PICK_SERVICE');
    END IF;
    v_stamps := v_calc.stamps;
    v_details := v_calc.details;
  END IF;

  DELETE FROM public.stamp_qr_tokens WHERE business_id = v_biz_id AND expires_at < NOW() - INTERVAL '5 minutes';

  v_token := encode(extensions.gen_random_bytes(16), 'hex');
  INSERT INTO public.stamp_qr_tokens (token, business_id, created_by, expires_at, stamps, details)
  VALUES (v_token, v_biz_id, v_uid, v_exp, v_stamps, v_details);

  RETURN jsonb_build_object('ok', true, 'token', v_token, 'expiresAt', v_exp, 'stamps', v_stamps);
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
  v_card RECORD;
  v_prog RECORD;
  v_biz RECORD;
  v_member_id UUID;
  v_last_stamp_at TIMESTAMPTZ;
  v_service_mode BOOLEAN;
  v_delta INT := 1;
  v_new_stamps INT;
  v_new_rewards INT;
  v_unlocked BOOLEAN := FALSE;
  v_gift TEXT;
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

  v_service_mode := public.walaa_has_feature(v_card.business_id, 'service_stamps');
  v_new_rewards := v_card.rewards_available;
  IF v_service_mode THEN
    v_delta := COALESCE(v_tok.stamps, 1);
    v_new_stamps := v_card.current_stamps + v_delta;
    v_gift := public.walaa_gift_reached(v_card.business_id, v_card.current_stamps, v_new_stamps);
    v_unlocked := v_gift IS NOT NULL;
  ELSE
    v_new_stamps := v_card.current_stamps + 1;
    IF v_new_stamps >= COALESCE(v_prog.stamps_required, 5) THEN
      v_new_stamps := 0;
      v_new_rewards := v_new_rewards + 1;
      v_unlocked := TRUE;
    END IF;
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
    INSERT INTO public.stamp_transactions (business_id, card_id, membership_id, performed_by_member_id, type, delta, stamps_after, rewards_after, details)
    VALUES (v_card.business_id, v_card.id, v_card.membership_id, v_member_id, 'stamp_add', v_delta, v_new_stamps, v_new_rewards,
            CASE WHEN v_service_mode THEN v_tok.details END);
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'currentStamps', v_new_stamps,
    'rewardsAvailable', v_new_rewards,
    'rewardUnlocked', v_unlocked,
    'delta', v_delta,
    'gift', v_gift
  );
END;
$$;

-- A gift from the list, paid with stamps
CREATE OR REPLACE FUNCTION public.owner_redeem_gift(p_card_id UUID, p_gift_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz_id UUID := public.walaa_require('redeem');
  v_member_id UUID := public.walaa_current_member(v_biz_id);
  v_card RECORD;
  v_gift RECORD;
  v_left INT;
BEGIN
  SELECT * INTO v_gift FROM public.shop_gifts WHERE id = p_gift_id AND business_id = v_biz_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'GIFT_NOT_FOUND');
  END IF;
  SELECT * INTO v_card FROM public.loyalty_cards WHERE id = p_card_id AND business_id = v_biz_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CARD_NOT_FOUND');
  END IF;
  IF v_card.current_stamps < v_gift.cost_stamps THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_ENOUGH_STAMPS', 'current_stamps', v_card.current_stamps);
  END IF;

  v_left := v_card.current_stamps - v_gift.cost_stamps;
  UPDATE public.loyalty_cards
  SET current_stamps = v_left, total_rewards_redeemed = total_rewards_redeemed + 1, updated_at = NOW()
  WHERE id = v_card.id;

  IF v_member_id IS NOT NULL THEN
    INSERT INTO public.stamp_transactions (business_id, card_id, membership_id, performed_by_member_id, type, delta, stamps_after, rewards_after, details)
    VALUES (v_biz_id, v_card.id, v_card.membership_id, v_member_id, 'reward_redeem', -v_gift.cost_stamps, v_left,
            v_card.rewards_available,
            jsonb_build_object('gift', jsonb_build_object('id', v_gift.id, 'title', v_gift.title, 'cost', v_gift.cost_stamps)));
  END IF;

  RETURN jsonb_build_object('ok', true, 'current_stamps', v_left, 'rewards_available', v_card.rewards_available);
END;
$$;

-- Push after a stamp: by visit as before; by service shows what was earned
CREATE OR REPLACE FUNCTION public.walaa_queue_stamp_push()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_mem RECORD;
  v_biz RECORD;
  v_prog RECORD;
  v_token TEXT;
  v_gift BOOLEAN;
  v_service_mode BOOLEAN;
  v_gift_title TEXT;
  v_body_ar TEXT;
  v_body_en TEXT;
BEGIN
  IF NEW.type <> 'stamp_add' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_mem FROM public.business_memberships WHERE id = NEW.membership_id;
  IF NOT FOUND OR NOT v_mem.notifications_enabled THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.push_subscriptions WHERE customer_id = v_mem.customer_id AND is_active) THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_biz FROM public.businesses WHERE id = NEW.business_id;
  SELECT lc.qr_token, lp.stamps_required, lp.reward_title, lp.reward_title_ar
  INTO v_prog
  FROM public.loyalty_cards lc
  JOIN public.loyalty_programs lp ON lp.id = lc.program_id
  WHERE lc.id = NEW.card_id;
  v_token := v_prog.qr_token;

  v_service_mode := NEW.details ? 'services' OR public.walaa_has_feature(NEW.business_id, 'service_stamps');
  IF v_service_mode THEN
    v_gift_title := public.walaa_gift_reached(NEW.business_id, NEW.stamps_after - NEW.delta, NEW.stamps_after);
    v_gift := v_gift_title IS NOT NULL;
    IF NOT v_gift AND NEW.delta <= 0 THEN
      RETURN NEW;  -- a service that earns no stamps: nothing to tell
    END IF;
    IF v_gift THEN
      v_body_ar := '🎁 رصيدك ' || NEW.stamps_after || ' ختم — تقدر تاخد ' || v_gift_title || ' في زيارتك الجاية';
      v_body_en := '🎁 You have ' || NEW.stamps_after || ' stamps — you can get ' || v_gift_title || ' on your next visit';
    ELSE
      v_body_ar := '✓ +' || NEW.delta || ' ختم — رصيدك ' || NEW.stamps_after;
      v_body_en := '✓ +' || NEW.delta || ' stamps — your balance is ' || NEW.stamps_after;
    END IF;
  ELSE
    v_gift := NEW.stamps_after = 0 AND NEW.rewards_after > 0;
    v_body_ar := CASE WHEN v_gift
      THEN '🎁 هديتك جاهزة: ' || COALESCE(v_prog.reward_title_ar, v_prog.reward_title) || ' — اطلبها في زيارتك الجاية'
      ELSE '✓ تم إضافة ختم — ' || NEW.stamps_after || ' من ' || v_prog.stamps_required END;
    v_body_en := CASE WHEN v_gift
      THEN '🎁 Your gift is ready: ' || v_prog.reward_title || ' — ask for it on your next visit'
      ELSE '✓ Stamp added — ' || NEW.stamps_after || ' of ' || v_prog.stamps_required END;
  END IF;

  INSERT INTO public.notification_logs (business_id, membership_id, customer_id, channel, kind, status, title, body, title_en, body_en, url)
  VALUES (
    NEW.business_id, NEW.membership_id, v_mem.customer_id, 'web_push',
    CASE WHEN v_gift THEN 'reward_unlocked' ELSE 'stamp_added' END,
    'queued',
    COALESCE(v_biz.name_ar, v_biz.name),
    v_body_ar,
    v_biz.name,
    v_body_en,
    '/card/' || v_biz.slug || '?t=' || v_token
  );
  RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------------------
-- 6. Public shop page and card: menu, gifts, mode
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.walaa_public_extras(p_biz UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_f JSONB := public.walaa_features(p_biz);
  v_cat JSONB;
  v_menu BOOLEAN := COALESCE((v_f->>'menu')::BOOLEAN, FALSE);
  v_service BOOLEAN := COALESCE((v_f->>'service_stamps')::BOOLEAN, FALSE);
BEGIN
  IF NOT (v_menu OR v_service) THEN
    RETURN jsonb_build_object('stampMode', 'visit', 'menu', '[]'::jsonb, 'gifts', '[]'::jsonb);
  END IF;
  v_cat := public.walaa_catalog_json(p_biz, TRUE);
  RETURN jsonb_build_object(
    'stampMode', CASE WHEN v_service THEN 'service' ELSE 'visit' END,
    'menu', CASE WHEN v_menu THEN v_cat->'services' ELSE '[]'::jsonb END,
    'gifts', CASE WHEN v_service THEN v_cat->'gifts' ELSE '[]'::jsonb END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.public_get_shop(p_slug TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz RECORD;
  v_prog RECORD;
BEGIN
  SELECT id, slug, category, name, name_ar, address, address_ar, card_theme
  INTO v_biz
  FROM public.businesses
  WHERE slug = trim(p_slug)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  END IF;

  SELECT stamps_required, reward_title, reward_title_ar
  INTO v_prog
  FROM public.loyalty_programs
  WHERE business_id = v_biz.id AND is_active = true
  LIMIT 1;

  RETURN jsonb_build_object(
    'ok', true,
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
    ) || public.walaa_public_extras(v_biz.id)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.public_get_card_by_token(p_qr_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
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
      'stampCode', v_card.stamp_code,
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
    ) || public.walaa_public_extras(v_biz.id)
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 7. Admin: plans
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_plans()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  RETURN jsonb_build_object(
    'plans', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', pl.id, 'name', pl.name, 'nameAr', pl.name_ar, 'priceEgp', pl.price_egp,
               'features', (SELECT jsonb_object_agg(k, COALESCE((pl.features->>k)::BOOLEAN, FALSE))
                            FROM jsonb_object_keys(public.walaa_feature_defaults()) k),
               'shops', (SELECT COUNT(*) FROM public.owner_profiles op WHERE op.plan_id = pl.id AND op.role = 'owner'))
             ORDER BY pl.sort, pl.created_at)
      FROM public.plans pl), '[]'::jsonb),
    'featureKeys', (SELECT jsonb_agg(k) FROM jsonb_object_keys(public.walaa_feature_defaults()) k)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_save_plan(
  p_id TEXT,
  p_name TEXT,
  p_name_ar TEXT,
  p_features JSONB,
  p_price NUMERIC DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_id TEXT := lower(trim(p_id));
  v_features JSONB;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF v_id !~ '^[a-z0-9_-]{2,20}$' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ID');
  END IF;
  IF NULLIF(trim(p_name), '') IS NULL OR NULLIF(trim(p_name_ar), '') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NAME_REQUIRED');
  END IF;
  SELECT jsonb_object_agg(k, COALESCE((p_features->>k)::BOOLEAN, FALSE))
  INTO v_features
  FROM jsonb_object_keys(public.walaa_feature_defaults()) k;

  INSERT INTO public.plans (id, name, name_ar, features, price_egp, sort)
  VALUES (v_id, LEFT(trim(p_name), 40), LEFT(trim(p_name_ar), 40), v_features,
          CASE WHEN p_price >= 0 THEN p_price END,
          COALESCE((SELECT MAX(sort) + 1 FROM public.plans), 1))
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name, name_ar = EXCLUDED.name_ar, features = EXCLUDED.features,
    price_egp = EXCLUDED.price_egp, updated_at = NOW();
  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_delete_plan(p_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF EXISTS (SELECT 1 FROM public.owner_profiles WHERE plan_id = p_id) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'PLAN_IN_USE');
  END IF;
  IF (SELECT COUNT(*) FROM public.plans) <= 1 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'LAST_PLAN');
  END IF;
  DELETE FROM public.plans WHERE id = p_id;
  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_owner_plan(p_owner_id UUID, p_plan_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.plans WHERE id = p_plan_id) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'PLAN_NOT_FOUND');
  END IF;
  UPDATE public.owner_profiles SET plan_id = p_plan_id, updated_at = NOW() WHERE id = p_owner_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'OWNER_NOT_FOUND');
  END IF;
  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_roster()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  RETURN (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'ownerId', op.id,
      'businessId', op.business_id,
      'ownerName', COALESCE(op.full_name, op.shop_name, op.email),
      'shopName', COALESCE(b.name_ar, b.name, op.shop_name),
      'category', COALESCE(b.category, op.category, 'barbershop'),
      'email', op.email,
      'phoneWa', op.phone_wa,
      'role', op.role,
      'accessExpiresAt', op.access_expires_at,
      'createdAt', op.created_at,
      'planId', op.plan_id,
      'clientCount', (SELECT COUNT(*) FROM public.loyalty_cards lc WHERE lc.business_id = op.business_id)
    ) ORDER BY op.created_at DESC), '[]'::jsonb)
    FROM public.owner_profiles op
    LEFT JOIN public.businesses b ON b.id = op.business_id
    WHERE op.role = 'owner'
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 8. Existing functions that now respect the plan's features
-- ------------------------------------------------------------------------------


-- Staff accounts stop working when the plan or the owner turns staff off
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
         AND public.walaa_has_feature(m.business_id, 'staff')
  FROM public.business_members m
  WHERE m.user_id = auth.uid() AND m.role = 'staff'
    AND NOT EXISTS (SELECT 1 FROM public.owner_profiles op WHERE op.id = auth.uid())
  LIMIT 1;
$$;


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
  IF NOT public.walaa_has_feature(v_biz, 'staff') THEN
    RAISE EXCEPTION 'FEATURE_OFF';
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
  IF NOT public.walaa_has_feature(v_biz_id, 'reminders') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'FEATURE_OFF');
  END IF;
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


-- Activity shows which services / gift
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
             'details', st.details,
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
  v_service BOOLEAN;
BEGIN
  v_biz := public.walaa_require('view_reports', 'send_reminders');
  v_week_start := v_today_start - INTERVAL '7 days';
  SELECT stamps_required INTO v_required FROM public.loyalty_programs
  WHERE business_id = v_biz AND is_active ORDER BY created_at DESC LIMIT 1;
  -- By service: "almost" = within 2 stamps of the cheapest gift
  v_service := public.walaa_has_feature(v_biz, 'service_stamps');
  IF v_service THEN
    SELECT MIN(cost_stamps) INTO v_required FROM public.shop_gifts WHERE business_id = v_biz;
  END IF;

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
      AND ((NOT v_service AND lc.current_stamps = v_required - 1 AND v_required > 1)
           OR (v_service AND lc.current_stamps < v_required AND lc.current_stamps >= v_required - 2))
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


-- Workspace also returns the plan, features and the services / gifts list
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


-- Automatic reminders need the reminders feature
CREATE OR REPLACE FUNCTION public.push_enqueue_due_reminders(p_ignore_hour boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_hour INT := EXTRACT(HOUR FROM (NOW() AT TIME ZONE 'Africa/Cairo'))::INT;
  v_count INT;
BEGIN
  WITH due AS (
    SELECT bm.id AS membership_id, bm.customer_id, b.id AS business_id, b.slug,
           b.name, COALESCE(b.name_ar, b.name) AS name_ar,
           b.reminder_message, b.reminder_message_ar,
           COALESCE(bm.last_visit_at, bm.created_at) AS visit_at,
           lc.qr_token
    FROM public.businesses b
    JOIN public.business_memberships bm ON bm.business_id = b.id
    JOIN public.loyalty_cards lc ON lc.membership_id = bm.id
    JOIN public.owner_profiles op ON op.business_id = b.id AND op.role = 'owner'
    WHERE b.reminders_enabled
      AND public.walaa_has_feature(b.id, 'reminders')
      AND (p_ignore_hour OR b.reminder_hour = v_hour)
      AND op.access_expires_at > NOW()
      AND bm.notifications_enabled
      AND COALESCE(bm.last_visit_at, bm.created_at) <= NOW() - make_interval(days => b.inactivity_days)
      AND (bm.inactivity_reminder_sent_for_visit_at IS NULL
           OR bm.inactivity_reminder_sent_for_visit_at < COALESCE(bm.last_visit_at, bm.created_at))
      AND (bm.last_reminder_sent_at IS NULL
           OR bm.last_reminder_sent_at < NOW() - make_interval(days => b.min_days_between_reminders))
      AND EXISTS (SELECT 1 FROM public.push_subscriptions ps WHERE ps.customer_id = bm.customer_id AND ps.is_active)
    FOR UPDATE OF bm SKIP LOCKED
  ),
  marked AS (
    UPDATE public.business_memberships bm
    SET last_reminder_sent_at = NOW(),
        inactivity_reminder_sent_for_visit_at = due.visit_at,
        updated_at = bm.updated_at
    FROM due
    WHERE bm.id = due.membership_id
    RETURNING due.*
  ),
  ins AS (
    INSERT INTO public.notification_logs (business_id, membership_id, customer_id, channel, kind, status, title, body, title_en, body_en, url)
    SELECT business_id, membership_id, customer_id, 'web_push', 'inactivity_reminder', 'queued',
           name_ar, replace(reminder_message_ar, '{shop}', name_ar),
           name, replace(reminder_message, '{shop}', name),
           '/card/' || slug || '?t=' || qr_token
    FROM marked
    RETURNING 1
  )
  SELECT COUNT(*) INTO v_count FROM ins;
  RETURN v_count;
END;
$function$;

-- ------------------------------------------------------------------------------
-- 9. Grants
-- ------------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.walaa_feature_defaults() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_plan_features(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_features(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_has_feature(UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_owner_switches(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_catalog_json(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_service_stamps(UUID, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_gift_reached(UUID, INT, INT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_public_extras(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_queue_stamp_push() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.owner_set_feature(TEXT, BOOLEAN) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owner_save_catalog(JSONB, JSONB) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owner_issue_stamp(UUID, BOOLEAN, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owner_create_stamp_token(JSONB) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owner_redeem_gift(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_set_feature(TEXT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_save_catalog(JSONB, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_issue_stamp(UUID, BOOLEAN, TEXT, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_create_stamp_token(JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_redeem_gift(UUID, UUID) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.admin_list_plans() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_save_plan(TEXT, TEXT, TEXT, JSONB, NUMERIC) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_delete_plan(TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_set_owner_plan(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_plans() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_save_plan(TEXT, TEXT, TEXT, JSONB, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_plan(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_owner_plan(UUID, TEXT) TO authenticated;

COMMIT;
