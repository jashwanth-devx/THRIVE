-- Personal records require an active identity, with no legacy membership approval gate.
create or replace function public.is_active_life_member()
returns boolean language sql stable security definer set search_path=public
as $$
  select exists(select 1 from public.profiles where auth_user_id=auth.uid() and status='active');
$$;
revoke all on function public.is_active_life_member() from public, anon;
grant execute on function public.is_active_life_member() to authenticated;
do $$
declare t text;
begin
  foreach t in array array['habit_measurements','life_journal','life_focus','life_goals','life_money','life_savings','life_preferences','life_savings_events'] loop
    execute format('alter policy %I on public.%I using (member_id=public.current_profile_id() and public.is_active_life_member())',t || '_owner_read',t);
  end loop;
end $$;
