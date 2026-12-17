-- ==============================================================================
-- Walaa (ولاء) — Initial Multi-Tenant Schema, RLS & Hardened SECURITY DEFINER RPCs
-- Target: Dedicated "Walaa" Supabase PostgreSQL Project
-- ==============================================================================

create extension if not exists pgcrypto;

-- ------------------------------------------------------------------------------
-- 1. Businesses (Multi-Industry + Reminder Config + v2 Geofencing-Ready Columns)
-- ------------------------------------------------------------------------------
create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  category text not null default 'barbershop'
    check (category in ('barbershop', 'salon', 'cafe', 'restaurant', 'car_wash', 'other')),
  name text not null,
  name_ar text not null,
  logo_url text,
  card_theme text not null default 'obsidian'
    check (card_theme in ('obsidian', 'espresso', 'slate', 'emerald', 'ivory')),
  phone text,
  address text,
  address_ar text,
  -- Automated Inactivity & Birthday Retention Config
  reminders_enabled boolean not null default true,
  inactivity_days integer not null default 20 check (inactivity_days between 2 and 180),
  min_days_between_reminders integer not null default 7 check (min_days_between_reminders between 1 and 90),
  reminder_message text not null default 'It''s been a while since your last visit at {shop}. Come back this week for your next stamp.',
  reminder_message_ar text not null default 'وحشتنا في {shop}! مستنيينك الأسبوع ده تكمل الختم الجاي.',
  birthday_reminders_enabled boolean not null default false,
  birthday_message text not null default 'Happy Birthday from {shop}! Drop by this week for a special treat.',
  birthday_message_ar text not null default 'كل سنة وأنت طيب من {shop}! شرفنا الأسبوع ده بهدية خاصة.',
  -- Future v2 Geofencing / Apple Wallet Location-Ready Columns (not active in MVP)
  latitude double precision,
  longitude double precision,
  geofence_radius_m integer check (geofence_radius_m is null or geofence_radius_m between 25 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------------------------
-- 2. Business Members (Owners via Supabase Auth + Staff via Individual 6-Digit PIN)
-- ------------------------------------------------------------------------------
create table if not exists public.business_members (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  role text not null check (role in ('owner', 'staff')),
  display_name text not null,
  display_name_ar text,
  -- Staff 6-digit PINs are hashed server-side using scrypt (format: scrypt$salt$hash)
  pin_hash text,
  pin_failed_attempts integer not null default 0 check (pin_failed_attempts >= 0),
  pin_locked_until timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint owner_requires_auth_user check (role <> 'owner' or user_id is not null)
);

create index if not exists idx_business_members_business on public.business_members (business_id) where is_active = true;
create index if not exists idx_business_members_user on public.business_members (user_id) where user_id is not null;

-- ------------------------------------------------------------------------------
-- 3. Loyalty Programs (Per-Business Rules)
-- ------------------------------------------------------------------------------
create table if not exists public.loyalty_programs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  stamps_required integer not null default 5 check (stamps_required between 2 and 20),
  reward_title text not null,
  reward_title_ar text not null,
  stamp_cooldown_minutes integer not null default 10 check (stamp_cooldown_minutes between 0 and 1440),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_loyalty_programs_one_active
  on public.loyalty_programs (business_id)
  where is_active = true;

-- ------------------------------------------------------------------------------
-- 4. Global Customer Identity (Decoupled from Single Business — Zero Password/OTP)
-- ------------------------------------------------------------------------------
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  phone_e164 text not null unique check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  full_name text,
  birth_month integer check (birth_month is null or birth_month between 1 and 12),
  birth_day integer check (birth_day is null or birth_day between 1 and 31),
  global_push_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------------------------
-- 5. Persistent Customer Sessions & Staff-Assisted Lost-Device Recovery Tokens
-- ------------------------------------------------------------------------------
create table if not exists public.customer_sessions (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  session_token_hash text not null unique,
  device_label text,
  expires_at timestamptz not null,
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_customer_sessions_customer on public.customer_sessions (customer_id);

create table if not exists public.customer_recovery_tokens (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  issued_by_member_id uuid not null references public.business_members(id),
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------------------------
-- 6. Business Memberships (Per-Business Enrollment & Reminder Scheduling State)
-- ------------------------------------------------------------------------------
create table if not exists public.business_memberships (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  notifications_enabled boolean not null default true,
  last_visit_at timestamptz,
  total_visits integer not null default 0 check (total_visits >= 0),
  next_reminder_at timestamptz,
  last_reminder_sent_at timestamptz,
  inactivity_reminder_sent_for_visit_at timestamptz,
  last_birthday_sent_year integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, customer_id)
);

create index if not exists idx_memberships_due_reminders
  on public.business_memberships (business_id, next_reminder_at)
  where notifications_enabled = true and next_reminder_at is not null;

-- ------------------------------------------------------------------------------
-- 7. Loyalty Cards (Opaque Non-Guessable 128-bit QR Token)
-- ------------------------------------------------------------------------------
create table if not exists public.loyalty_cards (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  membership_id uuid not null unique references public.business_memberships(id) on delete cascade,
  program_id uuid not null references public.loyalty_programs(id),
  -- Never a phone number or sequential ID: 128-bit cryptographically random hex token
  qr_token text not null unique default encode(gen_random_bytes(16), 'hex'),
  current_stamps integer not null default 0 check (current_stamps >= 0),
  rewards_available integer not null default 0 check (rewards_available >= 0),
  total_rewards_redeemed integer not null default 0 check (total_rewards_redeemed >= 0),
  -- Future v2 Apple Wallet / Google Wallet pass serial
  wallet_pass_serial text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_loyalty_cards_business on public.loyalty_cards (business_id);

-- ------------------------------------------------------------------------------
-- 8. Immutable Stamp & Reward Transaction Ledger
-- ------------------------------------------------------------------------------
create table if not exists public.stamp_transactions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  card_id uuid not null references public.loyalty_cards(id) on delete cascade,
  membership_id uuid not null references public.business_memberships(id) on delete cascade,
  performed_by_member_id uuid not null references public.business_members(id),
  type text not null check (type in ('stamp_add', 'reward_redeem', 'adjustment')),
  delta integer not null,
  stamps_after integer not null,
  rewards_after integer not null,
  idempotency_key text,
  note text,
  created_at timestamptz not null default now(),
  unique (business_id, idempotency_key)
);

create index if not exists idx_stamp_tx_business_created
  on public.stamp_transactions (business_id, created_at desc);
create index if not exists idx_stamp_tx_card_created
  on public.stamp_transactions (card_id, created_at desc);

-- ------------------------------------------------------------------------------
-- 9. Web Push Subscriptions & Notification Delivery Logs
-- ------------------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  is_active boolean not null default true,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_push_subs_active on public.push_subscriptions (customer_id) where is_active = true;

create table if not exists public.notification_logs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  membership_id uuid not null references public.business_memberships(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  subscription_id uuid references public.push_subscriptions(id) on delete set null,
  channel text not null default 'web_push' check (channel in ('web_push', 'whatsapp', 'sms')),
  kind text not null check (kind in ('inactivity_reminder', 'reward_unlocked', 'birthday')),
  status text not null check (status in ('queued', 'sent', 'failed', 'expired', 'skipped')),
  title text not null,
  body text not null,
  error_message text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_notification_logs_business_created
  on public.notification_logs (business_id, created_at desc);

-- ------------------------------------------------------------------------------
-- 10. Row Level Security (Strict Multi-Tenant Isolation)
-- ------------------------------------------------------------------------------
create or replace function public.is_business_owner(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.business_members bm
    where bm.business_id = p_business_id
      and bm.user_id = auth.uid()
      and bm.role = 'owner'
      and bm.is_active = true
  );
$$;

revoke all on function public.is_business_owner(uuid) from public;
grant execute on function public.is_business_owner(uuid) to authenticated, service_role;

alter table public.businesses enable row level security;
alter table public.business_members enable row level security;
alter table public.loyalty_programs enable row level security;
alter table public.customers enable row level security;
alter table public.customer_sessions enable row level security;
alter table public.customer_recovery_tokens enable row level security;
alter table public.business_memberships enable row level security;
alter table public.loyalty_cards enable row level security;
alter table public.stamp_transactions enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.notification_logs enable row level security;

-- Public read only for non-sensitive enrollment storefront branding (slug/name/logo/theme)
create policy "businesses_owner_all"
  on public.businesses
  for all
  to authenticated
  using (public.is_business_owner(id))
  with check (public.is_business_owner(id));

create policy "business_members_owner_all"
  on public.business_members
  for all
  to authenticated
  using (public.is_business_owner(business_id))
  with check (public.is_business_owner(business_id));

create policy "loyalty_programs_owner_all"
  on public.loyalty_programs
  for all
  to authenticated
  using (public.is_business_owner(business_id))
  with check (public.is_business_owner(business_id));

create policy "memberships_owner_read"
  on public.business_memberships
  for select
  to authenticated
  using (public.is_business_owner(business_id));

create policy "loyalty_cards_owner_read"
  on public.loyalty_cards
  for select
  to authenticated
  using (public.is_business_owner(business_id));

create policy "stamp_transactions_owner_read"
  on public.stamp_transactions
  for select
  to authenticated
  using (public.is_business_owner(business_id));

create policy "notification_logs_owner_read"
  on public.notification_logs
  for select
  to authenticated
  using (public.is_business_owner(business_id));

-- Customers, customer_sessions, recovery_tokens, and push_subscriptions have ZERO direct
-- anon or authenticated policies; all access is brokered through verified server routes
-- using scoped service_role queries.

-- ------------------------------------------------------------------------------
-- 11. Hardened Atomic SECURITY DEFINER RPCs (Stamp & Reward Redemption)
-- ------------------------------------------------------------------------------
create or replace function public.issue_stamp(
  p_business_id uuid,
  p_card_id uuid,
  p_member_id uuid,
  p_idempotency_key text default null,
  p_override_cooldown boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_member record;
  v_card record;
  v_program record;
  v_business record;
  v_existing_tx record;
  v_last_stamp_at timestamptz;
  v_new_stamps integer;
  v_new_rewards integer;
  v_reward_unlocked boolean := false;
  v_now timestamptz := now();
begin
  -- 1. Verify active staff/owner belongs to this exact business
  select id, role, is_active into v_member
  from public.business_members
  where id = p_member_id
    and business_id = p_business_id
    and is_active = true;

  if not found then
    raise exception 'UNAUTHORIZED_MEMBER';
  end if;

  -- 2. Idempotency protection against duplicate taps / retries
  if p_idempotency_key is not null then
    select id, stamps_after, rewards_after into v_existing_tx
    from public.stamp_transactions
    where business_id = p_business_id
      and idempotency_key = p_idempotency_key;

    if found then
      return jsonb_build_object(
        'idempotent', true,
        'transaction_id', v_existing_tx.id,
        'current_stamps', v_existing_tx.stamps_after,
        'rewards_available', v_existing_tx.rewards_after,
        'reward_unlocked', false
      );
    end if;
  end if;

  -- 3. Row-level lock on card to prevent concurrent race conditions
  select * into v_card
  from public.loyalty_cards
  where id = p_card_id
    and business_id = p_business_id
  for update;

  if not found then
    raise exception 'CARD_NOT_FOUND';
  end if;

  select * into v_program
  from public.loyalty_programs
  where id = v_card.program_id;

  select * into v_business
  from public.businesses
  where id = p_business_id;

  -- 4. Anti-double-tap cooldown check
  if not p_override_cooldown and v_program.stamp_cooldown_minutes > 0 then
    select max(created_at) into v_last_stamp_at
    from public.stamp_transactions
    where card_id = p_card_id
      and type = 'stamp_add';

    if v_last_stamp_at is not null
      and v_last_stamp_at > v_now - make_interval(mins => v_program.stamp_cooldown_minutes) then
      raise exception 'COOLDOWN_ACTIVE';
    end if;
  end if;

  -- 5. Compute atomic stamp roll-over and reward unlock
  v_new_stamps := v_card.current_stamps + 1;
  v_new_rewards := v_card.rewards_available;

  if v_new_stamps >= v_program.stamps_required then
    v_new_stamps := 0;
    v_new_rewards := v_new_rewards + 1;
    v_reward_unlocked := true;
  end if;

  update public.loyalty_cards
  set current_stamps = v_new_stamps,
      rewards_available = v_new_rewards,
      updated_at = v_now
  where id = v_card.id;

  -- 6. Update membership visit counter & recalculate next inactivity reminder
  update public.business_memberships
  set last_visit_at = v_now,
      total_visits = total_visits + 1,
      next_reminder_at = v_now + make_interval(days => v_business.inactivity_days),
      inactivity_reminder_sent_for_visit_at = null,
      updated_at = v_now
  where id = v_card.membership_id;

  -- 7. Write immutable audit ledger row
  insert into public.stamp_transactions (
    business_id,
    card_id,
    membership_id,
    performed_by_member_id,
    type,
    delta,
    stamps_after,
    rewards_after,
    idempotency_key,
    created_at
  ) values (
    p_business_id,
    v_card.id,
    v_card.membership_id,
    p_member_id,
    'stamp_add',
    1,
    v_new_stamps,
    v_new_rewards,
    p_idempotency_key,
    v_now
  );

  return jsonb_build_object(
    'idempotent', false,
    'current_stamps', v_new_stamps,
    'rewards_available', v_new_rewards,
    'reward_unlocked', v_reward_unlocked,
    'next_reminder_at', v_now + make_interval(days => v_business.inactivity_days)
  );
end;
$$;

revoke all on function public.issue_stamp(uuid, uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.issue_stamp(uuid, uuid, uuid, text, boolean) to service_role;

create or replace function public.redeem_reward(
  p_business_id uuid,
  p_card_id uuid,
  p_member_id uuid,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_member record;
  v_card record;
  v_existing_tx record;
  v_now timestamptz := now();
begin
  select id into v_member
  from public.business_members
  where id = p_member_id
    and business_id = p_business_id
    and is_active = true;

  if not found then
    raise exception 'UNAUTHORIZED_MEMBER';
  end if;

  if p_idempotency_key is not null then
    select id, stamps_after, rewards_after into v_existing_tx
    from public.stamp_transactions
    where business_id = p_business_id
      and idempotency_key = p_idempotency_key;

    if found then
      return jsonb_build_object(
        'idempotent', true,
        'current_stamps', v_existing_tx.stamps_after,
        'rewards_available', v_existing_tx.rewards_after
      );
    end if;
  end if;

  select * into v_card
  from public.loyalty_cards
  where id = p_card_id
    and business_id = p_business_id
  for update;

  if not found then
    raise exception 'CARD_NOT_FOUND';
  end if;

  if v_card.rewards_available < 1 then
    raise exception 'NO_REWARD_AVAILABLE';
  end if;

  update public.loyalty_cards
  set rewards_available = rewards_available - 1,
      total_rewards_redeemed = total_rewards_redeemed + 1,
      updated_at = v_now
  where id = v_card.id;

  insert into public.stamp_transactions (
    business_id,
    card_id,
    membership_id,
    performed_by_member_id,
    type,
    delta,
    stamps_after,
    rewards_after,
    idempotency_key,
    created_at
  ) values (
    p_business_id,
    v_card.id,
    v_card.membership_id,
    p_member_id,
    'reward_redeem',
    -1,
    v_card.current_stamps,
    v_card.rewards_available - 1,
    p_idempotency_key,
    v_now
  );

  return jsonb_build_object(
    'idempotent', false,
    'current_stamps', v_card.current_stamps,
    'rewards_available', v_card.rewards_available - 1,
    'total_rewards_redeemed', v_card.total_rewards_redeemed + 1
  );
end;
$$;

revoke all on function public.redeem_reward(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.redeem_reward(uuid, uuid, uuid, text) to service_role;
