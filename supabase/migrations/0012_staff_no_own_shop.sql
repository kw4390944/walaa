-- ==============================================================================
-- 0012 — Staff logins never own a shop
--
-- handle_new_owner skips logins marked walaa_role = 'staff', but the auth server
-- inserts the user first and writes app_metadata in a second statement. The insert
-- trigger therefore never saw the mark, and gave every new staff login an empty,
-- never-activated shop of its own. The app then treated the person as an owner
-- waiting for activation instead of as staff.
--
-- Now, when a login gets the staff mark, that automatic shop is removed again (in
-- the auth server's own transaction). Logins already affected are repaired below.
-- A shop is removed only if it was never activated and holds no data.
--
-- Safe to run more than once.
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.walaa_drop_automatic_shop(p_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz UUID;
BEGIN
  SELECT op.business_id INTO v_biz
  FROM public.owner_profiles op
  JOIN auth.users u ON u.id = op.id
  WHERE op.id = p_user_id
    AND op.role = 'owner'
    AND op.access_expires_at IS NULL
    -- A real sign-up always sends the shop's name
    AND NULLIF(TRIM(u.raw_user_meta_data->>'shop_name'), '') IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.access_grants g WHERE g.owner_id = op.id OR g.business_id = op.business_id)
    AND NOT EXISTS (SELECT 1 FROM public.business_memberships bm WHERE bm.business_id = op.business_id)
    AND NOT EXISTS (SELECT 1 FROM public.stamp_transactions st WHERE st.business_id = op.business_id)
    AND NOT EXISTS (SELECT 1 FROM public.shop_services s WHERE s.business_id = op.business_id)
    AND NOT EXISTS (SELECT 1 FROM public.shop_gifts sg WHERE sg.business_id = op.business_id)
    AND NOT EXISTS (SELECT 1 FROM public.business_members m
                    WHERE m.business_id = op.business_id AND m.user_id IS DISTINCT FROM op.id);
  IF NOT FOUND THEN
    RETURN;
  END IF;

  DELETE FROM public.owner_profiles WHERE id = p_user_id;
  -- Its loyalty program and owner membership go with it
  DELETE FROM public.businesses WHERE id = v_biz;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_staff_marked()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  PERFORM public.walaa_drop_automatic_shop(NEW.id);
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.walaa_drop_automatic_shop(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_staff_marked() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_marked_staff ON auth.users;
CREATE TRIGGER on_auth_user_marked_staff
  AFTER UPDATE OF raw_app_meta_data ON auth.users
  FOR EACH ROW
  WHEN (NEW.raw_app_meta_data->>'walaa_role' = 'staff'
        AND OLD.raw_app_meta_data->>'walaa_role' IS DISTINCT FROM 'staff')
  EXECUTE FUNCTION public.handle_staff_marked();

-- Repair staff logins made before this
SELECT public.walaa_drop_automatic_shop(m.user_id)
FROM public.business_members m
JOIN auth.users u ON u.id = m.user_id
WHERE m.role = 'staff' AND u.raw_app_meta_data->>'walaa_role' = 'staff';

COMMIT;
