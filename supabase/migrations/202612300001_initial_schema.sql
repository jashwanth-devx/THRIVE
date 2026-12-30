-- THRIVE — Supabase/PostgreSQL schema
-- Generated from the live SQLite schema in server/db.ts. Existing text IDs are kept
-- (for example 'm-owner') so the migration can preserve user ownership and relationships.
-- Apply with: supabase db push   (requires a linked Supabase project)

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Profiles, sessions, invitations
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id text primary key,
  auth_user_id uuid unique references auth.users(id) on delete set null,
  email text not null,
  password_hash text not null,
  display_name text not null,
  username text not null,
  bio text,
  avatar_color text default '#3f3f46',
  avatar_url text,
  cover_url text,
  social_links text,
  role text not null default 'member' check (role in ('owner','admin','member')),
  status text not null default 'active' check (status in ('active','suspended','removed')),
  approval_status text not null default 'approved',
  onboarding_completed integer not null default 1,
  theme text not null default 'dark' check (theme in ('dark','light')),
  display_currency text not null default 'original' check (display_currency in ('INR','USD','original')),
  timezone text not null default 'Asia/Kolkata',
  public_profile integer not null default 1,
  xp integer not null default 0,
  streak_current integer not null default 0,
  streak_best integer not null default 0,
  last_activity_date text,
  is_demo integer not null default 0,
  joined_at timestamptz not null,
  updated_at timestamptz not null
);
create unique index if not exists profiles_email_lower_key on public.profiles (lower(email));
create unique index if not exists profiles_username_lower_key on public.profiles (lower(username));

create table if not exists public.sessions (
  id text primary key,
  member_id text not null references public.profiles(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null,
  ip text,
  user_agent text
);
create index if not exists idx_sessions_member on public.sessions(member_id);

create table if not exists public.password_resets (
  id text primary key,
  member_id text not null references public.profiles(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null
);

create table if not exists public.invitations (
  id text primary key,
  email text not null,
  role text not null default 'member' check (role in ('member','admin')),
  token_hash text not null unique,
  invited_by text not null references public.profiles(id),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null
);
create index if not exists idx_invitations_email_lower on public.invitations(lower(email));

-- ---------------------------------------------------------------------------
-- Projects, transactions, verification
-- ---------------------------------------------------------------------------
create table if not exists public.projects (
  id text primary key,
  owner_id text not null references public.profiles(id),
  name text not null,
  description text,
  logo text,
  category text,
  kind text not null default 'Business' check (kind in ('Business','Project')),
  start_date text not null,
  status text not null default 'Active' check (status in ('Idea','Planning','Active','Paused','Completed','Cancelled')),
  startup_cost double precision not null default 0 check (startup_cost >= 0),
  currency text not null default 'INR' check (currency in ('INR','USD')),
  is_public integer not null default 1,
  is_demo integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

create table if not exists public.project_members (
  project_id text not null references public.projects(id) on delete cascade,
  member_id text not null references public.profiles(id) on delete cascade,
  role text not null default 'collaborator',
  created_at timestamptz not null,
  primary key (project_id, member_id)
);

create table if not exists public.transactions (
  id text primary key,
  ref text not null unique,
  member_id text not null references public.profiles(id),
  type text not null check (type in ('income','expense','reversal')),
  reversal_of_type text check (reversal_of_type in ('income','expense')),
  amount double precision not null check (amount > 0),
  currency text not null check (currency in ('INR','USD')),
  original_amount double precision not null check (original_amount > 0),
  original_currency text not null check (original_currency in ('INR','USD')),
  original_date text not null,
  source text,
  category text,
  project_id text references public.projects(id) on delete set null,
  payment_method text,
  txn_reference text,
  txn_reference_hash text,
  invoice_number text,
  customer_name text,
  description text not null,
  notes text,
  status text not null default 'Pending' check (status in ('Draft','Pending','Under Review','Verified','Rejected','Disputed','Reversed')),
  verification_confidence integer,
  rate_to_base double precision,
  rate_date text,
  converted_amount double precision,
  base_currency text,
  verified_by text references public.profiles(id) on delete set null,
  verified_at timestamptz,
  parent_transaction_id text references public.transactions(id) on delete set null,
  is_demo integer not null default 0,
  created_at timestamptz not null,
  updated_at timestamptz not null
);
create index if not exists idx_tx_member on public.transactions(member_id);
create index if not exists idx_tx_status on public.transactions(status);
create index if not exists idx_tx_date on public.transactions(original_date);
create index if not exists idx_tx_verified on public.transactions(verified_at);
create index if not exists idx_tx_refhash on public.transactions(txn_reference_hash);
create index if not exists idx_tx_parent on public.transactions(parent_transaction_id);
create index if not exists idx_tx_project on public.transactions(project_id);

-- Proof metadata. The binary file lives in the private Supabase Storage bucket "proofs"
-- at object path "<transaction_id>/<file>" (stored_name keeps that relative path).
create table if not exists public.transaction_proofs (
  id text primary key,
  transaction_id text not null references public.transactions(id) on delete cascade,
  kind text not null default 'proof' check (kind in ('proof','invoice')),
  file_name text not null,
  stored_name text not null,
  mime_type text not null,
  size integer not null,
  sha256 text not null,
  ocr_text text,
  ocr_amount double precision,
  ocr_date text,
  ocr_confidence double precision,
  created_at timestamptz not null
);
create index if not exists idx_proofs_tx on public.transaction_proofs(transaction_id);
create index if not exists idx_proofs_sha on public.transaction_proofs(sha256);

create table if not exists public.verification_reviews (
  id text primary key,
  transaction_id text not null references public.transactions(id) on delete cascade,
  reviewer_id text references public.profiles(id) on delete set null,
  action text not null,
  note text,
  created_at timestamptz not null
);
create index if not exists idx_reviews_tx on public.verification_reviews(transaction_id);

create table if not exists public.verification_flags (
  id text primary key,
  transaction_id text not null references public.transactions(id) on delete cascade,
  code text not null,
  label text not null,
  severity text not null check (severity in ('low','medium','high')),
  detail text,
  resolved integer not null default 0,
  resolved_by text references public.profiles(id) on delete set null,
  created_at timestamptz not null
);
create index if not exists idx_flags_tx on public.verification_flags(transaction_id);

create table if not exists public.disputes (
  id text primary key,
  transaction_id text not null references public.transactions(id) on delete cascade,
  member_id text not null references public.profiles(id),
  reason text not null,
  status text not null default 'Open' check (status in ('Open','Resolved','Rejected')),
  resolution text,
  resolved_by text references public.profiles(id) on delete set null,
  created_at timestamptz not null,
  resolved_at timestamptz
);

create table if not exists public.correction_requests (
  id text primary key,
  transaction_id text not null references public.transactions(id) on delete cascade,
  member_id text not null references public.profiles(id),
  requested_changes text not null,
  reason text not null,
  status text not null default 'Open' check (status in ('Open','Approved','Rejected')),
  reviewer_id text references public.profiles(id) on delete set null,
  review_note text,
  created_at timestamptz not null,
  resolved_at timestamptz
);

-- ---------------------------------------------------------------------------
-- Work, goals, habits, budgets, recurring expenses
-- ---------------------------------------------------------------------------
create table if not exists public.activities (
  id text primary key,
  member_id text not null references public.profiles(id),
  activity_date text not null,
  activity_time text,
  category text not null,
  description text not null,
  project_id text references public.projects(id) on delete set null,
  duration_minutes integer not null check (duration_minutes > 0),
  status text not null default 'Completed',
  private_notes text,
  leads integer not null default 0,
  contacts integer not null default 0,
  sales integer not null default 0,
  products_launched integer not null default 0,
  is_demo integer not null default 0,
  created_at timestamptz not null
);
create index if not exists idx_activities_member_date on public.activities(member_id, activity_date);

create table if not exists public.tasks (
  id text primary key,
  member_id text not null references public.profiles(id),
  project_id text references public.projects(id) on delete set null,
  title text not null,
  description text,
  due_date text,
  priority text not null default 'Medium' check (priority in ('Low','Medium','High','Urgent')),
  status text not null default 'To Do' check (status in ('To Do','In Progress','Review','Completed','Blocked','Cancelled')),
  estimated_minutes integer not null default 0,
  actual_minutes integer not null default 0,
  private_notes text,
  proof_file text,
  completed_at timestamptz,
  is_demo integer not null default 0,
  created_at timestamptz not null,
  updated_at timestamptz not null
);
create index if not exists idx_tasks_member on public.tasks(member_id, status);

create table if not exists public.goals (
  id text primary key,
  member_id text not null references public.profiles(id),
  project_id text references public.projects(id) on delete set null,
  title text not null,
  description text,
  goal_type text not null default 'Monthly',
  target_value double precision not null check (target_value > 0),
  current_value double precision not null default 0 check (current_value >= 0),
  unit text not null default 'units',
  deadline text,
  status text not null default 'Active' check (status in ('Active','Completed','Paused','Cancelled')),
  visibility text not null default 'community' check (visibility in ('private','community','public')),
  is_challenge integer not null default 0,
  is_demo integer not null default 0,
  completed_at timestamptz,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

create table if not exists public.habits (
  id text primary key,
  member_id text not null references public.profiles(id) on delete cascade,
  name text not null,
  description text,
  color text not null default '#a1a1aa',
  target_per_week integer not null default 7 check (target_per_week between 1 and 7),
  is_demo integer not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null,
  updated_at timestamptz not null
);
create index if not exists idx_habits_member on public.habits(member_id);

create table if not exists public.habit_checkins (
  id text primary key,
  habit_id text not null references public.habits(id) on delete cascade,
  member_id text not null references public.profiles(id) on delete cascade,
  checkin_date text not null,
  created_at timestamptz not null,
  unique (habit_id, checkin_date)
);
create index if not exists idx_habit_checkins_member on public.habit_checkins(member_id, checkin_date);

create table if not exists public.budgets (
  id text primary key,
  member_id text not null references public.profiles(id) on delete cascade,
  category text not null,
  monthly_limit double precision not null check (monthly_limit > 0),
  currency text not null default 'INR' check (currency in ('INR','USD')),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  unique (member_id, category)
);

create table if not exists public.recurring_expenses (
  id text primary key,
  member_id text not null references public.profiles(id) on delete cascade,
  project_id text references public.projects(id) on delete set null,
  category text not null,
  amount double precision not null check (amount > 0),
  currency text not null check (currency in ('INR','USD')),
  payment_method text not null,
  description text not null,
  frequency text not null check (frequency in ('weekly','monthly','yearly')),
  next_date text not null,
  end_date text,
  is_active integer not null default 1,
  last_run_date text,
  created_at timestamptz not null,
  updated_at timestamptz not null
);
create index if not exists idx_recurring_member on public.recurring_expenses(member_id, is_active);

-- ---------------------------------------------------------------------------
-- Achievements, leaderboards, exchange rates, configuration, logs
-- ---------------------------------------------------------------------------
create table if not exists public.achievements (
  id text primary key,
  code text not null unique,
  title text not null,
  description text not null,
  icon text not null,
  xp integer not null default 0,
  tier text not null default 'bronze'
);

create table if not exists public.member_achievements (
  member_id text not null references public.profiles(id) on delete cascade,
  achievement_id text not null references public.achievements(id) on delete cascade,
  earned_at timestamptz not null,
  primary key (member_id, achievement_id)
);

create table if not exists public.leaderboard_periods (
  id text primary key,
  period_type text not null check (period_type in ('daily','weekly','monthly','season')),
  period_key text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  label text not null,
  finalized_at timestamptz,
  finalized_by text references public.profiles(id) on delete set null,
  created_at timestamptz not null,
  unique (period_type, period_key)
);

create table if not exists public.leaderboard_snapshots (
  id text primary key,
  period_id text not null references public.leaderboard_periods(id) on delete cascade,
  metric text not null,
  member_id text not null references public.profiles(id) on delete cascade,
  rank integer not null,
  revenue double precision not null default 0,
  expenses double precision not null default 0,
  profit double precision not null default 0,
  margin double precision not null default 0,
  tasks_completed integer not null default 0,
  consistency integer not null default 0,
  clients integer not null default 0,
  goals_completed integer not null default 0,
  productivity double precision not null default 0,
  hours double precision not null default 0,
  score double precision not null default 0,
  rank_change integer,
  created_at timestamptz not null,
  unique (period_id, metric, member_id)
);

create table if not exists public.exchange_rates (
  id text primary key,
  base text not null,
  quote text not null,
  rate double precision not null check (rate > 0),
  rate_date text not null,
  source text not null,
  fetched_at timestamptz not null,
  unique (base, quote, rate_date)
);

create table if not exists public.notifications (
  id text primary key,
  member_id text not null references public.profiles(id) on delete cascade,
  type text not null,
  title text not null,
  body text not null,
  link text,
  is_read integer not null default 0,
  created_at timestamptz not null
);
create index if not exists idx_notifications_member on public.notifications(member_id, is_read);

create table if not exists public.notification_preferences (
  member_id text primary key references public.profiles(id) on delete cascade,
  proof_updates integer not null default 1,
  deadlines integer not null default 1,
  leaderboard integer not null default 1,
  achievements integer not null default 1,
  community integer not null default 1,
  email_enabled integer not null default 0,
  updated_at timestamptz not null
);

create table if not exists public.audit_logs (
  id text primary key,
  actor_id text references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  details text,
  ip text,
  created_at timestamptz not null
);
create index if not exists idx_audit_created on public.audit_logs(created_at);

create table if not exists public.community_events (
  id text primary key,
  member_id text references public.profiles(id) on delete set null,
  event_type text not null,
  title text not null,
  body text not null,
  link text,
  is_public integer not null default 0,
  created_at timestamptz not null
);

create table if not exists public.community_comments (
  id text primary key,
  event_id text not null references public.community_events(id) on delete cascade,
  member_id text not null references public.profiles(id) on delete cascade,
  body text not null,
  created_at timestamptz not null
);
create index if not exists idx_community_comments_event on public.community_comments(event_id, created_at);

create table if not exists public.community_likes (
  event_id text not null references public.community_events(id) on delete cascade,
  member_id text not null references public.profiles(id) on delete cascade,
  kind text not null default 'like' check (kind in ('like','celebrate')),
  created_at timestamptz not null,
  primary key (event_id, member_id)
);

create table if not exists public.app_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null,
  updated_by text references public.profiles(id) on delete set null
);

create table if not exists public.security_events (
  id text primary key,
  member_id text references public.profiles(id) on delete set null,
  event_type text not null,
  detail text,
  ip text,
  created_at timestamptz not null
);
create index if not exists idx_security_created on public.security_events(created_at);
