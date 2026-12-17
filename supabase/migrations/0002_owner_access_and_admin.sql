-- ==============================================================================
-- Walaa (ولاء) — Owner Access Control, WhatsApp Activation & Super-Admin Ledger
-- Mirrors Bulletproof Ankle's exact battle-tested auth & access_expires_at model.
-- Run AFTER 0001_initial_schema.sql in the dedicated "Walaa" Supabase project.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Owner Profiles (1:1 with auth.users — controls role & subscription expiry)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.owner_profiles (
  id                UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  business_id       UUID REFERENCES public.businesses(id) ON DELETE SET NULL,
  full_name         TEXT,
  shop_name         TEXT,
  category          TEXT DEFAULT 'barbershop'
    CHECK (category IN ('barbershop', 'salon', 'cafe', 'restaurant', 'car_wash', 'other')),
  phone_wa          TEXT,
  role              TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'admin')),
  access_expires_at TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_owner_profiles_role ON public.owner_profiles (role);
CREATE INDEX IF NOT EXISTS idx_owner_profiles_business ON public.owner_profiles (business_id);

-- ------------------------------------------------------------------------------
-- 2. Access Grants (Manual Payment Ledger — InstaPay / Vodafone Cash / Cash / Free)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.access_grants (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id       UUID REFERENCES public.owner_profiles(id) ON DELETE SET NULL,
  business_id    UUID REFERENCES public.businesses(id) ON DELETE SET NULL,
  owner_email    TEXT NOT NULL,
  shop_name      TEXT,
  payment_method TEXT CHECK (payment_method IN ('vodafone_cash', 'instapay', 'cash', 'free', 'other')),
  payment_ref    TEXT,
  amount_egp     NUMERIC(10, 2),
  duration_days  INTEGER NOT NULL CHECK (duration_days > 0),
  granted_by     UUID REFERENCES auth.users(id),
  granted_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at     TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_access_grants_owner ON public.access_grants (owner_id, granted_at DESC);

-- ------------------------------------------------------------------------------
-- 3. Access Codes (Optional 1-Use Activation Codes Redeemed Atomically)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.access_codes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code            TEXT UNIQUE NOT NULL,
  is_used         BOOLEAN NOT NULL DEFAULT FALSE,
  created_by      UUID REFERENCES auth.users(id),
  used_by         UUID REFERENCES auth.users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  used_at         TIMESTAMPTZ,
  expiration_days INTEGER NOT NULL DEFAULT 30 CHECK (expiration_days > 0)
);

-- ------------------------------------------------------------------------------
-- 4. Security Helpers (SECURITY DEFINER with safe search_path — zero RLS recursion)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.owner_profiles
    WHERE id = auth.uid() AND role = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.has_active_owner_access()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.owner_profiles
    WHERE id = auth.uid()
      AND (role = 'admin' OR (access_expires_at IS NOT NULL AND access_expires_at > NOW()))
  );
$$;

-- Trigger: auto-create owner_profiles row on Supabase Auth signup
CREATE OR REPLACE FUNCTION public.handle_new_owner()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.owner_profiles (id, full_name, shop_name, category, phone_wa)
  VALUES (
    NEW.id,
    NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''),
    NULLIF(TRIM(NEW.raw_user_meta_data->>'shop_name'), ''),
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'category'), ''), 'barbershop'),
    NULLIF(TRIM(NEW.raw_user_meta_data->>'phone_wa'), '')
  )
  ON CONFLICT (id) DO UPDATE
    SET full_name = COALESCE(public.owner_profiles.full_name, EXCLUDED.full_name),
        shop_name = COALESCE(public.owner_profiles.shop_name, EXCLUDED.shop_name),
        phone_wa  = COALESCE(public.owner_profiles.phone_wa,  EXCLUDED.phone_wa);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_owner ON auth.users;
CREATE TRIGGER on_auth_user_created_owner
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_owner();

-- Atomic single-use activation code redemption (resolves user strictly from auth.uid())
CREATE OR REPLACE FUNCTION public.redeem_access_code(p_code TEXT)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id  UUID := auth.uid();
  v_code_row public.access_codes%ROWTYPE;
  v_expiry   TIMESTAMPTZ;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED';
  END IF;

  SELECT * INTO v_code_row
  FROM public.access_codes
  WHERE UPPER(code) = UPPER(TRIM(p_code))
  FOR UPDATE;

  IF NOT FOUND OR v_code_row.is_used THEN
    RAISE EXCEPTION 'CODE_INVALID_OR_USED';
  END IF;

  UPDATE public.access_codes
  SET is_used = TRUE,
      used_by = v_user_id,
      used_at = NOW()
  WHERE id = v_code_row.id;

  v_expiry := NOW() + (v_code_row.expiration_days || ' days')::INTERVAL;

  UPDATE public.owner_profiles
  SET access_expires_at = v_expiry,
      updated_at = NOW()
  WHERE id = v_user_id;

  RETURN json_build_object(
    'success',    true,
    'expires_at', v_expiry,
    'days',       v_code_row.expiration_days
  );
END;
$$;

REVOKE ALL ON FUNCTION public.redeem_access_code(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_access_code(TEXT) TO authenticated;

-- ------------------------------------------------------------------------------
-- 5. Row Level Security & Column-Level Escalation Protection
-- ------------------------------------------------------------------------------
ALTER TABLE public.owner_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_grants  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_codes   ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners read own profile" ON public.owner_profiles;
CREATE POLICY "Owners read own profile" ON public.owner_profiles
  FOR SELECT USING (auth.uid() = id);

DROP POLICY IF EXISTS "Owners update own non-privileged fields" ON public.owner_profiles;
CREATE POLICY "Owners update own non-privileged fields" ON public.owner_profiles
  FOR UPDATE USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Admins manage all owner profiles" ON public.owner_profiles;
CREATE POLICY "Admins manage all owner profiles" ON public.owner_profiles
  FOR ALL USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins manage access grants" ON public.access_grants;
CREATE POLICY "Admins manage access grants" ON public.access_grants
  FOR ALL USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins manage access codes" ON public.access_codes;
CREATE POLICY "Admins manage access codes" ON public.access_codes
  FOR ALL USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Prevent owners from ever self-updating role or access_expires_at via REST API
REVOKE UPDATE ON public.owner_profiles FROM authenticated;
GRANT UPDATE (full_name, shop_name, category, phone_wa, updated_at)
  ON public.owner_profiles TO authenticated;

COMMIT;
