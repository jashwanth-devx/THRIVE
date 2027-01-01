-- Record user-entered savings balances over time for private trend reports.
create table if not exists public.life_savings_events (
  id text primary key,
  member_id text not null references public.profiles(id),
  savings_id text not null references public.life_savings(id),
  saved numeric(18,2) not null check (saved >= 0),
  currency text not null check (currency in ('INR','USD')),
  recorded_at timestamptz not null default now()
);
create index if not exists life_savings_events_member_date on public.life_savings_events(member_id,recorded_at);
alter table public.life_savings_events enable row level security;
revoke all on public.life_savings_events from anon, authenticated;
create policy life_savings_events_owner_read on public.life_savings_events
  for select to authenticated using (member_id=public.current_profile_id() and public.is_approved_member());
grant select on public.life_savings_events to authenticated;
