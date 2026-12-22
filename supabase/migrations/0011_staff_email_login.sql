-- ==============================================================================
-- 0011 — Staff sign in with their own email
--
-- New staff get an ordinary email + password login, so service_add_staff is now
-- called with no username. Staff made earlier keep their username login
-- (<username>@staff.walaa.app) until the owner gives them an email.
-- The team list shows the owner each staff member's real email.
--
-- Safe to run more than once.
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.walaa_staff_json(m public.business_members)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT jsonb_build_object(
    'id', m.id,
    'name', m.display_name,
    'username', m.username,
    -- NULL while the login is still an old username one
    'email', CASE WHEN m.role = 'staff' THEN
      (SELECT u.email FROM auth.users u
       WHERE u.id = m.user_id AND u.email NOT LIKE '%@staff.walaa.app') END,
    'role', m.role,
    'staffRole', m.staff_role,
    'permissions', CASE WHEN m.role = 'owner' THEN public.walaa_role_permissions('manager') ELSE m.permissions END,
    'active', m.is_active,
    'hasLogin', m.user_id IS NOT NULL,
    'createdAt', m.created_at,
    'lastActionAt', (SELECT MAX(created_at) FROM public.stamp_transactions st WHERE st.performed_by_member_id = m.id),
    'stampsToday', (SELECT COUNT(*) FROM public.stamp_transactions st
                    WHERE st.performed_by_member_id = m.id AND st.type = 'stamp_add'
                      AND st.created_at >= date_trunc('day', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo')
  );
$$;

REVOKE EXECUTE ON FUNCTION public.walaa_staff_json(public.business_members) FROM PUBLIC, anon, authenticated;

COMMIT;
