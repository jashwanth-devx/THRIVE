# THRIVE — Supabase migration runbook

Status: **prepared, not applied.** No Supabase project is connected yet. The running
THRIVE server still uses the backed-up local SQLite database. Follow these steps to
complete the move to Supabase without rebuilding the app.

## 1. Create and link the Supabase project

1. Sign in to the Supabase dashboard with your GitHub account and create a project.
2. Install the Supabase CLI locally, then link this repository to the project:
   `supabase link --project-ref <your-project-ref>`
3. Push the migrations in this folder:
   `supabase db push`
   - `202612300001_initial_schema.sql` creates every table, constraint and index.
   - `202612300002_rls_and_storage.sql` enables Row Level Security, safe public
     views, and the private `proofs` bucket plus the public `avatars` bucket.

## 2. Set server-side secrets

Put these in the deployment platform's secret settings (never in `VITE_*`, never in Git):

| Name | Purpose |
| --- | --- |
| `SUPABASE_URL` | Project API URL (https://<ref>.supabase.co) |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only key used by the Express API and migration script |
| `APP_URL` | Public HTTPS origin of the deployed app |
| `SEED_DEMO_DATA` | Must stay `false` in production |

The browser must never receive `SUPABASE_SERVICE_ROLE_KEY`. If a publishable/anon key is
used later for Supabase Auth, it may be given to the browser as `VITE_SUPABASE_ANON_KEY`.

## 3. Copy genuine data

```bash
node scripts/migrate-sqlite-to-supabase.mjs           # inventory only
node scripts/migrate-sqlite-to-supabase.mjs --apply   # backup + copy rows + upload proofs
```

The script preserves existing IDs (for example `m-owner`), original currencies and
relationships. It skips sessions and password reset tokens, uploads proof files into the
private `proofs` bucket, and records a fresh SQLite backup under `data/backups/`.
It also refuses to run if any `is_demo` rows remain.

## 4. Connect Supabase Auth (required before switching the API)

The existing Express API authenticates with its own cookie sessions and password hashes.
Before switching the live API to PostgreSQL, the server data layer must be ported from
`node:sqlite` to a PostgreSQL client, and each profile needs an `auth_user_id` mapped to
the matching Supabase Auth user (`profiles.auth_user_id` already exists in the schema).
The RLS policies use that mapping. Do this step only after the project keys exist, so it
can be tested end to end.

## 5. Security checks after switching

- Anonymous requests cannot read `transactions`, `transaction_proofs`, `notifications`,
  `audit_logs`, `app_settings` or `sessions`.
- A member cannot read another member's transactions or download their proof files.
- Only `owner`/`admin` roles can read or change `app_settings` and review submissions.
- Pending or rejected profiles cannot enter the workspace or insert rows.
- The public views expose only approved public profile fields and finalized leaderboard
  metrics.
- Proof files are served only through short-lived signed links created by the server.

## 6. Keep the SQLite backup

The original SQLite database and proof files are backed up in `data/backups/` (ignored by
Git). Do not delete them until the Supabase migration is verified end to end.
