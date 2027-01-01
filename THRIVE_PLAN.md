# THRIVE implementation plan

## 1. Baseline and security
The feature branch starts at 02a43cf. The connected THRIVE project has 32 public tables with RLS enabled and private proofs storage. Its Supabase migration ledger is empty, although the two original SQL migrations are present in Git. Do not replay the old migration scripts against production. Preserve all existing rows. The new migration is additive apart from removing direct client privileges on legacy tables and views. The existing Express server uses its PostgreSQL connection.

## 2. Open workspace
Expose read-only navigation and empty states. Keep personal writes behind the existing Supabase-backed session. Resume pending actions in memory after email or Google sign-in.

## 3. Life modules
Extend habits with measurements and schedules. Add private journal, focus, goals, savings, money, preferences, calendar, analytics and records. Derive statistics from saved records. Keep legacy finance and project data intact.

## 4. Music and experience
Provide official Spotify embeds and optional OAuth playback when credentials and Spotify permissions are available. Build on the existing monochrome glass components. Add responsive navigation and an installable shell.

## 5. Verification
Run type checks, unit tests and production build. Exercise authenticated and cross-user database tests on an isolated environment before applying migrations. Verify OAuth with configured providers and test responsive layouts. No public deployment or merge.
