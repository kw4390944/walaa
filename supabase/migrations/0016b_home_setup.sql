-- The first four steps of a new shop: choose the gift, print the code, add a helper, first stamp.
-- Two of them leave no other trace, so the dashboard records them in businesses.setup_steps (0013).

CREATE OR REPLACE FUNCTION public.owner_get_setup()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz UUID := public.walaa_require_owner();
  b public.businesses;
  v_stamps INT;
BEGIN
  SELECT * INTO b FROM public.businesses WHERE id = v_biz;
  SELECT COUNT(*) INTO v_stamps FROM (
    SELECT 1 FROM public.stamp_transactions
    WHERE business_id = v_biz AND type = 'stamp_add' AND reversed_at IS NULL LIMIT 20) x;
  RETURN jsonb_build_object(
    'ok', true,
    -- A shop that is already stamping every day is past its first day
    'done', b.setup_done_at IS NOT NULL OR v_stamps >= 20,
    'gift', b.setup_steps ? 'gift',
    'poster', b.setup_steps ? 'poster',
    'staff', CASE WHEN public.walaa_has_feature(v_biz, 'staff')
                  THEN EXISTS (SELECT 1 FROM public.business_members WHERE business_id = v_biz AND role = 'staff') END,
    'stamp', v_stamps > 0);
END;
$function$;

-- p_step: 'gift', 'poster', or 'done' once all of them are ticked
CREATE OR REPLACE FUNCTION public.owner_mark_setup(p_step text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz UUID := public.walaa_require('edit_settings');
BEGIN
  IF p_step IS NULL OR p_step NOT IN ('gift', 'poster', 'done') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_STEP');
  END IF;
  UPDATE public.businesses
  SET setup_steps = CASE WHEN p_step = 'done' THEN setup_steps ELSE setup_steps || jsonb_build_object(p_step, true) END,
      setup_done_at = CASE WHEN p_step = 'done' THEN COALESCE(setup_done_at, NOW()) ELSE setup_done_at END
  WHERE id = v_biz;
  RETURN jsonb_build_object('ok', true);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.owner_get_setup() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owner_mark_setup(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_get_setup() TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_mark_setup(text) TO authenticated;
