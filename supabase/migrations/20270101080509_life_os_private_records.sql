-- Additive Life OS schema. Apply only after review and testing in a staging database.
-- The Express server owns writes. Direct Data API access cannot change derived scores
-- or financial verification state.
revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

alter table public.habits
  add column if not exists category text not null default 'Personal development',
  add column if not exists kind text not null default 'check'
    check (kind in ('check','water','exercise','reading','sleep','meditation','walking','custom')),
  add column if not exists measurement_unit text not null default 'times',
  add column if not exists target_amount numeric not null default 1 check (target_amount > 0),
  add column if not exists schedule_days integer[] not null default array[0,1,2,3,4,5,6],
  add column if not exists target_period text not null default 'daily' check (target_period in ('daily','weekly')),
  add column if not exists start_date date,
  add column if not exists end_date date,
  add column if not exists visual_style text not null default 'auto',
  add column if not exists reminder_time time;

create table if not exists public.habit_measurements (
  id text primary key, member_id text not null references public.profiles(id),
  habit_id text not null references public.habits(id), day date not null,
  amount numeric not null check (amount > 0), detail text not null default '',
  created_at timestamptz not null default now(), archived_at timestamptz
);
create index if not exists habit_measurements_member_day on public.habit_measurements(member_id,day);
create table if not exists public.life_journal (
  id text primary key, member_id text not null references public.profiles(id),
  day date not null, reflection text not null default '', gratitude text not null default '',
  notes text not null default '', archived_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.life_focus (
  id text primary key, member_id text not null references public.profiles(id),
  day date not null, minutes integer not null check (minutes > 0 and minutes <= 1440),
  label text not null default '', created_at timestamptz not null default now()
);
create table if not exists public.life_goals (
  id text primary key, member_id text not null references public.profiles(id),
  title text not null, period text not null check (period in ('weekly','monthly')),
  target numeric not null check (target > 0), progress numeric not null default 0 check (progress >= 0),
  habit_id text references public.habits(id), start_date date not null, archived_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.life_money (
  id text primary key, member_id text not null references public.profiles(id),
  kind text not null check (kind in ('income','expense')), amount numeric(18,2) not null check (amount > 0),
  currency text not null check (currency in ('INR','USD')), category text not null,
  day date not null, description text not null default '', payment_method text not null default '',
  archived_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.life_savings (
  id text primary key, member_id text not null references public.profiles(id),
  title text not null, target numeric(18,2) not null check (target > 0),
  saved numeric(18,2) not null default 0 check (saved >= 0),
  currency text not null check (currency in ('INR','USD')), due_date date,
  archived_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.life_preferences (
  member_id text primary key references public.profiles(id), widgets text[] not null default array[]::text[],
  focus_minutes integer not null default 25 check (focus_minutes between 1 and 180),
  break_minutes integer not null default 5 check (break_minutes between 1 and 60),
  reminders_enabled boolean not null default false, routine_time time,
  leaderboard_opt_in boolean not null default false, artwork text not null default 'city',
  updated_at timestamptz not null default now()
);
create index if not exists life_money_member_day on public.life_money(member_id,day);
create index if not exists life_focus_member_day on public.life_focus(member_id,day);
create index if not exists life_journal_member_day on public.life_journal(member_id,day);
create index if not exists life_goals_member on public.life_goals(member_id);
create index if not exists life_savings_member on public.life_savings(member_id);
do $$
declare t text;
begin
  foreach t in array array['habit_measurements','life_journal','life_focus','life_goals','life_money','life_savings','life_preferences'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (member_id = public.current_profile_id() and public.is_approved_member())', t || '_owner_read', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
-- Policy helpers are required by the owner-read policies.
grant execute on function public.current_profile_id(), public.is_approved_member() to authenticated;

alter table public.budgets add column if not exists archived_at timestamptz;

-- Tokens are encrypted by the server and never returned to the browser.
create table if not exists public.life_spotify_tokens (
  member_id text primary key references public.profiles(id),
  ciphertext text not null, updated_at timestamptz not null default now()
);
alter table public.life_spotify_tokens enable row level security;
revoke all on public.life_spotify_tokens from anon, authenticated;
