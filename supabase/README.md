# THRIVE — Supabase migration runbook

Status: **applied and connected.** THRIVE now runs on Supabase PostgreSQL (pooler)
and Supabase Storage for proof objects. Supabase Auth is the password authority for
login, registration, password reset/change and account deletion; THRIVE keeps its own
HTTP-only `thrive_session` cookie sessions. No public deployment has been made.
The pre-migration SQLite database and proof files are backed up under `data/backups/`
(ignored by Git) and were not deleted.

## 1. Schema, RLS and Storage (applied)

Migrations in this folder were applied to the project:

- `202612300001_initial_schema.sql` — all tables, constraints, indexes and views.
- `202612300002_rls_and_storage.sql` — RLS enabled on all 32 tables, hardened policies,
  safe public views, private `proofs` bucket (8 MB) and public `avatars` bucket (2 MB).

Schema verification: 32 tables, 32 with RLS enabled, 0 disabled, 78 policies, 3 safe
views, 0 anonymous table grants. Column grants on `profiles` exclude `password_hash`
and `auth_user_id`; anonymous access to tables is revoked. The Express server connects
with the `postgres` role and still enforces its own role/status checks on every route;
RLS is the second layer for direct Supabase client access.

Re-apply/verify with:

```bash
node scripts/apply-supabase-migrations.mjs
```

## 2. Server-side secrets

Set these in Freebuff settings (never in `VITE_*`, never in Git):

| Name | Purpose |
| --- | --- |
| `SUPABASE_URL` | Project API URL (`https://<ref>.supabase.co`) |
| `SUPABASE_PUBLISHABLE_KEY` | Browser-safe key used by server-side Auth REST calls |
| `SUPABASE_SECRET_KEY` | Server-only key for Storage, Auth admin and migration scripts |
| `SUPABASE_DB_URL` | PostgreSQL pooler connection string for the DB worker |
| `APP_URL` | Public HTTPS origin of the app |
| `SEED_DEMO_DATA` | Must stay `false` in production |

The browser must never receive `SUPABASE_SECRET_KEY` or `SUPABASE_DB_URL`.
Legacy `SUPABASE_SERVICE_ROLE_KEY` is still accepted as a fallback in scripts, but the
project uses the new `sb_publishable_...` / `sb_secret_...` keys.

## 3. Data migration (applied)

```bash
node scripts/migrate-sqlite-to-supabase.mjs           # inventory only
node scripts/migrate-sqlite-to-supabase.mjs --apply   # backup + copy rows + upload proofs
```

Backup made before copying: `data/backups/thrive-before-supabase-2026-12-31T16-28-31-182Z.db`.
Migrated genuine rows: profiles 3, sessions 7, achievements 12, exchange_rates 4,
notification_preferences 2, app_settings 13, audit_logs 143, security_events 6.
All finance/project/task/goal/community/leaderboard tables and proof rows were empty in
SQLite (0 rows, 0 proof files). `demoRemaining=0`. `m-riya` is an active genuine
co-admin (`is_demo=0`) and was kept.

## 4. Supabase Auth mapping (applied)

`profiles.auth_user_id` maps each active profile to `auth.users`:

- `owner@thrive.local` (profile `m-owner`) — Supabase Auth user created and mapped.
- `riya@thrive.local` (profile `m-riya`) — Supabase Auth user created and mapped.
- New/changed passwords are stored in Supabase Auth; `profiles.password_hash` is
  `supabase-auth` for mapped accounts. Login verifies through Supabase Auth REST and
  issues the existing THRIVE signed cookie. Invites/registrations create Auth users
  first and roll back both profile and Auth user if the transaction fails.
- Re-run mapping for any new active profiles:
  `node scripts/link-supabase-auth.mjs`

## 5. Proof storage

Proofs are uploaded to the private `proofs` bucket; `transaction_proofs` keeps only
metadata and the storage path. Viewing uses the existing short-lived signed-link
endpoint `/api/proofs/signed/:proofId`, which downloads the object with the server-only
key and streams the bytes. No public bucket URL is exposed.

## 6. Security checks (actual results)

`node scripts/verify-supabase-security.mjs` creates isolated temporary Member accounts
and removes them in `finally`. **24/24 checks passed** against the live project:

- Anonymous cannot read profiles, transactions, proofs; only safe public views work.
- A Member sees only their own profile, transactions and notifications; cannot read
  `password_hash`, `app_settings`, `audit_logs` or `sessions`.
- A Member cannot promote their own role, insert a transaction for another member, or
  download another member's proof.
- A Member can read/write their own rows; Owner can review member transactions; Admin
  can read `app_settings`; proof owner can download their private proof.

## 7. API tests

`npm run test:api` runs the full 34-case suite against an isolated temporary schema
(`thrive_test_<runid>`) in the same Supabase project, a temporary private bucket
(`proofs_test_<runid>`) and run-suffixed Auth users. Everything is dropped after the
run; the public schema and `proofs` bucket are not touched by tests.

Because each Supabase query costs a network round trip, the test server's demo seed
can take several minutes on first start. Server startup logs are streamed to the test
output only when a test fails.

## 8. Keep the SQLite backup

The original SQLite database and proof files remain in `data/backups/` (ignored by Git).
Do not delete them until the Supabase migration has been verified end to end in use.
