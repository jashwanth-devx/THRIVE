# THRIVE growth upgrade

## Delivered

- Today includes a live year countdown, animated monochrome landscape, progressive flower, activity graph and optional locally synthesized ambient sound. Sound starts off and its preference is remembered per browser and account.
- Journal offers a rotating daily prompt and private notes. Existing historical gratitude text remains readable in old entries.
- Water has its own tracker with quick and custom entries, undo, history and editable targets. Reading remains available through habits.
- Profile setup can be completed over several steps. Private body preferences, meal logging, editable serving estimates and an optional shopping budget are available.
- Annual earning goals use recorded income in the selected currency. Savings and expenses are excluded from earnings.
- Streak restores share a monthly allowance and remain separate from completed activities.
- The leaderboard uses stored, server-derived XP events. Public participation and avatar sharing are opt-in. Only eligible, explicitly selected earned badges appear in showcases.
- Spotify UI and server integration were removed. Historical database records and migrations were retained.

## Scoring

Habit completions earn 10 XP, completed daily routines 10 XP, verified timed focus sessions 5 XP, journal days 5 XP, completed goals 25 XP and fitness completions 5 XP. Financial activity earns 5 XP per distinct recorded day. Manual focus logs do not earn focus XP. Corrections deactivate associated XP events without removing their history.

## Database and security

The additive migration `20270101120000_growth_features.sql` was applied to the existing Supabase project and recorded in its migration ledger. It adds private tables, derived reward processing and nullable tracking columns. Existing source records and account roles were preserved. New tables have RLS enabled and client writes are denied. The maintenance tools now verify PostgreSQL TLS and the migration runner consults the ledger.

## Changed areas

| Area | Files |
| --- | --- |
| Private records and rewards | `server/routes/growth.ts`, `server/routes/life.ts`, `server/lib/lifeGrowth.ts`, `server/index.ts`, `supabase/migrations/20270101120000_growth_features.sql` |
| Cinematic visuals and navigation | `src/life/Cinematic.tsx`, `src/life/Visuals.tsx`, `src/life/Shell.tsx`, `src/life/life.css`, `src/life/Music.tsx` (removed) |
| Workspace and profile | `src/life/Workspace.tsx`, `src/life/GrowthPages.tsx`, `src/life/Forms.tsx`, `src/life/types.ts`, `src/context/LifeContext.tsx`, `src/shared/growth.ts` |
| Maintenance and documentation | `scripts/apply-supabase-migrations.mjs`, `scripts/supabase-db-tls.mjs`, `scripts/link-supabase-auth.mjs`, `scripts/verify-supabase-security.mjs`, `server/tests/api.test.ts`, `.env.example`, `README.md`, `DEPLOYMENT.md`, `THRIVE_PLAN.md` |
| Verification | `package.json`, `tests/growth.calculations.ts`, `tests/life.integration.mjs`, `tests/life.browser.mjs` |

## Verification

- Production build and TypeScript checks passed.
- Calculation tests and isolated PostgreSQL HTTP integration tests passed.
- Desktop and mobile browser tests passed against mocked API responses, including onboarding, journal, water and flower progression.
- Live read-only checks confirmed RLS on all eight new tables and restricted client privileges.
- The local frontend, backend health, signed-out authentication response, API proxy and public rankings responded successfully.

## Limits

Live sign-in and authenticated feature writes were not tested with a real account. The isolated integration suite uses a local test identity provider. Google sign-in still requires the existing Supabase and Google OAuth configuration. Meal estimates are approximate and editable. Browser audio may require a gesture after reopening the app. No public deployment was performed.
