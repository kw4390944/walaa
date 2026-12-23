-- The control room: real payments, one page per shop, follow-up, per-shop features,
-- action log, set-password links and two-step sign-in for the admin.
-- Safe to run more than once. The admin page that is live today keeps working after it.
BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Who is the admin
-- ------------------------------------------------------------------------------
-- Once the admin has added an authenticator app, a password alone is not enough: the
-- session must have passed the 6-digit code (aal2). With no app added nothing changes.
CREATE OR REPLACE FUNCTION public.walaa_admin_state()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_has BOOLEAN := FALSE;
  v_aal TEXT;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (SELECT 1 FROM public.owner_profiles WHERE id = v_uid AND role = 'admin') THEN
    RETURN jsonb_build_object('admin', false, 'needsCode', false, 'twoStep', false);
  END IF;
  IF to_regclass('auth.mfa_factors') IS NOT NULL THEN
    SELECT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = v_uid AND f.status::text = 'verified') INTO v_has;
  END IF;
  v_aal := COALESCE(NULLIF(current_setting('request.jwt.claims', true), ''), '{}')::jsonb->>'aal';
  RETURN jsonb_build_object('admin', true, 'twoStep', v_has,
                            'needsCode', v_has AND COALESCE(v_aal, 'aal1') <> 'aal2');
END;
$$;
REVOKE EXECUTE ON FUNCTION public.walaa_admin_state() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  s JSONB;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;
  s := public.walaa_admin_state();
  RETURN (s->>'admin')::BOOLEAN AND NOT (s->>'needsCode')::BOOLEAN;
END;
$$;

-- If this database could not read the list of authenticator apps, every admin call would
-- fail later. Better to stop here than to lock the admin out.
DO $$
BEGIN
  IF to_regclass('auth.mfa_factors') IS NOT NULL
     AND NOT has_table_privilege(current_user, 'auth.mfa_factors', 'SELECT') THEN
    RAISE EXCEPTION 'Cannot read auth.mfa_factors: two-step sign-in cannot be checked';
  END IF;
END $$;

-- What the admin screen needs to decide between sign-in, code and control room
CREATE OR REPLACE FUNCTION public.admin_me()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$ SELECT public.walaa_admin_state(); $$;

CREATE OR REPLACE FUNCTION public.walaa_admin_only()
RETURNS VOID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.walaa_admin_only() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.walaa_cairo_day(p_at TIMESTAMPTZ DEFAULT NOW())
RETURNS DATE
LANGUAGE sql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $$ SELECT (p_at AT TIME ZONE 'Africa/Cairo')::date; $$;

-- ------------------------------------------------------------------------------
-- 2. Tables
-- ------------------------------------------------------------------------------
-- Suspended = access_expires_at is in the past (so every existing check already says
-- "not active") and the time that was left is kept here until the shop is resumed.
ALTER TABLE public.owner_profiles
  ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS suspended_seconds BIGINT CHECK (suspended_seconds >= 0),
  ADD COLUMN IF NOT EXISTS feature_overrides JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Rows made by the old one-tap button always said InstaPay and the same amount, so
-- everything starts as not verified; only the new two-step renewal writes verified rows.
ALTER TABLE public.access_grants
  ADD COLUMN IF NOT EXISTS verified BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'free', 'owed')),
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS before_state JSONB,
  ADD COLUMN IF NOT EXISTS undone_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS request_id UUID;
CREATE UNIQUE INDEX IF NOT EXISTS access_grants_request_idx ON public.access_grants (request_id) WHERE request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS access_grants_paid_idx ON public.access_grants (paid_at DESC);
CREATE INDEX IF NOT EXISTS access_grants_business_idx ON public.access_grants (business_id);

CREATE TABLE IF NOT EXISTS public.payment_receipts (
  grant_id UUID PRIMARY KEY REFERENCES public.access_grants(id) ON DELETE CASCADE,
  image TEXT NOT NULL CHECK (length(image) <= 240000 AND image ~ '^data:image/(jpeg|png|webp);base64,'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Everybody to follow up: people who asked on WhatsApp, and every shop that signed up
CREATE TABLE IF NOT EXISTS public.crm_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID UNIQUE REFERENCES public.owner_profiles(id) ON DELETE SET NULL,
  name TEXT CHECK (length(name) <= 60),
  shop_name TEXT CHECK (length(shop_name) <= 80),
  phone TEXT CHECK (length(phone) <= 24),
  stage TEXT NOT NULL DEFAULT 'new' CHECK (stage IN ('new', 'contacted', 'waiting', 'subscribed', 'not_interested')),
  source TEXT NOT NULL DEFAULT 'whatsapp' CHECK (source IN ('whatsapp', 'signup', 'added', 'other')),
  follow_up_on DATE,
  snoozed_until DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.crm_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id UUID NOT NULL REFERENCES public.crm_contacts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'note' CHECK (kind IN ('note', 'call', 'whatsapp')),
  body TEXT CHECK (length(body) <= 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS crm_notes_contact_idx ON public.crm_notes (contact_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.admin_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  admin_id UUID,
  action TEXT NOT NULL,
  owner_id UUID REFERENCES public.owner_profiles(id) ON DELETE SET NULL,
  subject TEXT,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS admin_log_at_idx ON public.admin_log (at DESC);
CREATE INDEX IF NOT EXISTS admin_log_owner_idx ON public.admin_log (owner_id, at DESC);

-- One-time links for choosing a password. Only a fingerprint of the link is stored.
CREATE TABLE IF NOT EXISTS public.owner_invites (
  token_hash TEXT PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES public.owner_profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS owner_invites_owner_idx ON public.owner_invites (owner_id);

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['payment_receipts', 'crm_contacts', 'crm_notes', 'admin_log', 'owner_invites'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
  END LOOP;
END $$;

-- ------------------------------------------------------------------------------
-- 3. Helpers (not callable from the app)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.walaa_admin_log(p_action TEXT, p_owner UUID DEFAULT NULL, p_detail JSONB DEFAULT '{}'::jsonb, p_subject TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  INSERT INTO public.admin_log (admin_id, action, owner_id, subject, detail)
  VALUES (auth.uid(), p_action, p_owner,
          COALESCE(p_subject, (SELECT COALESCE(b.name_ar, b.name, op.shop_name)
                               FROM public.owner_profiles op LEFT JOIN public.businesses b ON b.id = op.business_id
                               WHERE op.id = p_owner)),
          COALESCE(p_detail, '{}'::jsonb));
$$;

CREATE OR REPLACE FUNCTION public.walaa_phone_key(p_phone TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT CASE WHEN length(d) >= 10 THEN right(d, 10) END
  FROM (SELECT regexp_replace(translate(COALESCE(p_phone, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789'), '\D', '', 'g') AS d) x;
$$;

-- Every shop has a follow-up row. A lead who later signs up with the same number becomes that shop's row.
CREATE OR REPLACE FUNCTION public.walaa_crm_sync()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  UPDATE public.crm_contacts c SET owner_id = m.owner_id, updated_at = NOW()
  FROM (
    SELECT DISTINCT ON (op.id) op.id AS owner_id, l.id AS contact_id
    FROM public.owner_profiles op
    JOIN public.crm_contacts l ON l.owner_id IS NULL AND public.walaa_phone_key(l.phone) = public.walaa_phone_key(op.phone_wa)
    WHERE op.role = 'owner' AND NOT EXISTS (SELECT 1 FROM public.crm_contacts x WHERE x.owner_id = op.id)
      AND NOT EXISTS (SELECT 1 FROM public.owner_profiles op2
                      WHERE op2.role = 'owner' AND op2.id < op.id
                        AND public.walaa_phone_key(op2.phone_wa) = public.walaa_phone_key(op.phone_wa)
                        AND NOT EXISTS (SELECT 1 FROM public.crm_contacts x WHERE x.owner_id = op2.id))
    ORDER BY op.id, l.created_at
  ) m
  WHERE c.id = m.contact_id;

  INSERT INTO public.crm_contacts (owner_id, name, shop_name, phone, stage, source, created_at)
  SELECT op.id, LEFT(op.full_name, 60), LEFT(op.shop_name, 80), LEFT(op.phone_wa, 24),
         CASE WHEN op.access_expires_at IS NOT NULL OR op.suspended_at IS NOT NULL
                OR EXISTS (SELECT 1 FROM public.access_grants g WHERE g.owner_id = op.id AND g.undone_at IS NULL)
              THEN 'subscribed' ELSE 'new' END,
         'signup', op.created_at
  FROM public.owner_profiles op
  WHERE op.role = 'owner' AND NOT EXISTS (SELECT 1 FROM public.crm_contacts x WHERE x.owner_id = op.id)
  ON CONFLICT (owner_id) DO NOTHING;
END;
$$;

-- Per-shop switches win over what the offer includes
CREATE OR REPLACE FUNCTION public.walaa_plan_features(p_biz UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT jsonb_object_agg(k,
           COALESCE(x.is_admin, FALSE)
           OR COALESCE((x.overrides->>k)::BOOLEAN, (x.features->>k)::BOOLEAN, FALSE))
  FROM jsonb_object_keys(public.walaa_feature_defaults()) AS k
  LEFT JOIN LATERAL (
    SELECT op.role = 'admin' AS is_admin, pl.features, op.feature_overrides AS overrides
    FROM public.owner_profiles op
    LEFT JOIN public.plans pl ON pl.id = op.plan_id
    WHERE op.business_id = p_biz
    ORDER BY (op.role = 'admin') DESC, op.created_at
    LIMIT 1
  ) x ON TRUE;
$$;

-- One shop as the control room sees it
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

CREATE OR REPLACE FUNCTION public.walaa_payment_json(g public.access_grants)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT jsonb_build_object(
    'id', g.id, 'ownerId', g.owner_id,
    'shopName', COALESCE(b.name_ar, b.name, g.shop_name, g.owner_email),
    'ownerName', op.full_name, 'phoneWa', op.phone_wa,
    'status', g.status, 'verified', g.verified, 'amount', g.amount_egp, 'method', g.payment_method,
    'ref', NULLIF(g.payment_ref, ''), 'days', g.duration_days,
    'grantedAt', g.granted_at, 'expiresAt', g.expires_at, 'paidAt', g.paid_at, 'undoneAt', g.undone_at,
    'hasReceipt', EXISTS (SELECT 1 FROM public.payment_receipts r WHERE r.grant_id = g.id))
  FROM (SELECT 1) one
  LEFT JOIN public.owner_profiles op ON op.id = g.owner_id
  LEFT JOIN public.businesses b ON b.id = COALESCE(g.business_id, op.business_id);
$$;

-- Adds time to a shop and writes the ledger row. A suspended shop starts again with what it had left.
CREATE OR REPLACE FUNCTION public.walaa_extend_access(
  p_owner_id UUID, p_months INT, p_days INT, p_status TEXT, p_method TEXT, p_amount NUMERIC,
  p_ref TEXT, p_verified BOOLEAN, p_request_id UUID DEFAULT NULL)
RETURNS public.access_grants
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  o public.owner_profiles;
  g public.access_grants;
  v_base TIMESTAMPTZ;
  v_end TIMESTAMPTZ;
BEGIN
  SELECT * INTO o FROM public.owner_profiles WHERE id = p_owner_id AND role = 'owner' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'OWNER_NOT_FOUND'; END IF;
  IF COALESCE(p_months, 0) NOT BETWEEN 0 AND 60 OR COALESCE(p_days, 0) NOT BETWEEN 0 AND 3660
     OR COALESCE(p_months, 0) + COALESCE(p_days, 0) < 1 THEN
    RAISE EXCEPTION 'INVALID_DURATION';
  END IF;

  v_base := CASE
    WHEN o.access_expires_at > NOW() THEN o.access_expires_at
    WHEN o.suspended_at IS NOT NULL THEN NOW() + make_interval(secs => COALESCE(o.suspended_seconds, 0))
    ELSE NOW() END;
  v_end := v_base + make_interval(months => COALESCE(p_months, 0), days => COALESCE(p_days, 0));

  UPDATE public.owner_profiles
  SET access_expires_at = v_end, suspended_at = NULL, suspended_seconds = NULL, updated_at = NOW()
  WHERE id = o.id;

  INSERT INTO public.access_grants
    (owner_id, business_id, owner_email, shop_name, payment_method, payment_ref, amount_egp, duration_days,
     granted_by, expires_at, verified, status, paid_at, before_state, request_id)
  VALUES
    (o.id, o.business_id, COALESCE(o.email, ''), o.shop_name, p_method, LEFT(TRIM(COALESCE(p_ref, '')), 60), p_amount,
     GREATEST(1, ROUND(EXTRACT(EPOCH FROM v_end - v_base) / 86400))::INT,
     auth.uid(), v_end, p_verified, p_status, CASE WHEN p_status = 'paid' THEN NOW() END,
     jsonb_build_object('expiresAt', o.access_expires_at, 'suspendedAt', o.suspended_at, 'suspendedSeconds', o.suspended_seconds),
     p_request_id)
  RETURNING * INTO g;

  PERFORM public.walaa_crm_sync();
  UPDATE public.crm_contacts SET stage = 'subscribed', snoozed_until = NULL, updated_at = NOW() WHERE owner_id = o.id;
  RETURN g;
END;
$$;

-- ------------------------------------------------------------------------------
-- 4. Reading
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_get_roster()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  PERFORM public.walaa_admin_only();
  PERFORM public.walaa_crm_sync();
  RETURN (SELECT COALESCE(jsonb_agg(public.walaa_admin_shop_row(op) ORDER BY op.created_at DESC), '[]'::jsonb)
          FROM public.owner_profiles op WHERE op.role = 'owner');
END;
$$;

CREATE OR REPLACE FUNCTION public.walaa_contacts_json(p_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', c.id, 'ownerId', c.owner_id,
    'name', COALESCE(op.full_name, c.name),
    'shopName', COALESCE(b.name_ar, b.name, c.shop_name),
    'phone', COALESCE(op.phone_wa, c.phone),
    'stage', c.stage, 'source', c.source, 'followUpOn', c.follow_up_on, 'snoozedUntil', c.snoozed_until,
    'createdAt', c.created_at,
    'lastNote', n.body, 'lastNoteAt', n.created_at,
    'lastContactAt', (SELECT MAX(x.created_at) FROM public.crm_notes x WHERE x.contact_id = c.id AND x.kind <> 'note'))
    ORDER BY c.follow_up_on NULLS LAST, c.created_at DESC), '[]'::jsonb)
  FROM public.crm_contacts c
  LEFT JOIN public.owner_profiles op ON op.id = c.owner_id
  LEFT JOIN public.businesses b ON b.id = op.business_id
  LEFT JOIN LATERAL (SELECT nn.body, nn.created_at FROM public.crm_notes nn
                     WHERE nn.contact_id = c.id AND nn.body IS NOT NULL ORDER BY nn.created_at DESC LIMIT 1) n ON TRUE
  WHERE p_id IS NULL OR c.id = p_id;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_contacts()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  PERFORM public.walaa_admin_only();
  PERFORM public.walaa_crm_sync();
  RETURN public.walaa_contacts_json();
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_home()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_month DATE := date_trunc('month', public.walaa_cairo_day())::date;
BEGIN
  PERFORM public.walaa_admin_only();
  RETURN jsonb_build_object(
    'shops', public.admin_get_roster(),
    'leads', (SELECT COALESCE(jsonb_agg(x), '[]'::jsonb) FROM jsonb_array_elements(public.walaa_contacts_json()) x
              WHERE x->>'ownerId' IS NULL AND (x->>'followUpOn')::date <= public.walaa_cairo_day()),
    'money', (SELECT jsonb_build_object(
        'month', COALESCE(SUM(g.amount_egp) FILTER (WHERE g.verified AND g.status = 'paid' AND public.walaa_cairo_day(g.paid_at) >= v_month), 0),
        'payments', COUNT(*) FILTER (WHERE g.verified AND g.status = 'paid' AND public.walaa_cairo_day(g.paid_at) >= v_month),
        'lastMonth', COALESCE(SUM(g.amount_egp) FILTER (WHERE g.verified AND g.status = 'paid'
              AND public.walaa_cairo_day(g.paid_at) >= (v_month - INTERVAL '1 month') AND public.walaa_cairo_day(g.paid_at) < v_month), 0),
        'owed', COALESCE(SUM(g.amount_egp) FILTER (WHERE g.verified AND g.status = 'owed'), 0),
        'unverified', COUNT(*) FILTER (WHERE NOT g.verified))
      FROM public.access_grants g WHERE g.undone_at IS NULL),
    'visitorsToday', NULL);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_shop(p_owner_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  op public.owner_profiles;
  v_contact UUID;
BEGIN
  PERFORM public.walaa_admin_only();
  PERFORM public.walaa_crm_sync();
  SELECT * INTO op FROM public.owner_profiles WHERE id = p_owner_id AND role = 'owner';
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'OWNER_NOT_FOUND'); END IF;
  SELECT id INTO v_contact FROM public.crm_contacts WHERE owner_id = op.id;

  RETURN jsonb_build_object(
    'ok', true,
    'shop', public.walaa_admin_shop_row(op),
    'staffCount', (SELECT COUNT(*) FROM public.business_members m WHERE m.business_id = op.business_id AND m.role = 'staff' AND m.is_active),
    'lastLoginAt', (SELECT (to_jsonb(u)->>'last_sign_in_at')::timestamptz FROM auth.users u WHERE u.id = op.id),
    'payments', (SELECT COALESCE(jsonb_agg(public.walaa_payment_json(g) ORDER BY g.granted_at DESC), '[]'::jsonb)
                 FROM public.access_grants g WHERE g.owner_id = op.id),
    'undoId', (SELECT g.id FROM public.access_grants g WHERE g.owner_id = op.id AND g.undone_at IS NULL
               ORDER BY g.granted_at DESC LIMIT 1),
    'timeline', (SELECT COALESCE(jsonb_agg(to_jsonb(e) ORDER BY e.at DESC), '[]'::jsonb) FROM (
        SELECT * FROM (
          SELECT n.id, n.created_at AS at, n.kind AS type, n.body AS text, '{}'::jsonb AS detail
          FROM public.crm_notes n WHERE n.contact_id = v_contact
          UNION ALL
          SELECT l.id, l.at, l.action, NULL, l.detail FROM public.admin_log l
          WHERE l.owner_id = op.id AND l.action NOT IN ('note', 'contact')
          UNION ALL
          -- Renewals from before the log existed
          SELECT g.id, g.granted_at, 'renew', NULL, jsonb_build_object('days', g.duration_days, 'expiresAt', g.expires_at, 'unverified', NOT g.verified)
          FROM public.access_grants g
          WHERE g.owner_id = op.id AND NOT EXISTS (SELECT 1 FROM public.admin_log l WHERE l.detail->>'grantId' = g.id::text)
          UNION ALL
          SELECT op.id, op.created_at, 'signup', NULL, '{}'::jsonb
        ) z ORDER BY z.at DESC LIMIT 200) e)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_money()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  PERFORM public.walaa_admin_only();
  RETURN jsonb_build_object(
    'payments', (SELECT COALESCE(jsonb_agg(public.walaa_payment_json(g) ORDER BY COALESCE(g.paid_at, g.granted_at) DESC), '[]'::jsonb)
                 FROM (SELECT * FROM public.access_grants ORDER BY granted_at DESC LIMIT 2000) g),
    'months', (SELECT jsonb_agg(jsonb_build_object('month', to_char(m.d, 'YYYY-MM'),
                 'total', COALESCE((SELECT SUM(g.amount_egp) FROM public.access_grants g
                                    WHERE g.undone_at IS NULL AND g.verified AND g.status = 'paid'
                                      AND date_trunc('month', public.walaa_cairo_day(g.paid_at)) = m.d), 0)) ORDER BY m.d)
               FROM generate_series(date_trunc('month', public.walaa_cairo_day()::timestamp) - INTERVAL '5 months',
                                    date_trunc('month', public.walaa_cairo_day()::timestamp), INTERVAL '1 month') AS m(d)),
    'renewals', (SELECT COALESCE(jsonb_agg(public.walaa_admin_shop_row(op) ORDER BY op.access_expires_at), '[]'::jsonb)
                 FROM public.owner_profiles op
                 WHERE op.role = 'owner' AND op.access_expires_at BETWEEN NOW() AND NOW() + INTERVAL '14 days'));
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_receipt(p_grant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  PERFORM public.walaa_admin_only();
  RETURN (SELECT jsonb_build_object('image', r.image) FROM public.payment_receipts r WHERE r.grant_id = p_grant_id);
END;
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
    'lastPushAt', (SELECT MAX(sent_at) FROM public.notification_logs WHERE channel = 'web_push' AND status = 'sent'),
    'dbBytes', pg_database_size(current_database()),
    'dbLimitBytes', 500::BIGINT * 1024 * 1024,
    'log', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', l.id, 'at', l.at, 'action', l.action, 'ownerId', l.owner_id,
                                                         'subject', l.subject, 'detail', l.detail) ORDER BY l.at DESC), '[]'::jsonb)
            FROM (SELECT * FROM public.admin_log ORDER BY at DESC LIMIT 200) l)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_resolve_error(p_id UUID, p_resolved BOOLEAN DEFAULT TRUE)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  PERFORM public.walaa_admin_only();
  UPDATE public.app_errors SET resolved_at = CASE WHEN p_resolved THEN NOW() END WHERE id = p_id;
  RETURN jsonb_build_object('ok', FOUND);
END;
$$;

-- ------------------------------------------------------------------------------
-- 5. Subscriptions and money
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.walaa_check_payment(p_status TEXT, p_amount NUMERIC, p_method TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT CASE
    WHEN p_status IS NULL OR p_status NOT IN ('paid', 'free', 'owed') THEN 'STATUS_REQUIRED'
    WHEN p_status <> 'free' AND (p_amount IS NULL OR p_amount <= 0 OR p_amount > 1000000) THEN 'AMOUNT_REQUIRED'
    WHEN p_status = 'paid' AND (p_method IS NULL OR p_method NOT IN ('instapay', 'vodafone_cash', 'cash', 'other')) THEN 'METHOD_REQUIRED'
  END;
$$;

CREATE OR REPLACE FUNCTION public.walaa_store_receipt(p_grant_id UUID, p_image TEXT)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  INSERT INTO public.payment_receipts (grant_id, image) SELECT p_grant_id, p_image WHERE p_image IS NOT NULL
  ON CONFLICT (grant_id) DO UPDATE SET image = EXCLUDED.image, created_at = NOW();
$$;

CREATE OR REPLACE FUNCTION public.admin_renew(
  p_owner_id UUID, p_status TEXT, p_months INT DEFAULT NULL, p_days INT DEFAULT NULL,
  p_amount NUMERIC DEFAULT NULL, p_method TEXT DEFAULT NULL, p_ref TEXT DEFAULT NULL,
  p_receipt TEXT DEFAULT NULL, p_request_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_bad TEXT := public.walaa_check_payment(p_status, p_amount, p_method);
  g public.access_grants;
BEGIN
  PERFORM public.walaa_admin_only();
  IF v_bad IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'code', v_bad); END IF;
  IF p_receipt IS NOT NULL AND (length(p_receipt) > 240000 OR p_receipt !~ '^data:image/(jpeg|png|webp);base64,') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BAD_IMAGE');
  END IF;

  -- The same tap sent twice (bad connection) must not add the time twice
  PERFORM 1 FROM public.owner_profiles WHERE id = p_owner_id FOR UPDATE;
  SELECT * INTO g FROM public.access_grants WHERE request_id = p_request_id;
  IF NOT FOUND THEN
    g := public.walaa_extend_access(p_owner_id, p_months, p_days, p_status,
           CASE p_status WHEN 'paid' THEN p_method WHEN 'free' THEN 'free' END,
           CASE WHEN p_status = 'free' THEN 0 ELSE p_amount END,
           p_ref, TRUE, p_request_id);
    PERFORM public.walaa_store_receipt(g.id, p_receipt);
    PERFORM public.walaa_admin_log('renew', p_owner_id, jsonb_build_object('grantId', g.id, 'days', g.duration_days,
      'status', g.status, 'amount', g.amount_egp, 'method', g.payment_method, 'expiresAt', g.expires_at));
  END IF;
  RETURN jsonb_build_object('ok', true, 'payment', public.walaa_payment_json(g), 'expiresAt', g.expires_at);
END;
$$;

-- Correct a payment, or mark an owed one as paid
CREATE OR REPLACE FUNCTION public.admin_fix_payment(
  p_grant_id UUID, p_status TEXT, p_amount NUMERIC DEFAULT NULL, p_method TEXT DEFAULT NULL,
  p_ref TEXT DEFAULT NULL, p_paid_on DATE DEFAULT NULL, p_receipt TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_bad TEXT := public.walaa_check_payment(p_status, p_amount, p_method);
  o public.access_grants;
  g public.access_grants;
BEGIN
  PERFORM public.walaa_admin_only();
  IF v_bad IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'code', v_bad); END IF;
  IF p_receipt IS NOT NULL AND (length(p_receipt) > 240000 OR p_receipt !~ '^data:image/(jpeg|png|webp);base64,') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BAD_IMAGE');
  END IF;
  IF p_paid_on > public.walaa_cairo_day() THEN RETURN jsonb_build_object('ok', false, 'code', 'DATE_IN_FUTURE'); END IF;
  SELECT * INTO o FROM public.access_grants WHERE id = p_grant_id AND undone_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'PAYMENT_NOT_FOUND'); END IF;

  UPDATE public.access_grants SET
    verified = TRUE, status = p_status,
    amount_egp = CASE WHEN p_status = 'free' THEN 0 ELSE p_amount END,
    payment_method = CASE p_status WHEN 'paid' THEN p_method WHEN 'free' THEN 'free' END,
    payment_ref = LEFT(TRIM(COALESCE(p_ref, '')), 60),
    paid_at = CASE WHEN p_status <> 'paid' THEN NULL
      WHEN p_paid_on = public.walaa_cairo_day() THEN NOW()
      WHEN p_paid_on IS NOT NULL THEN (p_paid_on + TIME '12:00') AT TIME ZONE 'Africa/Cairo'
      WHEN NOT o.verified THEN o.granted_at          -- an old row: the day it was given
      WHEN o.status = 'paid' THEN o.paid_at
      ELSE NOW() END
  WHERE id = o.id RETURNING * INTO g;
  PERFORM public.walaa_store_receipt(g.id, p_receipt);
  PERFORM public.walaa_admin_log(CASE WHEN o.verified AND o.status = 'owed' AND p_status = 'paid' THEN 'owed_paid' ELSE 'payment_fixed' END,
    g.owner_id, jsonb_build_object('paymentId', g.id, 'status', g.status, 'amount', g.amount_egp, 'method', g.payment_method,
      'before', jsonb_build_object('status', o.status, 'amount', o.amount_egp, 'method', o.payment_method, 'verified', o.verified)),
    COALESCE(g.shop_name, g.owner_email));
  RETURN jsonb_build_object('ok', true, 'payment', public.walaa_payment_json(g));
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_undo_renewal(p_grant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  g public.access_grants;
  o public.owner_profiles;
  v_end TIMESTAMPTZ;
  v_susp TIMESTAMPTZ;
  v_secs BIGINT;
BEGIN
  PERFORM public.walaa_admin_only();
  SELECT * INTO g FROM public.access_grants WHERE id = p_grant_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'PAYMENT_NOT_FOUND'); END IF;
  SELECT * INTO o FROM public.owner_profiles WHERE id = g.owner_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'OWNER_NOT_FOUND'); END IF;
  -- Only the newest one that still counts
  IF g.id IS DISTINCT FROM (SELECT x.id FROM public.access_grants x WHERE x.owner_id = o.id AND x.undone_at IS NULL
                            ORDER BY x.granted_at DESC LIMIT 1) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_THE_LAST');
  END IF;

  v_end := o.access_expires_at; v_susp := o.suspended_at; v_secs := o.suspended_seconds;
  IF o.suspended_at IS NOT NULL THEN
    v_secs := GREATEST(0, COALESCE(v_secs, 0) - g.duration_days * 86400);       -- suspended after this renewal
  ELSIF o.access_expires_at = g.expires_at AND g.before_state IS NOT NULL THEN   -- untouched since: exactly as before
    v_end := (g.before_state->>'expiresAt')::timestamptz;
    v_susp := (g.before_state->>'suspendedAt')::timestamptz;
    v_secs := (g.before_state->>'suspendedSeconds')::bigint;
  ELSIF o.access_expires_at IS NOT NULL THEN
    v_end := o.access_expires_at - make_interval(days => g.duration_days);
  END IF;

  UPDATE public.owner_profiles SET access_expires_at = v_end, suspended_at = v_susp, suspended_seconds = v_secs, updated_at = NOW() WHERE id = o.id;
  UPDATE public.access_grants SET undone_at = NOW() WHERE id = g.id;
  -- Taking back the only renewal makes it a shop that has not started yet
  UPDATE public.crm_contacts SET stage = 'new', updated_at = NOW()
  WHERE owner_id = o.id AND stage = 'subscribed' AND v_end IS NULL AND v_susp IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.access_grants x WHERE x.owner_id = o.id AND x.undone_at IS NULL);
  PERFORM public.walaa_admin_log('undo_renew', o.id, jsonb_build_object('paymentId', g.id, 'days', g.duration_days, 'amount', g.amount_egp, 'expiresAt', v_end));
  RETURN jsonb_build_object('ok', true, 'expiresAt', v_end);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_end_date(p_owner_id UUID, p_date DATE)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  o public.owner_profiles;
  v_end TIMESTAMPTZ;
BEGIN
  PERFORM public.walaa_admin_only();
  SELECT * INTO o FROM public.owner_profiles WHERE id = p_owner_id AND role = 'owner' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'OWNER_NOT_FOUND'); END IF;
  IF o.suspended_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'SUSPENDED'); END IF;
  IF p_date IS NULL OR p_date < DATE '2024-01-01' OR p_date > public.walaa_cairo_day() + 3660 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_DATE');
  END IF;
  -- Works until the end of that day in Cairo
  v_end := (p_date + 1)::timestamp AT TIME ZONE 'Africa/Cairo' - INTERVAL '1 second';
  UPDATE public.owner_profiles SET access_expires_at = v_end, updated_at = NOW() WHERE id = o.id;
  PERFORM public.walaa_admin_log('end_date', o.id, jsonb_build_object('before', o.access_expires_at, 'expiresAt', v_end));
  RETURN jsonb_build_object('ok', true, 'expiresAt', v_end);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_suspend(p_owner_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  o public.owner_profiles;
  v_secs BIGINT;
BEGIN
  PERFORM public.walaa_admin_only();
  SELECT * INTO o FROM public.owner_profiles WHERE id = p_owner_id AND role = 'owner' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'OWNER_NOT_FOUND'); END IF;
  IF o.access_expires_at IS NULL OR o.access_expires_at <= NOW() THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_ACTIVE');
  END IF;
  v_secs := EXTRACT(EPOCH FROM o.access_expires_at - NOW())::BIGINT;
  UPDATE public.owner_profiles
  SET suspended_at = NOW(), suspended_seconds = v_secs, access_expires_at = NOW(), updated_at = NOW() WHERE id = o.id;
  PERFORM public.walaa_admin_log('suspend', o.id, jsonb_build_object('daysKept', CEIL(v_secs / 86400.0)::INT));
  RETURN jsonb_build_object('ok', true, 'daysKept', CEIL(v_secs / 86400.0)::INT);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_resume(p_owner_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  o public.owner_profiles;
  v_end TIMESTAMPTZ;
BEGIN
  PERFORM public.walaa_admin_only();
  SELECT * INTO o FROM public.owner_profiles WHERE id = p_owner_id AND role = 'owner' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'OWNER_NOT_FOUND'); END IF;
  IF o.suspended_at IS NULL OR COALESCE(o.suspended_seconds, 0) <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOTHING_LEFT');
  END IF;
  v_end := NOW() + make_interval(secs => o.suspended_seconds);
  UPDATE public.owner_profiles SET access_expires_at = v_end, suspended_at = NULL, suspended_seconds = NULL, updated_at = NOW() WHERE id = o.id;
  PERFORM public.walaa_admin_log('resume', o.id, jsonb_build_object('expiresAt', v_end));
  RETURN jsonb_build_object('ok', true, 'expiresAt', v_end);
END;
$$;

-- The two calls the old admin page makes. Its amounts can't be trusted, so they stay "not verified".
CREATE OR REPLACE FUNCTION public.admin_grant_access(p_owner_id uuid, p_days integer, p_method text DEFAULT 'instapay'::text, p_amount numeric DEFAULT 0, p_ref text DEFAULT ''::text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  g public.access_grants;
BEGIN
  PERFORM public.walaa_admin_only();
  IF p_days IS NULL OR p_days < 1 THEN RAISE EXCEPTION 'INVALID_DURATION'; END IF;
  g := public.walaa_extend_access(p_owner_id, 0, p_days, 'paid', p_method, p_amount, p_ref, FALSE);
  PERFORM public.walaa_admin_log('renew', p_owner_id, jsonb_build_object('grantId', g.id, 'days', g.duration_days, 'expiresAt', g.expires_at, 'unverified', true));
  RETURN jsonb_build_object('ok', true, 'expires_at', g.expires_at);
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_revoke_access(p_owner_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  RETURN public.admin_suspend(p_owner_id);
END;
$function$;

-- A code adds to what is left instead of replacing it
CREATE OR REPLACE FUNCTION public.redeem_access_code(p_code text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_code public.access_codes%ROWTYPE;
  g public.access_grants;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'NOT_AUTHENTICATED'; END IF;
  IF EXISTS (SELECT 1 FROM public.owner_profiles WHERE id = v_user_id AND suspended_at IS NOT NULL) THEN
    RAISE EXCEPTION 'SUSPENDED';
  END IF;
  SELECT * INTO v_code FROM public.access_codes WHERE UPPER(code) = UPPER(TRIM(p_code)) FOR UPDATE;
  IF NOT FOUND OR v_code.is_used THEN RAISE EXCEPTION 'CODE_INVALID_OR_USED'; END IF;
  g := public.walaa_extend_access(v_user_id, 0, v_code.expiration_days, 'free', 'free', 0, 'code', TRUE);
  UPDATE public.access_codes SET is_used = TRUE, used_by = v_user_id, used_at = NOW() WHERE id = v_code.id;
  RETURN json_build_object('success', true, 'expires_at', g.expires_at, 'days', v_code.expiration_days);
END;
$function$;

-- ------------------------------------------------------------------------------
-- 6. Follow-up
-- ------------------------------------------------------------------------------
-- p_patch: any of name, shopName, phone, stage, followUpOn, snoozedUntil. No id = a new person.
CREATE OR REPLACE FUNCTION public.admin_save_contact(p_id UUID, p_patch JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  c public.crm_contacts;
  v_id UUID := p_id;
  v_key TEXT := public.walaa_phone_key(p_patch->>'phone');
  v_dup UUID;
BEGIN
  PERFORM public.walaa_admin_only();
  IF p_patch ? 'phone' AND v_key IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PHONE'); END IF;
  IF p_patch ? 'stage' AND COALESCE(p_patch->>'stage', '') NOT IN ('new', 'contacted', 'waiting', 'subscribed', 'not_interested') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STAGE');
  END IF;
  IF v_key IS NOT NULL THEN
    PERFORM public.walaa_crm_sync();
    SELECT x.id INTO v_dup FROM public.crm_contacts x LEFT JOIN public.owner_profiles op ON op.id = x.owner_id
    WHERE public.walaa_phone_key(COALESCE(op.phone_wa, x.phone)) = v_key AND x.id IS DISTINCT FROM p_id LIMIT 1;
    IF v_dup IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'PHONE_EXISTS', 'id', v_dup); END IF;
  END IF;

  IF v_id IS NULL THEN
    IF NULLIF(TRIM(COALESCE(p_patch->>'name', p_patch->>'shopName')), '') IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'code', 'NAME_REQUIRED');
    END IF;
    IF v_key IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PHONE'); END IF;
    INSERT INTO public.crm_contacts (source) VALUES ('whatsapp') RETURNING id INTO v_id;
  END IF;

  UPDATE public.crm_contacts SET
    name = CASE WHEN p_patch ? 'name' THEN LEFT(NULLIF(TRIM(p_patch->>'name'), ''), 60) ELSE name END,
    shop_name = CASE WHEN p_patch ? 'shopName' THEN LEFT(NULLIF(TRIM(p_patch->>'shopName'), ''), 80) ELSE shop_name END,
    phone = CASE WHEN p_patch ? 'phone' THEN LEFT(TRIM(p_patch->>'phone'), 24) ELSE phone END,
    stage = CASE WHEN p_patch ? 'stage' THEN p_patch->>'stage' ELSE stage END,
    follow_up_on = CASE WHEN p_patch ? 'followUpOn' THEN NULLIF(p_patch->>'followUpOn', '')::date ELSE follow_up_on END,
    snoozed_until = CASE WHEN p_patch ? 'snoozedUntil' THEN NULLIF(p_patch->>'snoozedUntil', '')::date ELSE snoozed_until END,
    updated_at = NOW()
  WHERE id = v_id RETURNING * INTO c;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'CONTACT_NOT_FOUND'); END IF;
  PERFORM public.walaa_admin_log('contact', c.owner_id, p_patch || jsonb_build_object('created', p_id IS NULL), COALESCE(
    (SELECT COALESCE(b.name_ar, b.name) FROM public.owner_profiles op JOIN public.businesses b ON b.id = op.business_id WHERE op.id = c.owner_id),
    c.shop_name, c.name));
  RETURN jsonb_build_object('ok', true, 'contact', public.walaa_contacts_json(v_id)->0);
END;
$$;

-- Only people added by hand can be deleted; a shop's row goes with the shop
CREATE OR REPLACE FUNCTION public.admin_delete_contact(p_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE c public.crm_contacts;
BEGIN
  PERFORM public.walaa_admin_only();
  DELETE FROM public.crm_contacts WHERE id = p_id AND owner_id IS NULL RETURNING * INTO c;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'CONTACT_NOT_FOUND'); END IF;
  PERFORM public.walaa_admin_log('contact_deleted', NULL, '{}'::jsonb, COALESCE(c.shop_name, c.name));
  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_notes(p_contact_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  PERFORM public.walaa_admin_only();
  RETURN (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', n.id, 'at', n.created_at, 'type', n.kind, 'text', n.body, 'detail', '{}'::jsonb)
                                    ORDER BY n.created_at DESC), '[]'::jsonb)
          FROM (SELECT * FROM public.crm_notes WHERE contact_id = p_contact_id ORDER BY created_at DESC LIMIT 100) n);
END;
$$;

-- A note, or "I called / messaged them". Contacting someone moves "new" on, clears a follow-up
-- that is due and can keep them off the lists for a few days.
CREATE OR REPLACE FUNCTION public.admin_add_note(p_contact_id UUID, p_kind TEXT, p_body TEXT DEFAULT NULL, p_snooze_days INT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  c public.crm_contacts;
  v_note UUID;
  v_today DATE := public.walaa_cairo_day();
BEGIN
  PERFORM public.walaa_admin_only();
  SELECT * INTO c FROM public.crm_contacts WHERE id = p_contact_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'CONTACT_NOT_FOUND'); END IF;
  IF p_kind NOT IN ('note', 'call', 'whatsapp') OR (p_kind = 'note' AND NULLIF(TRIM(p_body), '') IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOTE_REQUIRED');
  END IF;
  INSERT INTO public.crm_notes (contact_id, kind, body)
  VALUES (c.id, p_kind, LEFT(NULLIF(TRIM(p_body), ''), 1000)) RETURNING id INTO v_note;
  IF p_kind <> 'note' THEN
    UPDATE public.crm_contacts SET
      stage = CASE WHEN stage = 'new' THEN 'contacted' ELSE stage END,
      follow_up_on = CASE WHEN follow_up_on <= v_today THEN NULL ELSE follow_up_on END,
      snoozed_until = CASE WHEN p_snooze_days BETWEEN 1 AND 90 THEN v_today + p_snooze_days ELSE snoozed_until END,
      updated_at = NOW()
    WHERE id = c.id;
  END IF;
  PERFORM public.walaa_admin_log('note', c.owner_id, jsonb_build_object('kind', p_kind), CASE WHEN c.owner_id IS NULL THEN COALESCE(c.shop_name, c.name) END);
  RETURN jsonb_build_object('ok', true, 'noteId', v_note, 'before',
    jsonb_build_object('stage', c.stage, 'followUpOn', c.follow_up_on, 'snoozedUntil', c.snoozed_until));
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_delete_note(p_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  PERFORM public.walaa_admin_only();
  DELETE FROM public.crm_notes WHERE id = p_id;
  RETURN jsonb_build_object('ok', FOUND);
END;
$$;

-- ------------------------------------------------------------------------------
-- 7. New shops and passwords: one-time links
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_create_invite(p_owner_id UUID, p_new_shop BOOLEAN DEFAULT FALSE)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_token TEXT := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_days INT := CASE WHEN p_new_shop THEN 7 ELSE 2 END;
BEGIN
  PERFORM public.walaa_admin_only();
  IF NOT EXISTS (SELECT 1 FROM public.owner_profiles WHERE id = p_owner_id AND role = 'owner') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'OWNER_NOT_FOUND');
  END IF;
  DELETE FROM public.owner_invites WHERE owner_id = p_owner_id;   -- only the newest link works
  INSERT INTO public.owner_invites (token_hash, owner_id, expires_at)
  VALUES (encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), p_owner_id, NOW() + make_interval(days => v_days));
  IF p_new_shop THEN
    PERFORM public.walaa_crm_sync();
    UPDATE public.crm_contacts SET source = 'added' WHERE owner_id = p_owner_id AND source = 'signup';
  END IF;
  PERFORM public.walaa_admin_log(CASE WHEN p_new_shop THEN 'shop_added' ELSE 'password_link' END, p_owner_id);
  RETURN jsonb_build_object('ok', true, 'token', v_token, 'days', v_days);
END;
$$;

CREATE OR REPLACE FUNCTION public.service_invite_info(p_token TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT jsonb_build_object('shopName', COALESCE(b.name_ar, b.name, op.shop_name), 'email', op.email)
  FROM public.owner_invites i
  JOIN public.owner_profiles op ON op.id = i.owner_id AND op.role = 'owner'
  LEFT JOIN public.businesses b ON b.id = op.business_id
  WHERE i.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') AND i.used_at IS NULL AND i.expires_at > NOW();
$$;

-- Takes the link (it can't be used again) and says whose password may be set.
-- p_release puts it back if setting the password then failed.
CREATE OR REPLACE FUNCTION public.service_use_invite(p_token TEXT, p_release BOOLEAN DEFAULT FALSE)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE v_owner UUID;
BEGIN
  UPDATE public.owner_invites i SET used_at = CASE WHEN p_release THEN NULL ELSE NOW() END
  FROM public.owner_profiles op
  WHERE op.id = i.owner_id AND op.role = 'owner'
    AND i.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
    AND i.expires_at > NOW() AND (i.used_at IS NULL) <> p_release
  RETURNING i.owner_id INTO v_owner;
  RETURN v_owner;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_owner_password(p_owner_id uuid, p_password text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
DECLARE
  v_role TEXT;
BEGIN
  PERFORM public.walaa_admin_only();
  IF p_password IS NULL OR length(p_password) < 8 OR length(p_password) > 72 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'WEAK_PASSWORD');
  END IF;
  SELECT role INTO v_role FROM public.owner_profiles WHERE id = p_owner_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'OWNER_NOT_FOUND'); END IF;
  IF v_role <> 'owner' THEN RETURN jsonb_build_object('ok', false, 'code', 'NOT_AN_OWNER'); END IF;
  UPDATE auth.users SET encrypted_password = crypt(p_password, gen_salt('bf')), updated_at = NOW() WHERE id = p_owner_id;
  PERFORM public.walaa_admin_log('password', p_owner_id);
  RETURN jsonb_build_object('ok', true);
END;
$function$;

-- ------------------------------------------------------------------------------
-- 8. The offer, and what each shop gets
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_set_feature(p_owner_id UUID, p_key TEXT, p_on BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  o public.owner_profiles;
  v_plan BOOLEAN;
BEGIN
  PERFORM public.walaa_admin_only();
  IF p_on IS NULL OR NOT public.walaa_feature_defaults() ? p_key THEN RETURN jsonb_build_object('ok', false, 'code', 'UNKNOWN_FEATURE'); END IF;
  SELECT * INTO o FROM public.owner_profiles WHERE id = p_owner_id AND role = 'owner' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'OWNER_NOT_FOUND'); END IF;
  SELECT COALESCE((features->>p_key)::BOOLEAN, FALSE) INTO v_plan FROM public.plans WHERE id = o.plan_id;
  UPDATE public.owner_profiles
  SET feature_overrides = CASE WHEN p_on = COALESCE(v_plan, FALSE) THEN feature_overrides - p_key
                               ELSE feature_overrides || jsonb_build_object(p_key, p_on) END,
      updated_at = NOW()
  WHERE id = o.id;
  PERFORM public.walaa_admin_log('feature', o.id, jsonb_build_object('key', p_key, 'on', p_on));
  RETURN jsonb_build_object('ok', true, 'features', public.walaa_plan_features(o.business_id));
END;
$$;

-- One offer for everybody. Shops on another plan move to it and keep exactly what they
-- have today: whatever differs becomes their own switch.
UPDATE public.owner_profiles op
SET feature_overrides = COALESCE((
      SELECT jsonb_object_agg(k, COALESCE((old.features->>k)::BOOLEAN, FALSE))
      FROM jsonb_object_keys(public.walaa_feature_defaults()) k
      WHERE COALESCE((old.features->>k)::BOOLEAN, FALSE) <> COALESCE((pro.features->>k)::BOOLEAN, FALSE)
    ), '{}'::jsonb) || op.feature_overrides,
    plan_id = 'pro'
FROM public.plans old, public.plans pro
WHERE old.id = op.plan_id AND pro.id = 'pro' AND op.plan_id <> 'pro' AND op.role = 'owner';

CREATE OR REPLACE FUNCTION public.admin_set_owner_plan(p_owner_id UUID, p_plan_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  PERFORM public.walaa_admin_only();
  IF NOT EXISTS (SELECT 1 FROM public.plans WHERE id = p_plan_id) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'PLAN_NOT_FOUND');
  END IF;
  UPDATE public.owner_profiles SET plan_id = p_plan_id, updated_at = NOW() WHERE id = p_owner_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'OWNER_NOT_FOUND'); END IF;
  PERFORM public.walaa_admin_log('offer_changed', p_owner_id, jsonb_build_object('offer', (SELECT name_ar FROM public.plans WHERE id = p_plan_id)));
  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_save_plan(p_id TEXT, p_name TEXT, p_name_ar TEXT, p_features JSONB, p_price NUMERIC DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_id TEXT := lower(trim(p_id));
  v_features JSONB;
BEGIN
  PERFORM public.walaa_admin_only();
  IF v_id IS NULL OR v_id !~ '^[a-z0-9_-]{2,20}$' THEN RETURN jsonb_build_object('ok', false, 'code', 'INVALID_ID'); END IF;
  IF NULLIF(trim(p_name), '') IS NULL OR NULLIF(trim(p_name_ar), '') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NAME_REQUIRED');
  END IF;
  SELECT jsonb_object_agg(k, COALESCE((p_features->>k)::BOOLEAN, FALSE)) INTO v_features
  FROM jsonb_object_keys(public.walaa_feature_defaults()) k;
  INSERT INTO public.plans (id, name, name_ar, features, price_egp, sort)
  VALUES (v_id, LEFT(trim(p_name), 40), LEFT(trim(p_name_ar), 40), v_features,
          CASE WHEN p_price >= 0 THEN p_price END, COALESCE((SELECT MAX(sort) + 1 FROM public.plans), 1))
  ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, name_ar = EXCLUDED.name_ar, features = EXCLUDED.features,
    price_egp = EXCLUDED.price_egp, updated_at = NOW();
  PERFORM public.walaa_admin_log('offer_saved', NULL, jsonb_build_object('price', p_price, 'features', v_features), trim(p_name_ar));
  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_delete_plan(p_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE v_name TEXT;
BEGIN
  PERFORM public.walaa_admin_only();
  IF p_id = 'pro' THEN RETURN jsonb_build_object('ok', false, 'code', 'DEFAULT_PLAN'); END IF;   -- new shops start on it
  IF EXISTS (SELECT 1 FROM public.owner_profiles WHERE plan_id = p_id) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'PLAN_IN_USE');
  END IF;
  DELETE FROM public.plans WHERE id = p_id RETURNING name_ar INTO v_name;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'PLAN_NOT_FOUND'); END IF;
  PERFORM public.walaa_admin_log('offer_deleted', NULL, '{}'::jsonb, v_name);
  RETURN jsonb_build_object('ok', true);
END;
$$;

-- ------------------------------------------------------------------------------
-- 9. Who may call what
-- ------------------------------------------------------------------------------
DO $$
DECLARE f REGPROCEDURE;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
           WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'admin\_%' LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
           WHERE p.pronamespace = 'public'::regnamespace
             AND p.proname IN ('walaa_admin_log', 'walaa_crm_sync', 'walaa_plan_features', 'walaa_admin_shop_row', 'walaa_payment_json',
                               'walaa_extend_access', 'walaa_contacts_json', 'walaa_store_receipt', 'walaa_check_payment',
                               'walaa_phone_key', 'walaa_cairo_day', 'service_invite_info', 'service_use_invite') LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION public.service_invite_info(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_use_invite(TEXT, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.redeem_access_code(TEXT) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.redeem_access_code(TEXT) FROM PUBLIC, anon;

COMMIT;
