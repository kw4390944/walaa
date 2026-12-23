-- ==============================================================================
-- 0015: the customer's side of the card
--
-- 1. Names stay inside each shop.
-- 2. A card from the poster waits for its first stamp; unused ones are removed
--    after 30 days, and a waiting number can simply be registered again.
-- 3. A customer with a new phone gets the old card back in front of the cashier.
-- 4. Shops that are not running take no new cards.
-- 5. Notifications belong to one shop's card each.
-- 6. A light "did my card change?" call, visit history, own details, sharing.
--
-- Safe to run more than once. Run after 0014 (uses walaa_apply_stamp).
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Columns and tables
-- ------------------------------------------------------------------------------
-- A counter code lives 60 s; someone typing their number keeps it a little longer
ALTER TABLE public.stamp_qr_tokens ADD COLUMN IF NOT EXISTS held_until TIMESTAMPTZ;

ALTER TABLE public.business_memberships ADD COLUMN IF NOT EXISTS share_code TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS memberships_share_code_idx ON public.business_memberships (share_code) WHERE share_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS memberships_pending_idx ON public.business_memberships (created_at) WHERE pending;

-- One row per device AND card, so shops never switch each other off
ALTER TABLE public.push_subscriptions
  ADD COLUMN IF NOT EXISTS membership_id UUID REFERENCES public.business_memberships(id) ON DELETE CASCADE;
ALTER TABLE public.push_subscriptions DROP CONSTRAINT IF EXISTS push_subscriptions_endpoint_key;
CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_endpoint_card_idx ON public.push_subscriptions (endpoint, membership_id);
CREATE INDEX IF NOT EXISTS push_subscriptions_membership_idx ON public.push_subscriptions (membership_id) WHERE is_active;
INSERT INTO public.push_subscriptions (customer_id, membership_id, endpoint, p256dh, auth, user_agent, lang, is_active, last_error, created_at)
SELECT ps.customer_id, bm.id, ps.endpoint, ps.p256dh, ps.auth, ps.user_agent, ps.lang, ps.is_active, ps.last_error, ps.created_at
FROM public.push_subscriptions ps
JOIN public.business_memberships bm ON bm.customer_id = ps.customer_id
WHERE ps.membership_id IS NULL
ON CONFLICT (endpoint, membership_id) DO NOTHING;
DELETE FROM public.push_subscriptions WHERE membership_id IS NULL;

CREATE TABLE IF NOT EXISTS public.card_recovery_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  card_id UUID NOT NULL REFERENCES public.loyalty_cards(id) ON DELETE CASCADE,
  -- Known only to the phone that asked
  secret TEXT NOT NULL UNIQUE DEFAULT encode(extensions.gen_random_bytes(16), 'hex'),
  stamp_token TEXT NOT NULL UNIQUE,
  requested_from UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'approved', 'denied')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '3 minutes',
  answered_at TIMESTAMPTZ,
  answered_by_member_id UUID REFERENCES public.business_members(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS card_recovery_waiting_idx ON public.card_recovery_requests (business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS card_recovery_card_idx ON public.card_recovery_requests (card_id, created_at DESC);
CREATE INDEX IF NOT EXISTS card_recovery_from_idx ON public.card_recovery_requests (requested_from);
CREATE INDEX IF NOT EXISTS card_recovery_member_idx ON public.card_recovery_requests (answered_by_member_id);
ALTER TABLE public.card_recovery_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.card_recovery_requests FROM anon, authenticated;

-- When a customer deletes their data, only day totals stay: no name, number or card
CREATE TABLE IF NOT EXISTS public.erased_visit_counts (
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  day DATE NOT NULL,                 -- Cairo
  visits INT NOT NULL DEFAULT 0,
  gifts INT NOT NULL DEFAULT 0,
  PRIMARY KEY (business_id, day)
);
ALTER TABLE public.erased_visit_counts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.erased_visit_counts FROM anon, authenticated;

-- ------------------------------------------------------------------------------
-- 2. Small helpers
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.walaa_shop_active(p_biz UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.owner_profiles op
    WHERE op.business_id = p_biz
      AND (op.role = 'admin' OR (op.access_expires_at IS NOT NULL AND op.access_expires_at > NOW()))
  );
$$;

/* Removes one customer from one shop, keeping only day totals for the shop's reports. */
CREATE OR REPLACE FUNCTION public.walaa_erase_membership(p_membership_id UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_customer UUID;
BEGIN
  INSERT INTO public.erased_visit_counts AS e (business_id, day, visits, gifts)
  SELECT st.business_id, (st.created_at AT TIME ZONE 'Africa/Cairo')::DATE,
         COUNT(*) FILTER (WHERE public.walaa_is_visit(st.type, st.source, st.reversed_at)), COUNT(*) FILTER (WHERE st.type = 'reward_redeem')
  FROM public.stamp_transactions st
  WHERE st.membership_id = p_membership_id AND st.reversed_at IS NULL AND st.type IN ('stamp_add', 'reward_redeem')
  GROUP BY 1, 2
  ON CONFLICT (business_id, day) DO UPDATE SET visits = e.visits + EXCLUDED.visits, gifts = e.gifts + EXCLUDED.gifts;

  DELETE FROM public.business_memberships WHERE id = p_membership_id RETURNING customer_id INTO v_customer;
  DELETE FROM public.customers c
  WHERE c.id = v_customer AND NOT EXISTS (SELECT 1 FROM public.business_memberships bm WHERE bm.customer_id = c.id);
END;
$$;

/* Cards taken from the poster and never stamped in 30 days. Called by the reminders schedule. */
CREATE OR REPLACE FUNCTION public.walaa_clean_pending_cards()
RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_ids UUID[];
BEGIN
  SELECT array_agg(id) INTO v_ids FROM (
    SELECT bm.id FROM public.business_memberships bm
    WHERE bm.pending AND bm.created_at < NOW() - INTERVAL '30 days' AND bm.total_visits = 0
      AND NOT EXISTS (SELECT 1 FROM public.stamp_transactions st WHERE st.membership_id = bm.id)
    LIMIT 500
  ) x;
  DELETE FROM public.card_recovery_requests WHERE created_at < NOW() - INTERVAL '1 day';
  IF v_ids IS NULL THEN RETURN 0; END IF;
  PERFORM public.walaa_erase_membership(x) FROM unnest(v_ids) x;
  RETURN array_length(v_ids, 1);
END;
$$;

-- ------------------------------------------------------------------------------
-- 3. What a shop shows to its customers
-- ------------------------------------------------------------------------------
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
    'referralEnabled', b.referral_enabled
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.public_get_shop(p_slug TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz RECORD;
  v_prog RECORD;
  v_found BOOLEAN;
  v_extras JSONB;
BEGIN
  SELECT id, slug, category, name, name_ar, address, address_ar, card_theme
  INTO v_biz
  FROM public.businesses
  WHERE slug = public.walaa_resolve_slug(p_slug);

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  END IF;

  SELECT stamps_required, reward_title, reward_title_ar
  INTO v_prog
  FROM public.loyalty_programs
  WHERE business_id = v_biz.id AND is_active = true
  LIMIT 1;
  v_found := FOUND;
  v_extras := public.walaa_public_extras(v_biz.id);

  RETURN jsonb_build_object(
    'ok', true,
    'business', jsonb_build_object(
      'id', v_biz.id,
      'slug', v_biz.slug,
      'oldSlugs', public.walaa_old_slugs(v_biz.id),
      'category', v_biz.category,
      'name', v_biz.name,
      'nameAr', COALESCE(v_biz.name_ar, v_biz.name),
      'neighborhood', COALESCE(v_biz.address, ''),
      'neighborhoodAr', COALESCE(v_biz.address_ar, v_biz.address, ''),
      'stampsRequired', COALESCE(v_prog.stamps_required, 5),
      'rewardTitle', COALESCE(v_prog.reward_title, 'Free Reward'),
      'rewardTitleAr', COALESCE(v_prog.reward_title_ar, 'هدية مجانية')
    ) || v_extras || jsonb_build_object(
      -- False: the sign-up page says so instead of asking for a number
      'takesCards', v_found AND (v_extras->>'active')::BOOLEAN
                    AND (v_extras->>'stampMode' = 'service' OR btrim(COALESCE(v_prog.reward_title_ar, '')) <> ''))
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 4. The card
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.public_get_card_by_token(p_qr_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_card RECORD;
  v_mem RECORD;
  v_biz RECORD;
  v_prog RECORD;
  v_rewards JSONB;
  v_last_gift JSONB;
BEGIN
  IF p_qr_token IS NULL OR length(trim(p_qr_token)) < 16 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_TOKEN');
  END IF;

  SELECT * INTO v_card FROM public.loyalty_cards WHERE qr_token = trim(p_qr_token) LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  END IF;

  SELECT * INTO v_mem FROM public.business_memberships WHERE id = v_card.membership_id;
  SELECT * INTO v_biz FROM public.businesses WHERE id = v_card.business_id;
  SELECT * INTO v_prog FROM public.loyalty_programs WHERE id = v_card.program_id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'titleAr', r.title_ar) ORDER BY r.earned_at, r.id), '[]'::jsonb)
  INTO v_rewards
  FROM public.card_rewards r WHERE r.card_id = v_card.id AND r.redeemed_at IS NULL;

  -- The last gift taken, for the thank-you line
  SELECT jsonb_build_object('id', st.id, 'at', st.created_at,
                            'title', COALESCE(st.details->'gift'->>'title', cr.title),
                            'titleAr', COALESCE(st.details->'gift'->>'title', cr.title_ar))
  INTO v_last_gift
  FROM public.stamp_transactions st
  LEFT JOIN public.card_rewards cr ON cr.redeemed_tx_id = st.id
  WHERE st.card_id = v_card.id AND st.type = 'reward_redeem' AND st.reversed_at IS NULL
    AND st.created_at > NOW() - INTERVAL '3 days'
  ORDER BY st.created_at DESC LIMIT 1;

  RETURN jsonb_build_object(
    'ok', true,
    'version', public.public_get_card_version(p_qr_token),
    'card', jsonb_build_object(
      'id', v_card.id,
      'businessId', v_card.business_id,
      'customerId', v_mem.customer_id,
      'qrToken', v_card.qr_token,
      'stampCode', v_card.stamp_code,
      'currentStamps', v_card.current_stamps,
      'stampsRequired', CASE WHEN v_card.current_stamps > 0 THEN COALESCE(v_card.stamps_required, v_prog.stamps_required)
                             ELSE v_prog.stamps_required END,
      'rewardsAvailable', v_card.rewards_available,
      'rewards', v_rewards,
      'lastGift', v_last_gift,
      'totalRewardsRedeemed', v_card.total_rewards_redeemed,
      'totalVisits', COALESCE(v_mem.total_visits, 0),
      'lastVisitAt', COALESCE(v_mem.last_visit_at, v_mem.created_at),
      'pending', v_mem.pending,
      'notificationsEnabled', COALESCE(v_mem.notifications_enabled, true),
      'hasPush', EXISTS (SELECT 1 FROM public.push_subscriptions ps WHERE ps.membership_id = v_mem.id AND ps.is_active),
      'customerName', v_mem.display_name
    ),
    'business', jsonb_build_object(
      'id', v_biz.id,
      'slug', v_biz.slug,
      'oldSlugs', public.walaa_old_slugs(v_biz.id),
      'category', v_biz.category,
      'name', v_biz.name,
      'nameAr', COALESCE(v_biz.name_ar, v_biz.name),
      'neighborhood', COALESCE(v_biz.address, ''),
      'neighborhoodAr', COALESCE(v_biz.address_ar, v_biz.address, ''),
      'stampsRequired', COALESCE(v_prog.stamps_required, 5),
      'rewardTitle', COALESCE(v_prog.reward_title, 'Free Reward'),
      'rewardTitleAr', COALESCE(v_prog.reward_title_ar, 'هدية مجانية')
    ) || public.walaa_public_extras(v_biz.id)
  );
END;
$$;

/* A few characters that change whenever the card does. The open card asks for this every few seconds. */
CREATE OR REPLACE FUNCTION public.public_get_card_version(p_qr_token TEXT)
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT left(md5(concat_ws('|', lc.current_stamps, lc.rewards_available, lc.total_rewards_redeemed,
                            bm.total_visits, bm.pending, extract(epoch FROM lc.updated_at))), 12)
  FROM public.loyalty_cards lc JOIN public.business_memberships bm ON bm.id = lc.membership_id
  WHERE lc.qr_token = trim(p_qr_token);
$$;

CREATE OR REPLACE FUNCTION public.public_get_card_history(p_qr_token TEXT)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'id', h.id, 'at', h.created_at,
           'kind', CASE WHEN h.type <> 'stamp_add' THEN 'gift' WHEN h.source = 'referral' THEN 'friend'
                        WHEN h.source = 'welcome' THEN 'welcome' ELSE 'visit' END,
           'stamps', h.delta,
           'title', COALESCE(h.details->'gift'->>'title', cr.title),
           'titleAr', COALESCE(h.details->'gift'->>'title', cr.title_ar)) ORDER BY h.created_at DESC, h.id), '[]'::jsonb)
  FROM (
    SELECT st.* FROM public.stamp_transactions st
    JOIN public.loyalty_cards lc ON lc.id = st.card_id
    WHERE lc.qr_token = trim(p_qr_token) AND st.reversed_at IS NULL AND st.type IN ('stamp_add', 'reward_redeem')
    ORDER BY st.created_at DESC LIMIT 60
  ) h
  LEFT JOIN public.card_rewards cr ON cr.redeemed_tx_id = h.id;
$$;

-- ------------------------------------------------------------------------------
-- 5. Joining
-- ------------------------------------------------------------------------------
/* Someone scanned the counter code and is typing their number: keep the code for them. */
CREATE OR REPLACE FUNCTION public.public_hold_stamp_token(p_slug TEXT, p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_until TIMESTAMPTZ;
BEGIN
  UPDATE public.stamp_qr_tokens t
  SET held_until = COALESCE(t.held_until, NOW() + INTERVAL '4 minutes')
  FROM public.businesses b
  WHERE b.id = t.business_id AND b.slug = public.walaa_resolve_slug(p_slug) AND t.token = trim(p_token)
    AND t.used_at IS NULL AND (t.expires_at > NOW() OR t.held_until > NOW())
  RETURNING t.held_until INTO v_until;
  RETURN jsonb_build_object('ok', v_until IS NOT NULL, 'until', v_until);
END;
$$;

DROP FUNCTION IF EXISTS public.public_enroll_customer(TEXT, TEXT, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.public_enroll_customer(
  p_slug TEXT, p_phone_e164 TEXT, p_full_name TEXT DEFAULT NULL, p_claim_token TEXT DEFAULT NULL, p_ref TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  c_max_joins CONSTANT INT := 30;
  c_window CONSTANT INTERVAL := INTERVAL '10 minutes';
  v_biz public.businesses;
  v_prog RECORD;
  v_phone TEXT := trim(COALESCE(p_phone_e164, ''));
  v_name TEXT := NULLIF(LEFT(btrim(p_full_name), 60), '');
  v_cust_id UUID;
  v_mem RECORD;
  v_mem_id UUID;
  v_card_id UUID;
  v_token TEXT;
  v_tok public.stamp_qr_tokens;
  v_live BOOLEAN := FALSE;
  v_member RECORD;
  v_ref UUID;
  v_service BOOLEAN;
  v_res JSONB;
  v_stamped BOOLEAN := FALSE;
BEGIN
  SELECT * INTO v_biz FROM public.businesses WHERE slug = public.walaa_resolve_slug(p_slug);
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;
  IF NOT public.walaa_shop_active(v_biz.id) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'SHOP_NOT_ACTIVE');
  END IF;
  IF v_phone !~ '^\+[1-9][0-9]{7,14}$' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PHONE');
  END IF;

  SELECT * INTO v_prog FROM public.loyalty_programs WHERE business_id = v_biz.id AND is_active = true LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'SHOP_NOT_ACTIVE');
  END IF;
  v_service := public.walaa_has_feature(v_biz.id, 'service_stamps');
  -- The shop has not written its gift yet: nothing to promise
  IF NOT v_service AND btrim(COALESCE(v_prog.reward_title_ar, '')) = '' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'GIFT_NOT_SET');
  END IF;

  IF length(trim(COALESCE(p_claim_token, ''))) >= 16 THEN
    SELECT * INTO v_tok FROM public.stamp_qr_tokens
    WHERE token = trim(p_claim_token) AND business_id = v_biz.id AND used_at IS NULL
      AND (expires_at > NOW() OR held_until > NOW())
    FOR UPDATE;
    v_live := FOUND;
  END IF;

  -- A live counter code proves the customer is in the shop: no limit then
  IF NOT v_live AND (SELECT COUNT(*) FROM public.business_memberships
                     WHERE business_id = v_biz.id AND created_at > NOW() - c_window) >= c_max_joins THEN
    RETURN jsonb_build_object('ok', false, 'code', 'RATE_LIMITED');
  END IF;

  SELECT bm.id, bm.pending, bm.referred_by_membership_id,
         bm.pending OR (bm.total_visits = 0 AND COALESCE(lc.current_stamps, 0) = 0 AND COALESCE(lc.rewards_available, 0) = 0
                        AND NOT EXISTS (SELECT 1 FROM public.stamp_transactions st WHERE st.membership_id = bm.id)) AS empty
  INTO v_mem
  FROM public.business_memberships bm
  JOIN public.customers c ON c.id = bm.customer_id
  LEFT JOIN public.loyalty_cards lc ON lc.membership_id = bm.id
  WHERE bm.business_id = v_biz.id AND c.phone_e164 = v_phone
  FOR UPDATE OF bm;

  -- This number already has stamps here: only the cashier can hand the card over
  IF v_mem.id IS NOT NULL AND NOT v_mem.empty THEN
    RETURN jsonb_build_object('ok', false, 'code', 'EXISTING_NEEDS_RECOVERY', 'canAskCashier', v_live);
  END IF;

  IF v_biz.referral_enabled AND length(trim(COALESCE(p_ref, ''))) BETWEEN 6 AND 20 THEN
    SELECT bm.id INTO v_ref FROM public.business_memberships bm
    JOIN public.customers c ON c.id = bm.customer_id
    WHERE bm.share_code = upper(trim(p_ref)) AND bm.business_id = v_biz.id AND NOT bm.pending AND c.phone_e164 <> v_phone;
  END IF;

  IF v_mem.id IS NOT NULL THEN
    -- Waiting for its first stamp: nothing to lose, the newest phone takes it
    v_mem_id := v_mem.id;
    UPDATE public.business_memberships
    SET display_name = v_name, pending = TRUE, hidden_at = NULL, created_at = NOW(), updated_at = NOW(),
        last_visit_at = NULL, notifications_enabled = TRUE, share_code = NULL,
        referred_by_membership_id = COALESCE(v_ref, v_mem.referred_by_membership_id)
    WHERE id = v_mem_id;
    DELETE FROM public.push_subscriptions WHERE membership_id = v_mem_id;
    DELETE FROM public.loyalty_cards WHERE membership_id = v_mem_id;
  ELSE
    INSERT INTO public.customers (phone_e164) VALUES (v_phone) ON CONFLICT (phone_e164) DO NOTHING;
    SELECT id INTO v_cust_id FROM public.customers WHERE phone_e164 = v_phone;

    INSERT INTO public.business_memberships (business_id, customer_id, display_name, pending, joined_via, referred_by_membership_id)
    VALUES (v_biz.id, v_cust_id, v_name, TRUE, 'self', v_ref)
    ON CONFLICT (business_id, customer_id) DO NOTHING
    RETURNING id INTO v_mem_id;
    IF v_mem_id IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'code', 'TRY_AGAIN');
    END IF;
  END IF;

  -- "First stamp is a gift": the card starts at 1. Not a visit, and it does not start a waiting card.
  INSERT INTO public.loyalty_cards (business_id, membership_id, program_id, current_stamps, stamps_required)
  VALUES (v_biz.id, v_mem_id, v_prog.id,
          CASE WHEN v_biz.first_stamp_gift THEN 1 ELSE 0 END,
          CASE WHEN v_biz.first_stamp_gift THEN v_prog.stamps_required END)
  RETURNING id, qr_token INTO v_card_id, v_token;

  IF v_live THEN
    SELECT m.id, m.branch_id INTO v_member FROM public.business_members m
    WHERE m.business_id = v_biz.id AND (m.user_id = v_tok.created_by OR m.role = 'owner')
    ORDER BY (m.user_id = v_tok.created_by) DESC NULLS LAST LIMIT 1;
    v_res := public.walaa_apply_stamp(
      p_card_id => v_card_id, p_member_id => v_member.id, p_source => 'join_self',
      p_delta => CASE WHEN v_service THEN COALESCE(v_tok.stamps, 1) ELSE 1 END,
      p_details => CASE WHEN v_service THEN v_tok.details END,
      p_branch_id => v_member.branch_id);
    v_stamped := COALESCE((v_res->>'ok')::BOOLEAN, FALSE);
    IF v_stamped THEN
      UPDATE public.stamp_qr_tokens SET used_at = NOW(), used_by_card_id = v_card_id WHERE token = v_tok.token;
    END IF;
  END IF;

  RETURN jsonb_build_object('ok', true, 'qrToken', v_token, 'businessSlug', v_biz.slug, 'stamped', v_stamped,
                            'pending', NOT v_stamped, 'startStamps', CASE WHEN v_biz.first_stamp_gift THEN 1 ELSE 0 END);
END;
$$;

-- ------------------------------------------------------------------------------
-- 6. New phone: get the old card back, with the cashier's yes
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.public_request_recovery(p_slug TEXT, p_phone_e164 TEXT, p_claim_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz_id UUID;
  v_card_id UUID;
  v_tok public.stamp_qr_tokens;
  v_req public.card_recovery_requests;
BEGIN
  SELECT id INTO v_biz_id FROM public.businesses WHERE slug = public.walaa_resolve_slug(p_slug);
  IF v_biz_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;
  IF NOT public.walaa_shop_active(v_biz_id) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'SHOP_NOT_ACTIVE');
  END IF;

  SELECT * INTO v_tok FROM public.stamp_qr_tokens
  WHERE token = trim(COALESCE(p_claim_token, '')) AND business_id = v_biz_id AND used_at IS NULL
    AND (expires_at > NOW() OR held_until > NOW())
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NEEDS_LIVE_CODE');
  END IF;

  SELECT lc.id INTO v_card_id
  FROM public.loyalty_cards lc
  JOIN public.business_memberships bm ON bm.id = lc.membership_id
  JOIN public.customers c ON c.id = bm.customer_id
  WHERE lc.business_id = v_biz_id AND c.phone_e164 = trim(COALESCE(p_phone_e164, ''));
  IF v_card_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CARD_NOT_FOUND');
  END IF;

  -- One question per counter code, a few per card and per shop
  IF EXISTS (SELECT 1 FROM public.card_recovery_requests WHERE stamp_token = v_tok.token) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NEEDS_LIVE_CODE');
  END IF;
  IF (SELECT COUNT(*) FROM public.card_recovery_requests
      WHERE card_id = v_card_id AND created_at > NOW() - INTERVAL '1 hour' AND status <> 'approved') >= 5
     OR (SELECT COUNT(*) FROM public.card_recovery_requests
         WHERE business_id = v_biz_id AND created_at > NOW() - INTERVAL '10 minutes') >= 20 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'RATE_LIMITED');
  END IF;

  INSERT INTO public.card_recovery_requests (business_id, card_id, stamp_token, requested_from)
  VALUES (v_biz_id, v_card_id, v_tok.token, v_tok.created_by)
  RETURNING * INTO v_req;
  RETURN jsonb_build_object('ok', true, 'request', v_req.secret, 'expiresAt', v_req.expires_at);
END;
$$;

CREATE OR REPLACE FUNCTION public.public_check_recovery(p_request TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_req public.card_recovery_requests;
BEGIN
  SELECT * INTO v_req FROM public.card_recovery_requests WHERE secret = trim(COALESCE(p_request, ''));
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;
  IF v_req.status = 'approved' AND v_req.answered_at > NOW() - INTERVAL '10 minutes' THEN
    RETURN jsonb_build_object('ok', true, 'status', 'approved',
                              'qrToken', (SELECT qr_token FROM public.loyalty_cards WHERE id = v_req.card_id));
  END IF;
  RETURN jsonb_build_object('ok', true, 'status',
    CASE WHEN v_req.status = 'denied' THEN 'denied'
         WHEN v_req.status = 'approved' OR v_req.expires_at <= NOW() THEN 'expired' ELSE 'waiting' END);
END;
$$;

/* Questions waiting for the person whose counter code was scanned. */
CREATE OR REPLACE FUNCTION public.owner_list_recovery_requests()
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz_id UUID := public.walaa_require('stamp');
BEGIN
  RETURN (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'id', r.id, 'token', r.stamp_token, 'name', bm.display_name, 'phoneLast4', right(c.phone_e164, 4),
             'expiresAt', r.expires_at) ORDER BY r.created_at), '[]'::jsonb)
    FROM public.card_recovery_requests r
    JOIN public.loyalty_cards lc ON lc.id = r.card_id
    JOIN public.business_memberships bm ON bm.id = lc.membership_id
    JOIN public.customers c ON c.id = bm.customer_id
    WHERE r.business_id = v_biz_id AND r.requested_from = auth.uid()
      AND r.status = 'waiting' AND r.expires_at > NOW()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_answer_recovery(p_request_id UUID, p_approve BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  v_biz_id UUID := public.walaa_require('stamp');
  v_member RECORD;
  v_req public.card_recovery_requests;
  v_card public.loyalty_cards;
  v_tok public.stamp_qr_tokens;
  v_mins INT;
  v_service BOOLEAN;
  v_res JSONB;
  v_stamped BOOLEAN := FALSE;
BEGIN
  SELECT * INTO v_req FROM public.card_recovery_requests
  WHERE id = p_request_id AND business_id = v_biz_id AND requested_from = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;
  IF v_req.status <> 'waiting' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_ANSWERED');
  END IF;
  IF v_req.expires_at <= NOW() THEN
    RETURN jsonb_build_object('ok', false, 'code', 'EXPIRED');
  END IF;

  SELECT m.id, m.branch_id INTO v_member FROM public.business_members m
  WHERE m.id = public.walaa_current_member(v_biz_id);
  UPDATE public.card_recovery_requests
  SET status = CASE WHEN COALESCE(p_approve, FALSE) THEN 'approved' ELSE 'denied' END,
      answered_at = NOW(), answered_by_member_id = v_member.id
  WHERE id = v_req.id;
  IF NOT COALESCE(p_approve, FALSE) THEN
    RETURN jsonb_build_object('ok', true, 'approved', false);
  END IF;

  -- New secrets: the old phone's link and code stop working
  UPDATE public.loyalty_cards
  SET qr_token = encode(gen_random_bytes(16), 'hex'), stamp_code = public.walaa_new_stamp_code(), updated_at = NOW()
  WHERE id = v_req.card_id RETURNING * INTO v_card;
  DELETE FROM public.push_subscriptions WHERE membership_id = v_card.membership_id;

  -- The code they scanned was for a stamp: give it, unless they were stamped just now
  SELECT * INTO v_tok FROM public.stamp_qr_tokens WHERE token = v_req.stamp_token AND used_at IS NULL FOR UPDATE;
  IF FOUND THEN
    SELECT COALESCE(stamp_cooldown_minutes, 0) INTO v_mins FROM public.loyalty_programs WHERE id = v_card.program_id;
    IF NOT EXISTS (SELECT 1 FROM public.stamp_transactions
                   WHERE card_id = v_card.id AND type = 'stamp_add' AND reversed_at IS NULL
                     AND created_at > NOW() - make_interval(mins => v_mins)) THEN
      v_service := public.walaa_has_feature(v_biz_id, 'service_stamps');
      v_res := public.walaa_apply_stamp(
        p_card_id => v_card.id, p_member_id => v_member.id, p_source => 'counter_qr',
        p_delta => CASE WHEN v_service THEN COALESCE(v_tok.stamps, 1) ELSE 1 END,
        p_details => CASE WHEN v_service THEN v_tok.details END,
        p_branch_id => v_member.branch_id);
      v_stamped := COALESCE((v_res->>'ok')::BOOLEAN, FALSE);
    END IF;
    UPDATE public.stamp_qr_tokens SET used_at = NOW(), used_by_card_id = v_card.id WHERE token = v_tok.token;
  END IF;

  RETURN jsonb_build_object('ok', true, 'approved', true, 'stamped', v_stamped, 'cardId', v_card.id, 'stamp', v_res);
END;
$$;

/*
 * The counter screen's regular question about its code, as in 0014, plus:
 * held = someone scanned it and is still typing; question = a customer with a new phone is waiting for a yes.
 */
CREATE OR REPLACE FUNCTION public.owner_get_stamp_token_status(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_biz_id UUID := public.walaa_require('stamp');
  v_tok RECORD;
  v_card JSONB;
  v_tx public.stamp_transactions;
  v_question JSONB;
BEGIN
  SELECT * INTO v_tok FROM public.stamp_qr_tokens WHERE token = trim(p_token) AND business_id = v_biz_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'INVALID_TOKEN');
  END IF;
  v_question := public.owner_list_recovery_requests()->0;
  IF v_tok.used_at IS NULL THEN
    RETURN jsonb_build_object('ok', TRUE, 'used', FALSE, 'expired', v_tok.expires_at <= NOW(),
                              'held', COALESCE(v_tok.held_until > NOW(), FALSE), 'question', v_question);
  END IF;

  v_card := public.walaa_counter_card(v_tok.used_by_card_id);
  SELECT * INTO v_tx FROM public.stamp_transactions
  WHERE card_id = v_tok.used_by_card_id AND created_at = v_tok.used_at
    AND public.walaa_is_visit(type, source, NULL)
  LIMIT 1;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'used', TRUE,
    'expired', FALSE,
    'cardId', v_tok.used_by_card_id,
    'customerName', COALESCE(v_card->>'customerName', v_card->>'phoneE164'),
    'currentStamps', (v_card->>'currentStamps')::INT,
    'rewardsAvailable', (v_card->>'rewardsAvailable')::INT,
    'stampsRequired', (v_card->>'stampsRequired')::INT,
    'delta', v_tx.delta,
    'rewardsEarned', COALESCE((v_tx.details->>'rewards_earned')::INT, 0),
    'transactionId', v_tx.id,
    'reversed', v_tx.reversed_at IS NOT NULL,
    'card', v_card,
    'question', v_question
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 7. "My details" and sharing
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.public_update_my_name(p_qr_token TEXT, p_name TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_name TEXT := NULLIF(LEFT(btrim(p_name), 60), '');
BEGIN
  IF v_name IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NAME_REQUIRED');
  END IF;
  UPDATE public.business_memberships bm SET display_name = v_name, updated_at = NOW()
  FROM public.loyalty_cards lc WHERE lc.membership_id = bm.id AND lc.qr_token = trim(p_qr_token);
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;
  RETURN jsonb_build_object('ok', true, 'name', v_name);
END;
$$;

CREATE OR REPLACE FUNCTION public.public_delete_my_card(p_qr_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_mem UUID;
BEGIN
  SELECT membership_id INTO v_mem FROM public.loyalty_cards WHERE qr_token = trim(COALESCE(p_qr_token, ''));
  IF v_mem IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;
  PERFORM public.walaa_erase_membership(v_mem);
  RETURN jsonb_build_object('ok', true);
END;
$$;

/* The code in "send to a friend" links. Never the card's own secret. */
CREATE OR REPLACE FUNCTION public.public_get_share_code(p_qr_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  v_mem RECORD;
  v_code TEXT;
BEGIN
  SELECT bm.id, bm.share_code, bm.pending, b.referral_enabled INTO v_mem
  FROM public.loyalty_cards lc
  JOIN public.business_memberships bm ON bm.id = lc.membership_id
  JOIN public.businesses b ON b.id = lc.business_id
  WHERE lc.qr_token = trim(COALESCE(p_qr_token, '')) FOR UPDATE OF bm;
  IF NOT FOUND OR NOT v_mem.referral_enabled OR v_mem.pending THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_AVAILABLE');
  END IF;
  v_code := v_mem.share_code;
  IF v_code IS NULL THEN
    v_code := upper(encode(gen_random_bytes(5), 'hex'));
    UPDATE public.business_memberships SET share_code = v_code WHERE id = v_mem.id;
  END IF;
  RETURN jsonb_build_object('ok', true, 'code', v_code);
END;
$$;

/* First name of the friend who sent the link, for the greeting on the join page. */
CREATE OR REPLACE FUNCTION public.public_get_referrer(p_slug TEXT, p_ref TEXT)
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT split_part(btrim(bm.display_name), ' ', 1)
  FROM public.business_memberships bm JOIN public.businesses b ON b.id = bm.business_id
  WHERE b.slug = public.walaa_resolve_slug(p_slug) AND b.referral_enabled AND bm.share_code = upper(trim(p_ref));
$$;

-- ------------------------------------------------------------------------------
-- 8. Notifications, one shop at a time
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.public_save_push_subscription(p_card_qr_token text, p_endpoint text, p_p256dh text, p_auth text, p_lang text DEFAULT 'ar', p_user_agent text DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_card RECORD;
  v_cust_id UUID;
BEGIN
  SELECT * INTO v_card FROM public.loyalty_cards WHERE qr_token = trim(COALESCE(p_card_qr_token, ''));
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;

  IF p_endpoint IS NULL OR p_endpoint !~ '^https://' OR length(p_endpoint) > 1000
     OR p_p256dh IS NULL OR length(p_p256dh) NOT BETWEEN 20 AND 200
     OR p_auth IS NULL OR length(p_auth) NOT BETWEEN 8 AND 100 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_SUBSCRIPTION');
  END IF;

  SELECT customer_id INTO v_cust_id FROM public.business_memberships WHERE id = v_card.membership_id;

  INSERT INTO public.push_subscriptions (customer_id, membership_id, endpoint, p256dh, auth, user_agent, lang, is_active)
  VALUES (v_cust_id, v_card.membership_id, p_endpoint, p_p256dh, p_auth, LEFT(p_user_agent, 300),
          CASE WHEN p_lang = 'en' THEN 'en' ELSE 'ar' END, true)
  ON CONFLICT (endpoint, membership_id) DO UPDATE
    SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, user_agent = EXCLUDED.user_agent, lang = EXCLUDED.lang,
        is_active = true, last_error = NULL, updated_at = NOW();

  UPDATE public.business_memberships SET notifications_enabled = true, updated_at = NOW()
  WHERE id = v_card.membership_id;

  RETURN jsonb_build_object('ok', true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.public_remove_push_subscription(p_card_qr_token text, p_endpoint text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_mem UUID;
BEGIN
  SELECT membership_id INTO v_mem FROM public.loyalty_cards WHERE qr_token = trim(COALESCE(p_card_qr_token, ''));
  IF v_mem IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  END IF;
  UPDATE public.push_subscriptions SET is_active = false, updated_at = NOW()
  WHERE endpoint = p_endpoint AND membership_id = v_mem;
  UPDATE public.business_memberships SET notifications_enabled = false, updated_at = NOW() WHERE id = v_mem;
  RETURN jsonb_build_object('ok', true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.walaa_queue_stamp_push()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_mem RECORD;
  v_biz RECORD;
  v_card RECORD;
  v_gift BOOLEAN;
  v_gift_ar TEXT;
  v_gift_en TEXT;
  v_left INT;
  v_body_ar TEXT;
  v_body_en TEXT;
BEGIN
  IF NEW.type <> 'stamp_add' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_mem FROM public.business_memberships WHERE id = NEW.membership_id;
  IF NOT FOUND OR NOT v_mem.notifications_enabled
     OR NOT EXISTS (SELECT 1 FROM public.push_subscriptions WHERE membership_id = v_mem.id AND is_active) THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_biz FROM public.businesses WHERE id = NEW.business_id;
  SELECT lc.qr_token, COALESCE(lp.stamps_required, 5) AS program_required,
         CASE WHEN NEW.stamps_after > 0 THEN COALESCE(lc.stamps_required, lp.stamps_required) ELSE lp.stamps_required END AS needed,
         lp.reward_title, COALESCE(lp.reward_title_ar, lp.reward_title) AS reward_title_ar
  INTO v_card
  FROM public.loyalty_cards lc JOIN public.loyalty_programs lp ON lp.id = lc.program_id
  WHERE lc.id = NEW.card_id;

  IF COALESCE(NEW.details ? 'services', FALSE) OR public.walaa_has_feature(NEW.business_id, 'service_stamps') THEN
    v_gift_ar := public.walaa_gift_reached(NEW.business_id, NEW.stamps_after - NEW.delta, NEW.stamps_after);
    v_gift := v_gift_ar IS NOT NULL;
    IF NOT v_gift AND NEW.delta <= 0 THEN
      RETURN NEW;  -- a service that earns no stamps: nothing to tell
    END IF;
    IF v_gift THEN
      v_body_ar := 'هديتك جاهزة: ' || v_gift_ar || '. ورّي الكارت للكاشير.';
      v_body_en := 'Your gift is ready: ' || v_gift_ar || '. Show your card to the cashier.';
    ELSE
      v_body_ar := '+' || NEW.delta || ' ختم. رصيدك دلوقتي ' || NEW.stamps_after || '.';
      v_body_en := '+' || NEW.delta || ' stamps. You now have ' || NEW.stamps_after || '.';
    END IF;
  ELSE
    -- A finished card starts again from what is left over, so it ends below what was added
    v_gift := NEW.rewards_after > 0 AND NEW.stamps_after < NEW.delta;
    v_left := GREATEST(1, COALESCE(v_card.needed, 5) - NEW.stamps_after);
    IF v_gift THEN
      SELECT r.title, r.title_ar INTO v_gift_en, v_gift_ar FROM public.card_rewards r
      WHERE r.card_id = NEW.card_id AND r.redeemed_at IS NULL ORDER BY r.earned_at DESC, r.id DESC LIMIT 1;
      v_body_ar := 'هديتك جاهزة: ' || COALESCE(v_gift_ar, v_card.reward_title_ar) || '. ورّي الكارت للكاشير.';
      v_body_en := 'Your gift is ready: ' || COALESCE(v_gift_en, v_card.reward_title) || '. Show your card to the cashier.';
    ELSE
      v_body_ar := 'اتحط ختم على كارتك. ' || CASE v_left WHEN 1 THEN 'فاضلك زيارة واحدة' WHEN 2 THEN 'فاضلك زيارتين'
                     ELSE 'فاضلك ' || v_left || CASE WHEN v_left <= 10 THEN ' زيارات' ELSE ' زيارة' END END || ' على هديتك.';
      v_body_en := 'Stamp added. ' || CASE v_left WHEN 1 THEN '1 visit' ELSE v_left || ' visits' END || ' left to your gift.';
    END IF;
  END IF;

  IF NEW.source = 'referral' THEN
    v_body_ar := 'صاحبك أخد أول ختم، فإنت كمان ليك ختم. ' || v_body_ar;
    v_body_en := 'Your friend got their first stamp, so you get one too. ' || v_body_en;
  END IF;

  INSERT INTO public.notification_logs (business_id, membership_id, customer_id, channel, kind, status, title, body, title_en, body_en, url)
  VALUES (
    NEW.business_id, NEW.membership_id, v_mem.customer_id, 'web_push',
    CASE WHEN v_gift THEN 'reward_unlocked' ELSE 'stamp_added' END,
    'queued', COALESCE(v_biz.name_ar, v_biz.name), v_body_ar, v_biz.name, v_body_en,
    '/card/' || v_biz.slug || '?t=' || v_card.qr_token
  );
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.push_enqueue_due_reminders(p_ignore_hour boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_now_min INT := (EXTRACT(HOUR FROM (NOW() AT TIME ZONE 'Africa/Cairo')) * 60
                    + EXTRACT(MINUTE FROM (NOW() AT TIME ZONE 'Africa/Cairo')))::INT;
  v_count INT;
BEGIN
  -- Housekeeping on the same clock: cards nobody ever stamped
  PERFORM public.walaa_clean_pending_cards();

  -- Quiet hours: nothing before 09:00 or after 23:00 Cairo time
  IF NOT p_ignore_hour AND (v_now_min < 540 OR v_now_min >= 1380) THEN
    RETURN 0;
  END IF;

  WITH due AS (
    SELECT bm.id AS membership_id, bm.customer_id, b.id AS business_id, b.slug,
           b.name, COALESCE(b.name_ar, b.name) AS name_ar,
           CASE WHEN rp.stage = 2 THEN b.miss_you_message ELSE b.reminder_message END AS msg,
           CASE WHEN rp.stage = 2 THEN b.miss_you_message_ar ELSE b.reminder_message_ar END AS msg_ar,
           rp.stage,
           COALESCE(bm.last_visit_at, bm.created_at) AS visit_at,
           lc.qr_token
    FROM public.businesses b
    JOIN public.business_memberships bm ON bm.business_id = b.id
    JOIN public.loyalty_cards lc ON lc.membership_id = bm.id
    CROSS JOIN LATERAL public.walaa_reminder_plan(b, bm) rp
    WHERE b.reminders_enabled
      AND public.walaa_has_feature(b.id, 'reminders')
      AND public.walaa_shop_active(b.id)
      AND bm.notifications_enabled
      AND NOT bm.pending
      AND bm.hidden_at IS NULL
      AND rp.stage > 0
      AND rp.due_at <= NOW()
      AND (bm.last_reminder_sent_at IS NULL
           OR bm.last_reminder_sent_at < NOW() - make_interval(days => b.min_days_between_reminders))
      AND EXISTS (SELECT 1 FROM public.push_subscriptions ps WHERE ps.membership_id = bm.id AND ps.is_active)
    FOR UPDATE OF bm SKIP LOCKED
  ),
  marked AS (
    UPDATE public.business_memberships bm
    SET last_reminder_sent_at = NOW(),
        inactivity_reminder_sent_for_visit_at = CASE WHEN due.stage = 1 THEN due.visit_at
                                                     ELSE bm.inactivity_reminder_sent_for_visit_at END,
        miss_you_sent_for_visit_at = CASE WHEN due.stage = 2 THEN due.visit_at
                                          ELSE bm.miss_you_sent_for_visit_at END,
        updated_at = bm.updated_at
    FROM due
    WHERE bm.id = due.membership_id
    RETURNING due.*
  ),
  ins AS (
    INSERT INTO public.notification_logs (business_id, membership_id, customer_id, channel, kind, status, title, body, title_en, body_en, url)
    SELECT business_id, membership_id, customer_id, 'web_push',
           CASE WHEN stage = 2 THEN 'miss_you' ELSE 'inactivity_reminder' END, 'queued',
           name_ar, replace(msg_ar, '{shop}', name_ar),
           name, replace(msg, '{shop}', name),
           '/card/' || slug || '?t=' || qr_token
    FROM marked
    RETURNING 1
  )
  SELECT COUNT(*) INTO v_count FROM ins;
  RETURN v_count;
END;
$function$;

CREATE OR REPLACE FUNCTION public.push_claim_batch(p_limit integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_rows JSONB;
BEGIN
  -- Give up on messages that keep failing or are older than a day
  UPDATE public.notification_logs
  SET status = 'expired'
  WHERE status IN ('queued', 'sending')
    AND (created_at < NOW() - INTERVAL '1 day' OR attempts >= 3);

  WITH picked AS (
    SELECT id
    FROM public.notification_logs
    WHERE channel = 'web_push'
      AND (status = 'queued'
           OR (status = 'sending' AND sent_at IS NULL AND created_at < NOW() - INTERVAL '5 minutes'))
    ORDER BY created_at
    LIMIT LEAST(500, GREATEST(1, COALESCE(p_limit, 100)))
    FOR UPDATE SKIP LOCKED
  ),
  upd AS (
    UPDATE public.notification_logs nl
    SET status = 'sending', attempts = nl.attempts + 1
    FROM picked
    WHERE nl.id = picked.id
    RETURNING nl.*
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', upd.id,
    'title', upd.title,
    'body', upd.body,
    'titleEn', COALESCE(upd.title_en, upd.title),
    'bodyEn', COALESCE(upd.body_en, upd.body),
    'url', COALESCE(upd.url, '/'),
    'kind', upd.kind,
    -- One notification per shop on the phone's list, never one shop over another
    'tag', upd.business_id || ':' || upd.kind,
    'subscriptions', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', ps.id, 'endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth', ps.auth, 'lang', ps.lang
      )), '[]'::jsonb)
      FROM public.push_subscriptions ps
      WHERE ps.membership_id = upd.membership_id AND ps.is_active
    )
  )), '[]'::jsonb)
  INTO v_rows
  FROM upd;

  RETURN v_rows;
END;
$function$;

CREATE OR REPLACE FUNCTION public.push_report_results(p_results jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r JSONB;
  v_count INT := 0;
BEGIN
  FOR r IN SELECT * FROM jsonb_array_elements(COALESCE(p_results, '[]'::jsonb)) LOOP
    UPDATE public.notification_logs
    SET status = CASE WHEN r->>'status' IN ('sent', 'failed', 'skipped') THEN r->>'status' ELSE 'failed' END,
        error_message = LEFT(r->>'error', 500),
        sent_at = CASE WHEN r->>'status' = 'sent' THEN NOW() ELSE sent_at END
    WHERE id = (r->>'id')::uuid AND status = 'sending';
    v_count := v_count + 1;

    -- The phone is gone for every shop, not only this one
    UPDATE public.push_subscriptions
    SET is_active = false, last_error = 'gone', updated_at = NOW()
    WHERE endpoint IN (SELECT ps.endpoint FROM public.push_subscriptions ps
                       WHERE ps.id IN (SELECT (x)::uuid FROM jsonb_array_elements_text(COALESCE(r->'goneSubscriptionIds', '[]'::jsonb)) x));
  END LOOP;
  RETURN v_count;
END;
$function$;

-- The dashboard's reminder log was the last place that showed a name from another shop.
-- Same as before, except customer_name in the log.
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
$$;

-- ------------------------------------------------------------------------------
-- 9. Who may call what
-- ------------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.walaa_shop_active(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_erase_membership(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_clean_pending_cards() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_public_extras(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.walaa_queue_stamp_push() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.push_enqueue_due_reminders(BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.push_claim_batch(INT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.push_report_results(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.push_enqueue_due_reminders(BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.push_claim_batch(INT) TO service_role;
GRANT EXECUTE ON FUNCTION public.push_report_results(JSONB) TO service_role;

REVOKE EXECUTE ON FUNCTION public.owner_get_stamp_token_status(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_get_stamp_token_status(TEXT) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.owner_list_recovery_requests() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owner_answer_recovery(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_list_recovery_requests() TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_answer_recovery(UUID, BOOLEAN) TO authenticated;

-- Customers have no account: these are guarded by the card's own 128-bit secret or a live counter code
DO $$
DECLARE
  f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public_get_shop(TEXT)', 'public_get_card_by_token(TEXT)', 'public_get_card_version(TEXT)', 'public_get_card_history(TEXT)',
    'public_hold_stamp_token(TEXT, TEXT)', 'public_enroll_customer(TEXT, TEXT, TEXT, TEXT, TEXT)',
    'public_request_recovery(TEXT, TEXT, TEXT)', 'public_check_recovery(TEXT)',
    'public_update_my_name(TEXT, TEXT)', 'public_delete_my_card(TEXT)',
    'public_get_share_code(TEXT)', 'public_get_referrer(TEXT, TEXT)',
    'public_save_push_subscription(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)', 'public_remove_push_subscription(TEXT, TEXT)'
  ] LOOP
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.' || f || ' FROM PUBLIC';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.' || f || ' TO anon, authenticated';
  END LOOP;
END $$;

COMMIT;
