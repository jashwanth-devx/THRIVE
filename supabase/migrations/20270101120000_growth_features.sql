-- Additive features. Existing personal records and identity roles are untouched.
alter table public.habit_measurements add column client_request_id text;
create unique index habit_measurements_request_key on public.habit_measurements(member_id,client_request_id)
  where client_request_id is not null;
alter table public.life_goals add column reward_completed_at timestamptz;
create function public.life_goal_completion_time() returns trigger language plpgsql
set search_path=public,pg_temp as $$
begin
  if new.progress < new.target then new.reward_completed_at=null;
  elsif TG_OP='INSERT' then new.reward_completed_at=now();
  elsif old.progress < old.target then new.reward_completed_at=now();
  else new.reward_completed_at=coalesce(old.reward_completed_at,old.updated_at);
  end if;
  return new;
end; $$;
revoke all on function public.life_goal_completion_time() from public,anon,authenticated;
create trigger life_goal_completion_time before insert or update on public.life_goals
  for each row execute function public.life_goal_completion_time();
create table public.life_profile_details (
  member_id text primary key references public.profiles(id),
  details jsonb not null default '{}'::jsonb,
  onboarding_complete boolean not null default false,
  show_avatar boolean not null default false,
  updated_at timestamptz not null default now()
);
create table public.life_focus_sessions (
  id text primary key, member_id text not null references public.profiles(id),
  minutes integer not null check(minutes between 1 and 180),
  started_at timestamptz not null default now(), finished_at timestamptz, cancelled_at timestamptz, paused_at timestamptz,
  focus_id text unique references public.life_focus(id)
);
create table public.life_annual_goals (
  id text primary key, member_id text not null references public.profiles(id),
  target numeric(18,2) not null check(target>0), currency text not null check(currency in ('INR','USD')),
  start_date date not null, deadline date not null check(deadline>=start_date),
  archived_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.life_meals (
  id text primary key, member_id text not null references public.profiles(id),
  day date not null, food text not null, servings numeric not null check(servings>0),
  calories numeric not null check(calories>=0), protein numeric not null check(protein>=0),
  created_at timestamptz not null default now()
);
create table public.life_streak_restores (
  id text primary key, member_id text not null references public.profiles(id),
  tracker text not null check(tracker in ('habit','journal')), tracker_id text,
  day date not null, allowance_month date not null, created_at timestamptz not null default now(),
  unique(member_id,day)
);
create index on public.life_streak_restores(member_id,allowance_month);
create table public.life_xp_events (
  member_id text not null references public.profiles(id), event_key text not null,
  kind text not null, day date not null, xp integer not null check(xp>0),
  active boolean not null default true, created_at timestamptz not null default now(),
  primary key(member_id,event_key)
);
create index on public.life_xp_events(member_id,day) where active;
create table public.life_badge_catalog (
  code text primary key, title text not null, metric text not null, threshold numeric not null,
  showcase_allowed boolean not null default true
);
create table public.life_earned_badges (
  member_id text not null references public.profiles(id), code text not null references public.life_badge_catalog(code),
  earned_at timestamptz not null default now(), showcase_position integer check(showcase_position between 0 and 5),
  primary key(member_id,code)
);
create unique index on public.life_earned_badges(member_id,showcase_position) where showcase_position is not null;

insert into public.life_badge_catalog(code,title,metric,threshold,showcase_allowed) values
 ('habit_1','First Step','habits',1,true),('habit_10','Ten Habits','habits',10,true),
 ('habit_100','Consistency Master','habits',100,true),('habit_500','Habit Veteran','habits',500,true),
 ('streak_3','Three Days Strong','streak',3,true),('streak_7','Seven Days Strong','streak',7,true),
 ('streak_30','Unbreakable','streak',30,true),('streak_90','Ninety Days','streak',90,true),
 ('fitness_1','First Workout','fitness',1,true),('fitness_10','Getting Stronger','fitness',10,true),
 ('fitness_30','Thirty Workouts','fitness',30,true),('fitness_100','Fitness Milestone','fitness',100,true),
 ('water_1','First Hydration Goal','water',1,true),('water_10','Hydration Habit','water',10,true),
 ('water_30','Hydration Month','water',30,true),('focus_1','First Focus Session','focus',1,true),
 ('focus_10','Deep Work','focus',10,true),('focus_50','Focus Master','focus',50,true),
 ('focus_200','Long Focus Practice','focus',200,true),('journal_1','First Reflection','journal',1,true),
 ('journal_7','Reflection Week','journal',7,true),('journal_30','Reflection Month','journal',30,true),
 ('goal_1','First Goal','goals',1,true),('goal_5','Goal Builder','goals',5,true),
 ('goal_20','Milestone Maker','goals',20,true),('routine_1','Daily Finish','routine',1,true),
 ('routine_7','Seven Complete Days','routine',7,true),('routine_30','Routine Builder','routine',30,true),
 ('reading_1','First Reading Goal','reading',1,true),('reading_20','Reading Practice','reading',20,true),
 ('finance_1','First Income','income',1,false),('finance_10k','First ₹10,000','inr_income',10000,false),
 ('savings_1','First Savings Goal','savings',1,false),('savings_half','Savings Milestone','savings_half',1,false),
 ('budget_1','Budget Discipline','budget',1,false),('annual_25','Quarter of Annual Goal','annual_pct',25,false),
 ('annual_50','Half of Annual Goal','annual_pct',50,false),('annual_75','Three Quarters','annual_pct',75,false),
 ('annual_100','Annual Earning Goal Completed','annual_pct',100,false);

-- This function reconciles server-derived events. Stable keys prevent duplicate awards.
-- Deactivated events remain as history and can become active again after a correction.
create function public.refresh_life_rewards(m text) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if m is null then return; end if;
  perform 1 from profiles where id=m for update;
  update life_xp_events set active=false where member_id=m and active;
  with checks as (
    select c.id,c.habit_id,c.checkin_date::date d,h.kind
    from habit_checkins c join habits h on h.id=c.habit_id and h.member_id=c.member_id
    where c.member_id=m and c.archived_at is null
      and c.checkin_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
  ), routine as (
    select distinct c.d from checks c where
      exists(select 1 from habits h where h.member_id=m and h.archived_at is null
        and h.target_period='daily' and (h.start_date is null or h.start_date<=c.d)
        and (h.end_date is null or h.end_date>=c.d) and (extract(isodow from c.d)::int-1)=any(h.schedule_days))
      and not exists(select 1 from habits h where h.member_id=m and h.archived_at is null
        and h.target_period='daily' and (h.start_date is null or h.start_date<=c.d)
        and (h.end_date is null or h.end_date>=c.d) and (extract(isodow from c.d)::int-1)=any(h.schedule_days)
        and not exists(select 1 from checks x where x.habit_id=h.id and x.d=c.d))
  ), candidates as (
    select 'habit:'||id k,'habit' kind,d,10 xp from checks
    union all select 'fitness:'||id,'fitness',d,5 from checks where kind='exercise'
    union all select 'water:'||id,'water',d,0 from checks where kind='water'
    union all select 'reading:'||id,'reading',d,0 from checks where kind='reading'
    union all select 'routine:'||d,'routine',d,10 from routine
    union all select 'focus:'||s.id,'focus',f.day,5 from life_focus_sessions s join life_focus f on f.id=s.focus_id
      where s.member_id=m and s.finished_at is not null
    union all select 'journal:'||day,'journal',day,5 from life_journal
      where member_id=m and archived_at is null and (trim(reflection)<>'' or trim(notes)<>'' or trim(gratitude)<>'') group by day
    union all select 'goal:'||g.id,'goal',((coalesce(g.reward_completed_at,g.updated_at) at time zone coalesce(p.timezone,'UTC'))::date),25
      from life_goals g join profiles p on p.id=g.member_id where g.member_id=m and g.archived_at is null and g.progress>=g.target
    union all select 'money:'||d,'money',d,5 from (
      select day d from life_money where member_id=m and archived_at is null
      union select original_date::date from transactions where member_id=m and type in ('income','expense')
        and status='Verified' and original_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    ) financial
  )
  insert into life_xp_events(member_id,event_key,kind,day,xp,active)
    select m,k,kind,d,xp,true from candidates where xp>0
    on conflict(member_id,event_key) do update set active=true,xp=excluded.xp,day=excluded.day,kind=excluded.kind;
  -- Zero-XP milestones are evaluated from source records directly.
  with checks as (select h.kind from habit_checkins c join habits h on h.id=c.habit_id and h.member_id=c.member_id where c.member_id=m and c.archived_at is null),
  active_events as (select * from life_xp_events where member_id=m and active),
  days as (select distinct day from active_events where kind='habit'),
  islands as (select day-(row_number() over(order by day))::int grp from days),
  income as (
    select coalesce(sum(amount) filter(where currency='INR'),0) n
    from (
      select amount,currency,day from life_money where member_id=m and archived_at is null and kind='income'
      union all select original_amount,original_currency,original_date::date from transactions
        where member_id=m and type='income' and status='Verified' and original_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    ) i
  ), metrics as (
    select 'habits' metric,count(*)::numeric n from active_events where kind='habit'
    union all select 'streak',coalesce(max(n),0) from (select count(*) n from islands group by grp) x
    union all select 'fitness',count(*) from active_events where kind='fitness'
    union all select 'focus',count(*) from active_events where kind='focus'
    union all select 'journal',count(*) from active_events where kind='journal'
    union all select 'goals',count(*) from active_events where kind='goal'
    union all select 'routine',count(*) from active_events where kind='routine'
    union all select 'water',count(*) from checks where kind='water'
    union all select 'reading',count(*) from checks where kind='reading'
    union all select 'income',count(*) from life_money where member_id=m and archived_at is null and kind='income'
    union all select 'inr_income',n from income
    union all select 'savings',count(*) from life_savings where member_id=m and archived_at is null
    union all select 'savings_half',count(*) from life_savings where member_id=m and archived_at is null and saved>=target/2
    union all select 'budget',count(*) from budgets b where b.member_id=m and b.archived_at is null
      and exists(select 1 from life_money l where l.member_id=m and l.archived_at is null and l.kind='expense'
        and l.category=b.category and l.currency=b.currency)
      and (select coalesce(sum(l.amount),0) from life_money l where l.member_id=m and l.archived_at is null
        and l.kind='expense' and l.category=b.category and l.currency=b.currency
        and l.day>=date_trunc('month',now())::date) <= b.monthly_limit
    union all select 'annual_pct',coalesce(max(100*(
      select coalesce(sum(i.amount),0) from (
        select amount,currency,day from life_money where member_id=m and archived_at is null and kind='income'
        union all select original_amount,original_currency,original_date::date from transactions
          where member_id=m and type='income' and status='Verified' and original_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      ) i where i.currency=g.currency and i.day between g.start_date and g.deadline
    )/g.target),0) from life_annual_goals g where g.member_id=m and g.archived_at is null
  )
  insert into life_earned_badges(member_id,code)
    select m,c.code from life_badge_catalog c join metrics v on v.metric=c.metric and v.n>=c.threshold
    on conflict(member_id,code) do nothing;
end; $$;
revoke all on function public.refresh_life_rewards(text) from public,anon,authenticated;

create function public.life_reward_trigger() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if TG_OP='DELETE' then perform refresh_life_rewards(old.member_id);return old; end if;
  if TG_OP='UPDATE' and old.member_id is distinct from new.member_id then perform refresh_life_rewards(old.member_id);end if;
  perform refresh_life_rewards(new.member_id);return new;
end; $$;
revoke all on function public.life_reward_trigger() from public,anon,authenticated;
do $$ declare t text; begin
  foreach t in array array['habits','habit_checkins','life_focus_sessions','life_journal','life_goals','life_money',
    'transactions','life_savings','life_annual_goals','budgets'] loop
    execute format('create trigger life_rewards_refresh after insert or update or delete on public.%I for each row execute function public.life_reward_trigger()',t);
  end loop;
  foreach t in array array['life_profile_details','life_focus_sessions','life_annual_goals','life_meals',
    'life_streak_restores','life_xp_events','life_earned_badges'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
    execute format('create policy %I on public.%I for select to authenticated using (member_id=public.current_profile_id() and public.is_active_life_member())',t||'_owner_read',t);
    execute format('grant select on public.%I to authenticated',t);
  end loop;
end; $$;
alter table public.life_badge_catalog enable row level security;
revoke all on public.life_badge_catalog from public,anon,authenticated;
-- Backfill derived history only. No source records are changed.
select public.refresh_life_rewards(id) from public.profiles where status='active';
