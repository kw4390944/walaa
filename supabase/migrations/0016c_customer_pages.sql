-- Customers who were removed from the list (0016 hides them instead of deleting) and the pages about them.
-- Needs 0013 to 0016. Must go live together with 0016: without it a removed customer comes back
-- in the list and in the reminders the next time the dashboard loads.

BEGIN;

-- hasPush is about this shop's card: alerts are allowed per card since 0015
CREATE OR REPLACE FUNCTION public.walaa_card_json(lc loyalty_cards, bm business_memberships, c customers)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT jsonb_build_object(
    'id', lc.id,
    'businessId', lc.business_id,
    'customerId', c.id,
    'membershipId', bm.id,
    'qrToken', lc.qr_token,
    'stampCode', lc.stamp_code,
    'currentStamps', lc.current_stamps,
    'stampsRequired', COALESCE(CASE WHEN lc.current_stamps > 0 THEN lc.stamps_required END,
                               (SELECT lp.stamps_required FROM public.loyalty_programs lp WHERE lp.id = lc.program_id)),
    'rewardsAvailable', lc.rewards_available,
    'rewards', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'titleAr', r.title_ar, 'earnedAt', r.earned_at) ORDER BY r.earned_at, r.id)
                         FROM public.card_rewards r WHERE r.card_id = lc.id AND r.redeemed_at IS NULL), '[]'::jsonb),
    'totalRewardsRedeemed', lc.total_rewards_redeemed,
    'totalVisits', bm.total_visits,
    'lastVisitAt', COALESCE(bm.last_visit_at, bm.created_at),
    'createdAt', bm.created_at,
    'pending', bm.pending,
    'hidden', bm.hidden_at IS NOT NULL,
    'note', bm.note,
    'usualGapDays', bm.usual_gap_days,
    'nextExpectedAt', bm.next_expected_at,
    'notificationsEnabled', bm.notifications_enabled,
    'daysSinceLastVisit', GREATEST(0, EXTRACT(DAY FROM (NOW() - COALESCE(bm.last_visit_at, bm.created_at)))::INT),
    'remindedForThisVisit', bm.inactivity_reminder_sent_for_visit_at IS NOT NULL
        AND bm.inactivity_reminder_sent_for_visit_at >= COALESCE(bm.last_visit_at, bm.created_at),
    'hasPush', EXISTS (SELECT 1 FROM public.push_subscriptions ps WHERE ps.membership_id = bm.id AND ps.is_active),
    'customerName', bm.display_name,
    'phoneE164', c.phone_e164
  );
$function$;

-- Removed customers are left out of the list, the reminders and the number of customers.
-- Their visits still count. People who joined and never came get no reminders.
CREATE OR REPLACE FUNCTION public.owner_get_workspace()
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
        WHERE lc0.business_id = v_biz_id AND bm0.hidden_at IS NULL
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

CREATE OR REPLACE FUNCTION public.owner_update_customer(p_card_id uuid, p_name text DEFAULT NULL::text, p_phone text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz UUID := public.walaa_require('view_customers');
  v_mem public.business_memberships;
  v_old public.customers;
  v_target UUID;
  v_clash RECORD;
BEGIN
  IF p_name IS NOT NULL OR p_phone IS NOT NULL THEN
    PERFORM public.walaa_require('add_customers');
  END IF;
  SELECT bm.* INTO v_mem FROM public.business_memberships bm
  JOIN public.loyalty_cards lc ON lc.membership_id = bm.id
  WHERE lc.id = p_card_id AND bm.business_id = v_biz FOR UPDATE OF bm;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;

  IF p_phone IS NOT NULL THEN
    IF p_phone !~ '^\+[1-9][0-9]{7,14}$' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PHONE');
    END IF;
    SELECT * INTO v_old FROM public.customers WHERE id = v_mem.customer_id;
    IF p_phone <> v_old.phone_e164 THEN
      SELECT id INTO v_target FROM public.customers WHERE phone_e164 = p_phone;
      IF v_target IS NOT NULL THEN
        SELECT bm.display_name, bm.hidden_at, lc.id AS card_id INTO v_clash
        FROM public.business_memberships bm LEFT JOIN public.loyalty_cards lc ON lc.membership_id = bm.id
        WHERE bm.business_id = v_biz AND bm.customer_id = v_target;
        IF FOUND THEN
          RETURN jsonb_build_object('ok', false, 'code', 'PHONE_TAKEN', 'name', v_clash.display_name,
                                    'cardId', v_clash.card_id, 'hidden', v_clash.hidden_at IS NOT NULL);
        END IF;
      ELSIF NOT EXISTS (SELECT 1 FROM public.business_memberships WHERE customer_id = v_old.id AND id <> v_mem.id) THEN
        UPDATE public.customers SET phone_e164 = p_phone, updated_at = NOW() WHERE id = v_old.id;
      ELSE
        -- Other shops know this person by the old number: only this shop's card moves
        INSERT INTO public.customers (phone_e164) VALUES (p_phone) RETURNING id INTO v_target;
      END IF;
      IF v_target IS NOT NULL THEN
        UPDATE public.business_memberships SET customer_id = v_target WHERE id = v_mem.id;
        UPDATE public.notification_logs SET customer_id = v_target WHERE membership_id = v_mem.id;
        -- Their alerts belong to this card: without this they would go away with the old number
        UPDATE public.push_subscriptions SET customer_id = v_target WHERE membership_id = v_mem.id;
        DELETE FROM public.customers c WHERE c.id = v_old.id
          AND NOT EXISTS (SELECT 1 FROM public.business_memberships bm WHERE bm.customer_id = c.id);
      END IF;
    END IF;
  END IF;

  UPDATE public.business_memberships
  SET display_name = CASE WHEN p_name IS NULL THEN display_name ELSE NULLIF(left(btrim(p_name), 60), '') END,
      note = CASE WHEN p_note IS NULL THEN note ELSE NULLIF(left(btrim(p_note), 500), '') END
  WHERE id = v_mem.id;
  RETURN jsonb_build_object('ok', true);
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('ok', false, 'code', 'PHONE_TAKEN');
END;
$function$;

-- The log says what the message said: one stamp left, not "away"
CREATE OR REPLACE FUNCTION public.owner_mark_whatsapp_reminded(p_card_id uuid, p_kind text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_biz_id UUID := public.walaa_require('send_reminders');
  v_card public.loyalty_cards;
  v_mem public.business_memberships;
  v_biz public.businesses;
  v_stage INT;
  v_visit TIMESTAMPTZ;
  v_shop TEXT;
  v_gift TEXT;
BEGIN
  IF NOT public.walaa_has_feature(v_biz_id, 'reminders') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'FEATURE_OFF');
  END IF;
  IF p_kind IS NOT NULL AND p_kind NOT IN ('almost', 'gift') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_KIND');
  END IF;
  SELECT * INTO v_card FROM public.loyalty_cards WHERE id = p_card_id AND business_id = v_biz_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CARD_NOT_FOUND');
  END IF;
  SELECT * INTO v_mem FROM public.business_memberships WHERE id = v_card.membership_id FOR UPDATE;
  SELECT * INTO v_biz FROM public.businesses WHERE id = v_biz_id;
  v_shop := COALESCE(NULLIF(v_biz.name_ar, ''), v_biz.name);

  IF p_kind IS NOT NULL THEN
    IF p_kind = 'gift' THEN
      SELECT title_ar INTO v_gift FROM public.card_rewards WHERE card_id = v_card.id AND redeemed_at IS NULL ORDER BY earned_at LIMIT 1;
    ELSE
      SELECT NULLIF(reward_title_ar, '') INTO v_gift FROM public.loyalty_programs WHERE id = v_card.program_id;
    END IF;
    IF public.walaa_has_feature(v_biz_id, 'service_stamps') THEN v_gift := NULL; END IF;
    INSERT INTO public.notification_logs (business_id, membership_id, customer_id, channel, kind, status, title, body, sent_at)
    VALUES (v_biz_id, v_mem.id, v_mem.customer_id, 'whatsapp',
            CASE p_kind WHEN 'gift' THEN 'gift_waiting' ELSE 'almost_there' END, 'sent', v_shop,
            CASE WHEN p_kind = 'gift' THEN 'هديتك جاهزة: ' || COALESCE(v_gift, v_shop)
                 WHEN v_gift IS NULL THEN 'قرّبت من هديتك: ' || v_shop
                 ELSE 'فاضلك ختم واحد وتاخد ' || v_gift END, NOW());
    RETURN jsonb_build_object('ok', true);
  END IF;

  SELECT rp.stage INTO v_stage FROM public.walaa_reminder_plan(v_biz, v_mem) rp;
  v_visit := COALESCE(v_mem.last_visit_at, v_mem.created_at);
  UPDATE public.business_memberships
  SET last_reminder_sent_at = NOW(),
      miss_you_sent_for_visit_at = CASE WHEN v_stage = 2 THEN v_visit ELSE miss_you_sent_for_visit_at END,
      inactivity_reminder_sent_for_visit_at = CASE WHEN v_stage = 2 THEN inactivity_reminder_sent_for_visit_at ELSE v_visit END
  WHERE id = v_mem.id;

  INSERT INTO public.notification_logs (business_id, membership_id, customer_id, channel, kind, status, title, body, sent_at)
  VALUES (v_biz_id, v_mem.id, v_mem.customer_id, 'whatsapp',
          CASE WHEN v_stage = 2 THEN 'miss_you' ELSE 'inactivity_reminder' END, 'sent', v_shop,
          replace(CASE WHEN v_stage = 2 THEN v_biz.miss_you_message_ar ELSE v_biz.reminder_message_ar END, '{shop}', v_shop), NOW());

  RETURN jsonb_build_object('ok', true, 'stage', CASE WHEN v_stage = 2 THEN 2 ELSE 1 END);
END;
$function$;

COMMIT;
