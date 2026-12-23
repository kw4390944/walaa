-- Shared columns and tables used by the screens that follow (0014 to 0018).
-- Only adds things, so the app that is live today keeps working after it runs.
BEGIN;

-- Shop details shown to customers, and shop-level switches -------------------
ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS opening_hours TEXT,
  ADD COLUMN IF NOT EXISTS opening_hours_ar TEXT,
  ADD COLUMN IF NOT EXISTS map_url TEXT,
  ADD COLUMN IF NOT EXISTS google_review_url TEXT,
  ADD COLUMN IF NOT EXISTS double_stamp_day SMALLINT CHECK (double_stamp_day BETWEEN 0 AND 6), -- 0 = Sunday, Cairo time
  ADD COLUMN IF NOT EXISTS first_stamp_gift BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS referral_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS setup_done_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS setup_steps JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Branches: one shop, one set of cards, several places ------------------------
CREATE TABLE IF NOT EXISTS public.branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  address TEXT,
  phone TEXT,
  map_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS branches_business_idx ON public.branches (business_id);
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.branches FROM anon, authenticated;
ALTER TABLE public.business_members
  ADD COLUMN IF NOT EXISTS branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL;

-- The customer as each shop knows them ----------------------------------------
ALTER TABLE public.business_memberships
  ADD COLUMN IF NOT EXISTS display_name TEXT,
  ADD COLUMN IF NOT EXISTS note TEXT,
  ADD COLUMN IF NOT EXISTS hidden_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS pending BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS referred_by_membership_id UUID REFERENCES public.business_memberships(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS referral_rewarded_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS memberships_referred_by_idx ON public.business_memberships (referred_by_membership_id);

-- Names used to be shared by every shop. Each shop keeps the one it can see today.
UPDATE public.business_memberships bm SET display_name = c.full_name
FROM public.customers c WHERE c.id = bm.customer_id AND bm.display_name IS NULL AND c.full_name IS NOT NULL;

-- A card keeps the number of stamps it started with ---------------------------
ALTER TABLE public.loyalty_cards
  ADD COLUMN IF NOT EXISTS stamps_required INT CHECK (stamps_required BETWEEN 1 AND 50);
UPDATE public.loyalty_cards lc SET stamps_required = lp.stamps_required
FROM public.loyalty_programs lp WHERE lp.id = lc.program_id AND lc.stamps_required IS NULL AND lc.current_stamps > 0;

-- Earned gifts keep the name they had when they were earned -------------------
CREATE TABLE IF NOT EXISTS public.card_rewards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  card_id UUID NOT NULL REFERENCES public.loyalty_cards(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  title_ar TEXT NOT NULL,
  earned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  earned_tx_id UUID,
  redeemed_at TIMESTAMPTZ,
  redeemed_tx_id UUID
);
CREATE INDEX IF NOT EXISTS card_rewards_open_idx ON public.card_rewards (card_id, earned_at) WHERE redeemed_at IS NULL;
CREATE INDEX IF NOT EXISTS card_rewards_business_idx ON public.card_rewards (business_id);
ALTER TABLE public.card_rewards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.card_rewards FROM anon, authenticated;
INSERT INTO public.card_rewards (business_id, card_id, title, title_ar)
SELECT lc.business_id, lc.id, lp.reward_title, lp.reward_title_ar
FROM public.loyalty_cards lc JOIN public.loyalty_programs lp ON lp.id = lc.program_id
CROSS JOIN LATERAL generate_series(1, lc.rewards_available)
WHERE lc.rewards_available > 0 AND NOT EXISTS (SELECT 1 FROM public.card_rewards r WHERE r.card_id = lc.id);

-- Undo, branch and "stamped too soon" marks on the log ------------------------
ALTER TABLE public.stamp_transactions
  ADD COLUMN IF NOT EXISTS reversed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reversed_by_member_id UUID REFERENCES public.business_members(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cooldown_overridden BOOLEAN NOT NULL DEFAULT FALSE;

-- Errors from shops and customers, read by the control room -------------------
CREATE TABLE IF NOT EXISTS public.app_errors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source TEXT NOT NULL,           -- 'browser' | 'server' | 'push' | 'db'
  area TEXT,                      -- 'admin' | 'owner' | 'staff' | 'customer' | 'landing' | 'system'
  message TEXT NOT NULL,
  detail TEXT,
  path TEXT,
  business_id UUID REFERENCES public.businesses(id) ON DELETE SET NULL,
  fingerprint TEXT,
  times INT NOT NULL DEFAULT 1,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS app_errors_seen_idx ON public.app_errors (last_seen_at DESC);
CREATE INDEX IF NOT EXISTS app_errors_business_idx ON public.app_errors (business_id);
ALTER TABLE public.app_errors ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_errors FROM anon, authenticated;

-- One card as the dashboard sees it -------------------------------------------
CREATE OR REPLACE FUNCTION public.walaa_card_json(lc public.loyalty_cards, bm public.business_memberships, c public.customers)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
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
    'hasPush', EXISTS (SELECT 1 FROM public.push_subscriptions ps WHERE ps.customer_id = c.id AND ps.is_active),
    'customerName', bm.display_name,
    'phoneE164', c.phone_e164
  );
$function$;

COMMIT;
