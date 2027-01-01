-- THRIVE — Row Level Security, safe public views and private storage buckets.
-- The Express API uses the service-role key on the server only. RLS below is a second
-- layer: it blocks direct anon/authenticated Supabase access to private records and
-- limits every member to their own rows. Never put the service-role key in the frontend.

-- ---------------------------------------------------------------------------
-- Helpers (security definer so policies can read the caller's profile safely)
-- ---------------------------------------------------------------------------
create or replace function public.current_profile_id()
returns text
language sql stable security definer set search_path = public
as $$
  select id from public.profiles where auth_user_id = auth.uid() limit 1;
$$;

create or replace function public.is_approved_member()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where auth_user_id = auth.uid()
      and status = 'active'
      and approval_status = 'approved'
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where auth_user_id = auth.uid()
      and status = 'active'
      and approval_status = 'approved'
      and role in ('owner','admin')
  );
$$;

-- Project helpers use security definer to avoid recursive RLS checks between
-- projects and project_members.
create or replace function public.is_project_member(pid text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.project_members
    where project_id = pid and member_id = public.current_profile_id()
  );
$$;

create or replace function public.is_project_owner(pid text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.projects
    where id = pid and owner_id = public.current_profile_id()
  );
$$;

-- Enable RLS on every table.
do $$
declare t text;
begin
  foreach t in array array[
    'profiles','sessions','password_resets','invitations','projects','project_members',
    'transactions','transaction_proofs','verification_reviews','verification_flags',
    'disputes','correction_requests','activities','tasks','goals','habits','habit_checkins',
    'budgets','recurring_expenses','achievements','member_achievements','leaderboard_periods',
    'leaderboard_snapshots','exchange_rates','notifications','notification_preferences',
    'audit_logs','community_events','community_comments','community_likes','app_settings',
    'security_events'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Deny anonymous access by default: no policies are created for the anon role on private tables.
-- Approved members can read/update their own profile, admins can read all.
drop policy if exists "profiles_select_own_or_admin" on public.profiles;
create policy "profiles_select_own_or_admin" on public.profiles
  for select to authenticated using ((auth_user_id = auth.uid() and public.is_approved_member()) or public.is_admin());

-- Column grants below stop authenticated users from updating role, status,
-- approval_status, email, auth_user_id or password_hash on their own profile.
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated using (auth_user_id = auth.uid())
  with check (auth_user_id = auth.uid());

-- Admin-only configuration, invitations and logs.
drop policy if exists "invitations_admin_all" on public.invitations;
create policy "invitations_admin_all" on public.invitations
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "app_settings_admin_all" on public.app_settings;
create policy "app_settings_admin_all" on public.app_settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "audit_logs_admin_read" on public.audit_logs;
create policy "audit_logs_admin_read" on public.audit_logs
  for select to authenticated using (public.is_admin());

drop policy if exists "security_events_admin_read" on public.security_events;
create policy "security_events_admin_read" on public.security_events
  for select to authenticated using (public.is_admin());

-- Direct client access to sessions/password resets/token hashes is never allowed.
-- (No policies are created; only the server with the service-role key can use them.)

-- Private financial records: members see their own rows; admins can review all.
do $$
declare t text;
begin
  foreach t in array array[
    'transactions','activities','tasks','goals','habits','habit_checkins','budgets',
    'recurring_expenses','member_achievements','notification_preferences'
  ] loop
    execute format('drop policy if exists "%s_select_own_or_admin" on public.%I', t, t);
    execute format('create policy "%s_select_own_or_admin" on public.%I for select to authenticated using ((member_id = public.current_profile_id() and public.is_approved_member()) or public.is_admin())', t, t);
    execute format('drop policy if exists "%s_insert_own" on public.%I', t, t);
    execute format('create policy "%s_insert_own" on public.%I for insert to authenticated with check (member_id = public.current_profile_id() and public.is_approved_member())', t, t);
    execute format('drop policy if exists "%s_update_own" on public.%I', t, t);
    execute format('create policy "%s_update_own" on public.%I for update to authenticated using ((member_id = public.current_profile_id() and public.is_approved_member()) or public.is_admin()) with check ((member_id = public.current_profile_id() and public.is_approved_member()) or public.is_admin())', t, t);
    execute format('drop policy if exists "%s_delete_own" on public.%I', t, t);
    execute format('create policy "%s_delete_own" on public.%I for delete to authenticated using ((member_id = public.current_profile_id() and public.is_approved_member()) or public.is_admin())', t, t);
  end loop;
end $$;

-- Proof metadata follows transaction ownership.
drop policy if exists "transaction_proofs_select" on public.transaction_proofs;
create policy "transaction_proofs_select" on public.transaction_proofs
  for select to authenticated using (
    exists (
      select 1 from public.transactions t
      where t.id = transaction_proofs.transaction_id
        and ((t.member_id = public.current_profile_id() and public.is_approved_member()) or public.is_admin())
    )
  );
drop policy if exists "transaction_proofs_insert" on public.transaction_proofs;
create policy "transaction_proofs_insert" on public.transaction_proofs
  for insert to authenticated with check (
    public.is_approved_member() and exists (
      select 1 from public.transactions t
      where t.id = transaction_proofs.transaction_id
        and (t.member_id = public.current_profile_id() or public.is_admin())
    )
  );
drop policy if exists "transaction_proofs_admin_update" on public.transaction_proofs;
create policy "transaction_proofs_admin_update" on public.transaction_proofs
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Review/flag/dispute/correction tables: owner of the transaction or an admin.
do $$
declare t text;
begin
  foreach t in array array['disputes','correction_requests'] loop
    execute format('drop policy if exists "%s_select" on public.%I', t, t);
    execute format('create policy "%s_select" on public.%I for select to authenticated using ((member_id = public.current_profile_id() and public.is_approved_member()) or public.is_admin())', t, t);
    execute format('drop policy if exists "%s_insert" on public.%I', t, t);
    execute format('create policy "%s_insert" on public.%I for insert to authenticated with check (member_id = public.current_profile_id() and public.is_approved_member())', t, t);
  end loop;
end $$;

drop policy if exists "verification_reviews_select" on public.verification_reviews;
create policy "verification_reviews_select" on public.verification_reviews
  for select to authenticated using (
    public.is_admin() or (public.is_approved_member() and exists (select 1 from public.transactions t where t.id = transaction_id and t.member_id = public.current_profile_id()))
  );
drop policy if exists "verification_reviews_admin_write" on public.verification_reviews;
create policy "verification_reviews_admin_write" on public.verification_reviews
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "verification_flags_select" on public.verification_flags;
create policy "verification_flags_select" on public.verification_flags
  for select to authenticated using (
    public.is_admin() or (public.is_approved_member() and exists (select 1 from public.transactions t where t.id = transaction_id and t.member_id = public.current_profile_id()))
  );
drop policy if exists "verification_flags_admin_write" on public.verification_flags;
create policy "verification_flags_admin_write" on public.verification_flags
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Projects: public projects are readable by approved members; owners/admins manage them.
drop policy if exists "projects_select" on public.projects;
create policy "projects_select" on public.projects
  for select to authenticated using (public.is_approved_member() and (is_public = 1 or owner_id = public.current_profile_id() or public.is_admin() or public.is_project_member(id)));
drop policy if exists "projects_write" on public.projects;
create policy "projects_write" on public.projects
  for all to authenticated using (owner_id = public.current_profile_id() or public.is_admin()) with check (owner_id = public.current_profile_id() or public.is_admin());

drop policy if exists "project_members_select" on public.project_members;
create policy "project_members_select" on public.project_members
  for select to authenticated using (public.is_approved_member() and (member_id = public.current_profile_id() or public.is_admin() or public.is_project_owner(project_id)));
drop policy if exists "project_members_admin_write" on public.project_members;
create policy "project_members_admin_write" on public.project_members
  for all to authenticated using (public.is_admin() or public.is_project_owner(project_id)) with check (public.is_admin() or public.is_project_owner(project_id));

-- Notifications are private to the member; admins can create them through the server.
drop policy if exists "notifications_select_own" on public.notifications;
create policy "notifications_select_own" on public.notifications
  for select to authenticated using ((member_id = public.current_profile_id() and public.is_approved_member()) or public.is_admin());
drop policy if exists "notifications_update_own" on public.notifications;
create policy "notifications_update_own" on public.notifications
  for update to authenticated using ((member_id = public.current_profile_id() and public.is_approved_member()) or public.is_admin())
  with check ((member_id = public.current_profile_id() and public.is_approved_member()) or public.is_admin());
drop policy if exists "notifications_delete_own" on public.notifications;
create policy "notifications_delete_own" on public.notifications
  for delete to authenticated using ((member_id = public.current_profile_id() and public.is_approved_member()) or public.is_admin());

-- Leaderboards: members can read snapshots/periods; only admins can write.
drop policy if exists "leaderboard_periods_read" on public.leaderboard_periods;
create policy "leaderboard_periods_read" on public.leaderboard_periods
  for select to authenticated using (public.is_approved_member() or public.is_admin());
drop policy if exists "leaderboard_periods_admin_write" on public.leaderboard_periods;
create policy "leaderboard_periods_admin_write" on public.leaderboard_periods
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "leaderboard_snapshots_read" on public.leaderboard_snapshots;
create policy "leaderboard_snapshots_read" on public.leaderboard_snapshots
  for select to authenticated using (public.is_approved_member() or public.is_admin());
drop policy if exists "leaderboard_snapshots_admin_write" on public.leaderboard_snapshots;
create policy "leaderboard_snapshots_admin_write" on public.leaderboard_snapshots
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "exchange_rates_read" on public.exchange_rates;
create policy "exchange_rates_read" on public.exchange_rates
  for select to authenticated using (public.is_approved_member() or public.is_admin());

drop policy if exists "achievements_read" on public.achievements;
create policy "achievements_read" on public.achievements
  for select to authenticated using (true);

-- Community: approved members see public feed entries and can create own comments/likes.
drop policy if exists "community_events_select" on public.community_events;
create policy "community_events_select" on public.community_events
  for select to authenticated using (public.is_approved_member() and (is_public = 1 or member_id = public.current_profile_id() or public.is_admin()));
drop policy if exists "community_events_insert" on public.community_events;
create policy "community_events_insert" on public.community_events
  for insert to authenticated with check (member_id = public.current_profile_id() and public.is_approved_member());

drop policy if exists "community_comments_select" on public.community_comments;
create policy "community_comments_select" on public.community_comments
  for select to authenticated using (public.is_approved_member());
drop policy if exists "community_comments_insert" on public.community_comments;
create policy "community_comments_insert" on public.community_comments
  for insert to authenticated with check (member_id = public.current_profile_id() and public.is_approved_member());
drop policy if exists "community_comments_delete" on public.community_comments;
create policy "community_comments_delete" on public.community_comments
  for delete to authenticated using (member_id = public.current_profile_id() or public.is_admin());

drop policy if exists "community_likes_select" on public.community_likes;
create policy "community_likes_select" on public.community_likes
  for select to authenticated using (public.is_approved_member());
drop policy if exists "community_likes_insert" on public.community_likes;
create policy "community_likes_insert" on public.community_likes
  for insert to authenticated with check (member_id = public.current_profile_id() and public.is_approved_member());
drop policy if exists "community_likes_delete" on public.community_likes;
create policy "community_likes_delete" on public.community_likes
  for delete to authenticated using (member_id = public.current_profile_id() or public.is_admin());

-- ---------------------------------------------------------------------------
-- Table privileges. RLS still decides which rows are visible. Anonymous users
-- get no table access; they can only read the safe public views below.
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
-- Profiles never expose the password hash or auth mapping to browser clients,
-- and members may only update safe personal fields on their own row.
revoke all on table public.profiles from authenticated;
grant select (id, email, display_name, username, bio, avatar_color, avatar_url, cover_url, social_links,
  role, status, approval_status, onboarding_completed, theme, display_currency, timezone, public_profile,
  xp, streak_current, streak_best, last_activity_date, joined_at, updated_at)
  on public.profiles to authenticated;
grant update (display_name, username, bio, avatar_color, avatar_url, cover_url, social_links, theme,
  display_currency, timezone, public_profile, onboarding_completed, updated_at)
  on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- Safe public views: only intentionally public fields for public pages.
-- Grant these to anon and authenticated; the underlying tables remain private.
-- ---------------------------------------------------------------------------
create or replace view public.public_profiles as
  select id, display_name, username, bio, avatar_color, avatar_url, cover_url, social_links,
         role, joined_at, public_profile
  from public.profiles
  where public_profile = 1 and status = 'active' and approval_status = 'approved' and is_demo = 0;

create or replace view public.public_leaderboard as
  select lp.period_type, lp.period_key, lp.label, lp.finalized_at,
         s.metric, s.rank, p.username, p.display_name, p.avatar_color, p.public_profile,
         s.revenue, s.expenses, s.profit, s.margin, s.tasks_completed, s.consistency,
         s.clients, s.goals_completed, s.productivity, s.hours, s.score, s.rank_change
  from public.leaderboard_snapshots s
  join public.leaderboard_periods lp on lp.id = s.period_id
  join public.profiles p on p.id = s.member_id
  where lp.finalized_at is not null
    and p.public_profile = 1 and p.status = 'active' and p.approval_status = 'approved' and p.is_demo = 0
    and s.metric in ('profit','revenue','performance');

create or replace view public.public_community_feed as
  select ce.id, ce.event_type, ce.title, ce.body, ce.link, ce.created_at,
         p.display_name, p.username, p.avatar_color
  from public.community_events ce
  left join public.profiles p on p.id = ce.member_id
  where ce.is_public = 1;

revoke all on public.public_profiles, public.public_leaderboard, public.public_community_feed from public;
grant select on public.public_profiles, public.public_leaderboard, public.public_community_feed to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Private storage buckets and object policies
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('proofs', 'proofs', false, 8388608, array['image/png','image/jpeg','image/webp','application/pdf']),
  ('avatars', 'avatars', true, 2097152, array['image/png','image/jpeg','image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Proof objects are private. Path format: <transaction_id>/<file>.
drop policy if exists "proofs_select_owner_or_admin" on storage.objects;
create policy "proofs_select_owner_or_admin" on storage.objects
  for select to authenticated using (
    bucket_id = 'proofs' and (
      public.is_admin() or exists (
        select 1 from public.transactions t
        where t.id = split_part(name, '/', 1) and t.member_id = public.current_profile_id()
      )
    )
  );

drop policy if exists "proofs_insert_owner" on storage.objects;
create policy "proofs_insert_owner" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'proofs' and public.is_approved_member() and exists (
      select 1 from public.transactions t
      where t.id = split_part(name, '/', 1) and t.member_id = public.current_profile_id()
    )
  );

drop policy if exists "proofs_delete_owner_or_admin" on storage.objects;
create policy "proofs_delete_owner_or_admin" on storage.objects
  for delete to authenticated using (
    bucket_id = 'proofs' and (
      public.is_admin() or exists (
        select 1 from public.transactions t
        where t.id = split_part(name, '/', 1) and t.member_id = public.current_profile_id()
      )
    )
  );

-- Avatars are public read, owner-only write under <profile_id>/...
drop policy if exists "avatars_public_read" on storage.objects;
create policy "avatars_public_read" on storage.objects
  for select using (bucket_id = 'avatars');

drop policy if exists "avatars_owner_write" on storage.objects;
create policy "avatars_owner_write" on storage.objects
  for insert to authenticated with check (bucket_id = 'avatars' and split_part(name, '/', 1) = public.current_profile_id());

drop policy if exists "avatars_owner_update" on storage.objects;
create policy "avatars_owner_update" on storage.objects
  for update to authenticated using (bucket_id = 'avatars' and split_part(name, '/', 1) = public.current_profile_id());
