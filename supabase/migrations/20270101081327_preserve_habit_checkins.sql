-- Retain original check-ins when an activity is corrected or undone.
alter table public.habit_checkins add column if not exists archived_at timestamptz;
