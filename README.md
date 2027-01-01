# THRIVE

An open-access personal workspace for habits, money, focus, journaling, goals, wellness, reading and music. Visitors can explore every section. Personal writes require a Supabase-backed session.

## Run locally

Use Node.js 22 or newer. Install dependencies with `npm install`, then copy `.env.example` to `.env` and configure the existing Supabase project.

Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` and `SUPABASE_DB_URL` on the server. Keep the secret key and database URL out of browser variables and source control. For Vite development set `APP_URL=http://localhost:5173`. Start with `npm run dev` and open that address. For a production-mode local preview, set `APP_URL=http://localhost:3000`, run `npm run build`, then `npm start`.

Enable the desired Supabase Auth providers and allow the exact application callback URL ending in `/api/auth/google/callback` for Google OAuth. Configure the Supabase site URL and email redirect allowlist for `/app/today` as appropriate. Google must also be configured in Supabase and Google Cloud. Email confirmation depends on the project's Auth settings.

Spotify embeds and external playlist links work independently of account linking. For account playback controls, set `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` and `SPOTIFY_TOKEN_KEY` on the server. Generate a stable 32-byte base64 key with `openssl rand -base64 32`. Register `APP_URL/api/spotify/callback` with Spotify. Playback requires a supported account and active device.

## Verification

- `npm run build` runs TypeScript and produces the Vite build.
- `npm run test:calculations` checks calendar, habit, financial and export calculations.
- `npm run test:life` runs isolated PostgreSQL and HTTP integration tests. No live database credentials are used.
- `npm run test:browser` runs browser checks against a local Vite server and mocked API responses. Set `BROWSER_PATH` to a Chromium-compatible executable if Brave is unavailable.
- `npm audit --omit=dev` checks production dependencies.

## Database safety

The four THRIVE migrations listed in [the report](THRIVE_REPORT.md) were applied to the existing connected project. The older baseline SQL files predate its migration ledger. Do not blindly replay those baseline files or run a reset against the existing project. Preserve historical records and review migration history before future changes.

## Financial records

Income and expenses are entered as private text and amounts. Financial attachments are no longer accepted. Financial activity earns 5 XP per distinct recorded day, regardless of amount or currency. Public rankings expose only the combined XP and public profile fields. Historical attachments and records remain untouched.

The additive migration `20270101090937_disable_financial_attachment_writes.sql` blocks direct client writes to the existing proofs bucket and metadata. It was applied to the connected THRIVE Supabase project and preserves historical files and read policies. Review migration history before applying it to any other project.

## Notes

Notifications run while THRIVE is open and require browser permission. Encrypted backups are created locally using a password and can be opened locally as JSON. Opening a backup never writes to the database. PWA installation requires a supported browser and a secure context. Offline mode provides the application shell, while private records require a connection.

See [the implementation report](THRIVE_REPORT.md) for verification and remaining limitations. The original project documentation is retained in [the legacy README](docs/legacy-README.md).

## Public hosting

A free Render Blueprint is prepared in `render.yaml`. See [deployment and domain setup](DEPLOYMENT.md) for prerequisites, security findings, DNS and OAuth configuration. No public service has been created yet.
