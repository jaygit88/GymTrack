# Claude & Supabase

GymTrack can copy your data to your own free Supabase database, so Claude can read it from any
chat (phone, web or desktop) and leave changes for the app to offer you.

- **Up:** after every change (about 15 seconds later) and when you open the app, the phone sends
  your whole profile: workouts and every set, runs, food diary, weigh-ins, measurements,
  exercise you added by hand, and the profile itself (routines, plan, targets).
- **Back:** Claude never edits those tables. It writes a row to `inbox`; GymTrack shows it on
  Home as a card (**From Claude**) you **Apply** or **Dismiss**: a food to log, a routine to save
  or put on a day, a weigh-in, or a note.
- **Private:** every row belongs to your user and row-level security keeps it that way. The app
  keeps only a sign-in token in Android's secure storage, never your password.

## 1. Create the project (5 minutes)

1. Sign up at [supabase.com](https://supabase.com) (free) and create a **New project**. Any name
   (`gymtrack`), a database password you keep somewhere safe, the region nearest you (London).
2. Open **SQL Editor**, click **New query**, paste the whole of
   [`supabase/schema.sql`](../supabase/schema.sql) and click **Run**. It should say *Success*.
   (Running it again later is safe: it updates the function and views.)
3. Open **Authentication → Users → Add user → Create new user**. Your email and a password, and
   tick **Auto Confirm User**. This is the only user; it is you.
4. Optional but sensible: **Authentication → Sign In / Providers → Email**, turn off **Allow new
   users to sign up**, so nobody else can make an account on your project.
5. Open **Project Settings → API** (or **Data API**) and keep the page open: you need the
   **Project URL** and the **publishable** key (`sb_publishable_…`, or the older *anon* key).
   Never use the *secret* / *service_role* key in the app.

## 2. Connect the app

On the phone: **Settings → Data & backup → Claude & Supabase**. Fill in the Project URL, the
publishable key, your email and password, and tap **Connect**. It signs in, sends everything once
and says *Connected*. From then on it keeps itself up to date; **Sync now** sends at once.

## 3. Connect Claude

In Claude (the app or claude.ai): **Settings → Connectors**, find **Supabase**, click
**Connect** and sign in to Supabase. Allow it the project you made. That is all: in any chat, Claude
can now look at your data.

Try:

> Using my GymTrack database in Supabase: how has my bench press gone since October, and am I
> eating enough protein on lifting days?

> Log my lunch in GymTrack: chicken wrap, about 550 kcal and 38 g protein.

> Make me a 30-minute upper body routine with less load on my neck and put it on today in
> GymTrack.

The first time, Claude may look at the tables. Each table has a description saying what it
holds, and `inbox` says exactly what to write for each kind of change. The view `daily_summary`
(eaten, burned, protein, km, weight per day) and `exercise_progress` (best set and estimated
one-rep max per exercise per workout) answer most questions directly.

## What is where

| Table / view | What |
|---|---|
| `profile_state` | the whole profile as JSON (`doc`): routines, weekly plan, targets, goals; `unit` |
| `workouts`, `workout_sets` | each workout, each set (weight in your unit, warm-ups marked) |
| `runs` | runs from the watch: km, minutes, pace, heart rate, calories |
| `food_entries` | the food diary by day and meal |
| `weigh_ins`, `measurements` | body weight per day; measurements in cm |
| `exercise_log` | exercise added by hand, with its calories |
| `daily_summary` | per day: kcal eaten, protein, kcal burned, workouts, km, weight |
| `exercise_progress` | best set and estimated 1RM per exercise per workout |
| `inbox` | changes from Claude, waiting for you on Home |

## Turning it off

**Settings → Claude & Supabase → Disconnect** stops the syncing and forgets the sign-in on the
phone. Your data stays in Supabase until you delete it there (or the whole project).
