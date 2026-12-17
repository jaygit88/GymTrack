-- GymTrack in Supabase: your data, copied from the phone, for Claude to read (and to leave changes
-- in the inbox). Paste this whole file into your project's SQL Editor and run it once. Running it
-- again is safe: it creates what is missing and replaces the sync function and the views.
--
-- The phone stays the source of truth: it replaces your rows in one go after each change
-- (gymtrack_sync below). Claude reads the tables and views, and writes only to `inbox`: the app
-- shows each new row as a card you apply or dismiss. Every row belongs to one signed-in user, and
-- row-level security keeps it that way for the app's key.

create table if not exists profile_state (
  user_id uuid primary key references auth.users on delete cascade,
  doc jsonb not null,
  unit text,
  synced_at timestamptz not null default now()
);
comment on table profile_state is 'The whole GymTrack profile as the phone holds it (JSON), for anything the other tables do not cover: targets in doc->nutritionTargets, routines in doc->routines, the weekly plan in doc->week (0 = Sunday), running goal in doc->runGoal. unit is kg or lb, the weights in every table are in it.';

create table if not exists workouts (
  user_id uuid not null references auth.users on delete cascade,
  id text not null,
  d date not null,
  name text,
  started_at timestamptz,
  minutes int,
  sets int,
  volume numeric,
  hr_avg int,
  kcal int,
  routine_id text,
  primary key (user_id, id)
);
comment on table workouts is 'Strength workouts, one row each: d is the day, sets the working sets done, volume the weight x reps total, hr_avg the session heart rate, kcal the calories worked out from it.';

create table if not exists workout_sets (
  user_id uuid not null references auth.users on delete cascade,
  workout_id text not null,
  pos int not null,
  d date not null,
  exercise_id text,
  exercise text,
  set_no int,
  weight numeric,
  reps int,
  seconds int,
  warmup boolean not null default false,
  to_failure boolean not null default false,
  hr_avg int,
  primary key (user_id, workout_id, pos)
);
comment on table workout_sets is 'Every logged set: exercise is the name, weight in the profile unit (added load for bodyweight lifts), warmup sets are marked. Join to workouts on workout_id.';

create table if not exists runs (
  user_id uuid not null references auth.users on delete cascade,
  id text not null,
  d date not null,
  title text,
  km numeric,
  minutes int,
  pace_min_per_km numeric,
  hr_avg int,
  hr_max int,
  kcal int,
  cadence int,
  elevation_m int,
  primary key (user_id, id)
);
comment on table runs is 'Runs from the watch (Samsung Health through Health Connect).';

create table if not exists food_entries (
  user_id uuid not null references auth.users on delete cascade,
  id text not null,
  d date not null,
  meal text,
  food text,
  grams numeric,
  servings numeric,
  kcal int,
  protein numeric,
  carbs numeric,
  fat numeric,
  sugars numeric,
  fibre numeric,
  salt numeric,
  primary key (user_id, id)
);
comment on table food_entries is 'The food diary: meal is breakfast, lunch, dinner, snacks or recovery (after training), or estimate for a day the user estimated instead of logging; nutrients in grams, kcal in kcal, for the amount eaten.';

create table if not exists weigh_ins (
  user_id uuid not null references auth.users on delete cascade,
  d date not null,
  weight numeric not null,
  primary key (user_id, d)
);
comment on table weigh_ins is 'Body weight, one per day, in the profile unit.';

create table if not exists measurements (
  user_id uuid not null references auth.users on delete cascade,
  d date not null,
  part text not null,
  value numeric not null,
  primary key (user_id, d, part)
);
comment on table measurements is 'Body measurements (chest, waist, upper arms and so on) in cm.';

create table if not exists exercise_log (
  user_id uuid not null references auth.users on delete cascade,
  id text not null,
  d date not null,
  name text,
  kcal int,
  primary key (user_id, id)
);
comment on table exercise_log is 'Exercise added by hand on the Nutrition page (padel, a walk), with its calories.';

create table if not exists inbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  kind text not null check (kind in ('food', 'plan', 'weigh_in', 'note')),
  payload jsonb not null,
  status text not null default 'new' check (status in ('new', 'applied', 'dismissed')),
  created_at timestamptz not null default now(),
  handled_at timestamptz
);
comment on table inbox is 'Changes for the GymTrack app to offer: the app shows each new row as a card the person applies or dismisses. Take user_id from profile_state. kind and payload:
food: {"d": "YYYY-MM-DD" (default today), "meal": "breakfast|lunch|dinner|snacks|recovery", "name": text, "kcal": number, "protein": number, "carbs": number, "fat": number}
plan: one of {"kind": "newRoutine", "name": text, "exercises": [{"id" or "name", "sets", "reps", "repsMin", "weight"}], "on": null | {"date": "YYYY-MM-DD"} | {"weekdays": ["Mon", ...]}}, {"kind": "editRoutine", "routineId": text, "exercises": [...], "on": ...} or {"kind": "schedule", "routineId": text, "on": {...}}; exercise ids are in workout_sets.exercise_id and in profile_state.doc->routines.
weigh_in: {"d": "YYYY-MM-DD", "weight": number}
note: {"text": text} for a message the person sees.
Insert with status new; never update other tables, the phone replaces them.';

-- Day by day, what was eaten, burned and trained: the view Claude reaches for first.
create or replace view daily_summary with (security_invoker = true) as
with days as (
  select user_id, d from food_entries union select user_id, d from workouts union select user_id, d from runs
    union select user_id, d from weigh_ins union select user_id, d from exercise_log
)
select days.user_id, days.d,
  (select sum(kcal) from food_entries f where f.user_id = days.user_id and f.d = days.d) as kcal_eaten,
  (select round(sum(protein), 1) from food_entries f where f.user_id = days.user_id and f.d = days.d) as protein_g,
  (select coalesce(sum(kcal), 0) from workouts w where w.user_id = days.user_id and w.d = days.d)
    + (select coalesce(sum(kcal), 0) from runs r where r.user_id = days.user_id and r.d = days.d)
    + (select coalesce(sum(kcal), 0) from exercise_log x where x.user_id = days.user_id and x.d = days.d) as kcal_burned,
  (select count(*) from workouts w where w.user_id = days.user_id and w.d = days.d) as workouts,
  (select round(sum(km), 1) from runs r where r.user_id = days.user_id and r.d = days.d) as run_km,
  (select weight from weigh_ins b where b.user_id = days.user_id and b.d = days.d) as weight
from days;
comment on view daily_summary is 'One row per day with anything logged: calories eaten and protein, calories burned (workouts, runs, exercise added by hand), workouts, km run and the weigh-in.';

-- The best set of each exercise in each workout, for "how is my bench going".
create or replace view exercise_progress with (security_invoker = true) as
select distinct on (s.user_id, s.workout_id, s.exercise_id)
  s.user_id, s.d, s.workout_id, s.exercise_id, s.exercise, s.weight, s.reps,
  round(s.weight * (1 + s.reps / 30.0), 1) as est_1rm
from workout_sets s
where not s.warmup and s.reps > 0
order by s.user_id, s.workout_id, s.exercise_id, s.weight * (1 + s.reps / 30.0) desc;
comment on view exercise_progress is 'Each exercise''s best working set in each workout, with an estimated one-rep max (Epley).';

-- Row-level security: each user sees and changes only their own rows.
do $$
declare t text;
begin
  foreach t in array array['profile_state','workouts','workout_sets','runs','food_entries','weigh_ins','measurements','exercise_log','inbox'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists own_rows on %I', t);
    execute format('create policy own_rows on %I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

-- The phone's sync: replaces all of the signed-in user's rows in one transaction.
create or replace function gymtrack_sync(snapshot jsonb) returns timestamptz
language plpgsql security invoker set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not signed in'; end if;
  insert into profile_state (user_id, doc, unit, synced_at) values (me, snapshot->'doc', snapshot->>'unit', now())
    on conflict (user_id) do update set doc = excluded.doc, unit = excluded.unit, synced_at = now();

  delete from workout_sets where user_id = me;
  delete from workouts where user_id = me;
  insert into workouts select me, x.* from jsonb_to_recordset(coalesce(snapshot->'workouts', '[]')) as x(
    id text, d date, name text, started_at timestamptz, minutes int, sets int, volume numeric, hr_avg int, kcal int, routine_id text);
  insert into workout_sets select me, x.* from jsonb_to_recordset(coalesce(snapshot->'sets', '[]')) as x(
    workout_id text, pos int, d date, exercise_id text, exercise text, set_no int, weight numeric, reps int, seconds int,
    warmup boolean, to_failure boolean, hr_avg int);

  delete from runs where user_id = me;
  insert into runs select me, x.* from jsonb_to_recordset(coalesce(snapshot->'runs', '[]')) as x(
    id text, d date, title text, km numeric, minutes int, pace_min_per_km numeric, hr_avg int, hr_max int, kcal int, cadence int, elevation_m int);

  delete from food_entries where user_id = me;
  insert into food_entries select me, x.* from jsonb_to_recordset(coalesce(snapshot->'food', '[]')) as x(
    id text, d date, meal text, food text, grams numeric, servings numeric, kcal int, protein numeric, carbs numeric, fat numeric,
    sugars numeric, fibre numeric, salt numeric);

  delete from weigh_ins where user_id = me;
  insert into weigh_ins select me, x.* from jsonb_to_recordset(coalesce(snapshot->'weighIns', '[]')) as x(d date, weight numeric);

  delete from measurements where user_id = me;
  insert into measurements select me, x.* from jsonb_to_recordset(coalesce(snapshot->'measurements', '[]')) as x(d date, part text, value numeric);

  delete from exercise_log where user_id = me;
  insert into exercise_log select me, x.* from jsonb_to_recordset(coalesce(snapshot->'exercise', '[]')) as x(id text, d date, name text, kcal int);

  return now();
end $$;
grant execute on function gymtrack_sync(jsonb) to authenticated;

-- Access for the signed-in app. Newer projects do not grant it to tables made in the SQL Editor;
-- the row-level security above still limits every row to its owner.
grant usage on schema public to authenticated;
grant select, insert, update, delete on profile_state, workouts, workout_sets, runs, food_entries,
  weigh_ins, measurements, exercise_log, inbox to authenticated;
grant select on daily_summary, exercise_progress to authenticated;
