# THRIVE

**Build. Earn. Grow. Repeat.**  
_A platform for ambitious people building their future._

THRIVE (working product name **MONEY MAKERS**) is a private, invitation-only, proof-based earning and business competition platform. It combines a premium finance dashboard, project management, proof verification, leaderboards with archived periods, analytics, achievements and a community feed.

---

## 1. What is in this repository

- **Frontend:** React 19, Vite, TypeScript, Tailwind CSS, Framer Motion, Lucide icons and Recharts.
- **Backend:** Express + TypeScript, SQLite through Node's built-in `node:sqlite`, server-side sessions with `scrypt` password hashing, private local proof storage with short-lived signed URLs.
- **Single deployable server:** the Express server serves both `/api/*` and the built frontend from `dist/`.

### Important difference from the original stack request

The target stack is Supabase (PostgreSQL, Supabase Auth, Supabase Storage and Row Level Security). **No Supabase project or keys were available in this environment**, so the live server still runs on SQLite. PostgreSQL schema migrations, RLS/storage policies, a data-copy script and a runbook are prepared in `supabase/` and `scripts/migrate-sqlite-to-supabase.mjs`. They are not applied or claimed as connected until real Supabase keys are provided.

Instead, the platform runs as a complete local full-stack application:

| Requested capability | What is implemented here |
| --- | --- |
| Relational database | SQLite (`data/thrive.db`) with foreign keys, checks and transactions. Tables mirror the suggested schema (see below). |
| Authentication | Email + password with secure `httpOnly` cookie sessions (30 days), password hashing, rate limiting, session list and revocation. |
| Row Level Security | Permission checks and ownership rules enforced in server route handlers and SQL, not in the browser. This is application-level authorization, not database RLS. |
| Private file storage | Proof files are written outside the web root under `storage/proofs/<transaction-id>/`. Access requires a server permission check and returns a 5-minute signed URL. |
| Email | No email provider is connected. Invitations and admin password-reset links are manual one-time copyable links. |

To complete the Supabase move, follow `supabase/README.md`: create/link the project, push the migrations, set server-side secrets, run the migration script, then port the Express data layer to PostgreSQL and Supabase Auth and test it. That switch has not been made yet.

---

## 2. Run it locally

Requirements: Node.js 22.5+ (Node 22 LTS recommended, for `node:sqlite`) and npm.

```bash
npm ci
cp .env.example .env
npm run dev
```

`npm run dev` starts:

- API on `http://localhost:3001`
- Vite frontend on `http://localhost:5173` (proxies `/api` to port 3001)

On first start the server creates `data/thrive.db` and seeds the initial accounts. Demo records are seeded only when `SEED_DEMO_DATA=true` explicitly; the default is now `false`.

### Production-style run (one server, port 3000)

```bash
npm run build
APP_URL=http://localhost:3000 npm start
```

Open `http://localhost:3000`. The Express server serves the built SPA and the API.

**If the app is accessed through another URL** (a preview proxy or deployment hostname), set `APP_URL` to that exact public origin, for example:

```bash
APP_URL=https://your-app.example.com npm start
```

`APP_URL` is required for browser write requests behind a proxy. State-changing `/api` requests must have an `Origin` header that matches the request host or `APP_URL` (CSRF guard). In development, localhost/127.0.0.1 origins are also accepted. Invitation and password-reset links are built from this origin too.

### Demo accounts

Seeded for local testing. Demo records are labelled in the UI and in the database. They are **not real money**.

| Role | Name | Email | Password |
| --- | --- | --- | --- |
| Owner | Aarav Mehta | `owner@thrive.local` | `ThriveOwner#2026` |
| Administrator | Riya Kapoor | `riya@thrive.local` | `ThriveMember#2026` |
| Demo member | Kabir Shah | `kabir@thrive.local` | `ThriveMember#2026` |

Change `OWNER_EMAIL`, `OWNER_PASSWORD`, `MEMBER_EMAIL`, `MEMBER_PASSWORD`, `OWNER_NAME` and `MEMBER_NAME` before a real launch. Set `SEED_DEMO_DATA=false` to skip the clearly-labelled demo member, projects, transactions and proofs. (On an existing database, seeding is skipped.)

Open self-registration is available at `/register` when the owner enables **Allow open registration** in Admin → Community settings. Every registration starts as **Pending** and cannot sign in until an owner/admin approves it in Admin → Members → Membership applications. Invitation links remain available as an alternative. When registration is closed, only invitation links work.

### Preview host notes

The production server listens on `0.0.0.0` and can be shown through the preview panel on port 3000. Behind the preview proxy the incoming `Host` header is the internal address, so `APP_URL` must be the public HTTPS preview URL (as above) for logins and other writes to pass the origin guard. Preview hostnames can change after a workspace restore.

---

## 3. Routes

### Public (no login)

| Path | Page |
| --- | --- |
| `/` | Landing page: hero, verified community statistics, public leaderboard preview, how it works, milestones |
| `/register` | Create an account (when enabled). Requires administrator approval before access |
| `/leaderboard` | Public leaderboard (verified results, public profiles only) |
| `/m/:username` | Public member profile, when the member and community settings allow it |
| `/about`, `/privacy`, `/terms`, `/contact` | About, privacy, terms and support information |

### Authentication

`/login`, `/register`, `/invite/:token`, `/forgot-password`, `/reset-password/:token`, `/unauthorized`, `/suspended`.

### Private workspace (login required)

Primary: `/app/overview`, `/app/earnings`, `/app/expenses`, `/app/projects`, `/app/goals`, `/app/leaderboard`, `/app/activity`, `/app/settings`.

Also available: `/app/dashboard`, `/app/finances`, `/app/transactions`, `/app/transactions/new?type=income|expense`, `/app/transactions/:id`, `/app/projects/:id`, `/app/achievements`, `/app/analytics`, `/app/community`, `/app/notifications`, `/app/profile`, `/app/admin` (owner/admin only).

The Admin panel supports URL parameters used by notifications: `?tab=review&tx=<id>`, `?tab=disputes&dispute=<id>`, `?tab=corrections&correction=<id>`.

---

## 4. Feature summary

### Roles and permissions

- **Owner:** everything, including changing roles, inviting administrators, community settings and finalizing leaderboards.
- **Administrator:** review proof, approve/reject/flag submissions, resolve disputes/corrections (not their own records), suspend/restore/remove non-owner members, invite members (not admins), finalize leaderboards, moderate projects, view audit/security logs.
- **Member:** owns projects, tasks, activities, goals and transactions. Can read own records, submit income/expenses with proof, create correction requests, dispute rejected submissions, view approved community information and leaderboards.
- **Public visitor:** read-only public pages. No access to private transactions, proofs, notes or dashboards.

Backend enforcement highlights:

- All `/api/*` business routes require a valid active session unless explicitly public.
- Drafts are visible only to their owner, even to other administrators.
- Proof files are served only through `/api/proofs/:id/signed` after a permission check; every view is logged. Anonymous users get `401`, unrelated members get `403`/`404`.
- Self-review is blocked for submissions, disputes and corrections.
- Suspending/removing a member deletes their sessions immediately.
- Only the owner can change roles. The last active owner cannot be removed or demoted.
- Every sensitive action writes an `audit_logs` entry. Security-relevant events go to `security_events`.
- Write requests pass a lightweight CSRF origin check plus SameSite=Lax cookies, and auth/write endpoints have rate limits.

### Income, expenses and proof verification

- Income requires a proof attachment (JPG, JPEG, PNG or PDF). The server verifies the real file signature, extension and size limit (default 8 MB), not just `Content-Type`.
- Expense receipts are supported; admins can turn on **Require receipts for expenses** in Community settings.
- Statuses: `Draft`, `Pending`, `Under Review`, `Verified`, `Rejected`, `Disputed`, `Reversed`.
- Flow: member submits with an accuracy confirmation → `Pending` → asynchronous risk scan adds flags and may move it to `Under Review` → human admin approves, rejects with a reason, requests information, marks under review or flags.
- **No automatic approval.** OCR and heuristics only create signals for the reviewer.
- Risk signals implemented: OCR text/amount/date extraction, amount and date comparison, currency consistency, duplicate transaction reference, duplicate proof file hash, image-editing metadata keywords, very small images, backdated submissions, missing/unreadable evidence. Each signal adjusts an evidence score shown in the review screen.
- Rejection requires a reason. Members can dispute a rejection. Admins resolve disputes by upholding, reopening for review or overturning (which rechecks proof rules and verifies).
- Verified records are not silently editable. Members submit a correction request; another admin approves or rejects it. The original submitted amount and currency are preserved forever; the working values and conversion are updated and the change is recorded in review history and audit logs.
- Reversals: an admin records a reversal with a reason. The original record becomes `Reversed` and a linked reversal record is created. Reversed records are excluded from verified revenue, expenses, profit, leaderboards, analytics charts and achievements.

### INR and USD

- Every transaction stores original amount, original currency, rate to base, rate date, converted amount and base currency.
- INR and USD are never added directly. Totals are computed in the configured reporting currency (base currency, default INR).
- Exchange rates come from `open.er-api.com`, cached, with a manual fallback of 88.5 INR per USD. A failed lookup does not break submissions.
- Converted values are labelled as estimates. The reporting currency locks once any transaction exists, so historical conversions cannot be silently changed.
- Members can choose their display currency (INR, USD or original transaction currency).

### Profit rules

`Verified profit = Verified revenue − Verified expenses`.

- Pending, Under Review, Rejected, Disputed, Draft and Reversed records never count.
- Reversed records are excluded entirely (both the original record and the reversal audit row).
- Pending expenses are tracked separately as claimed/pending, not as verified expenses.

### Leaderboards and competition

- Periods: daily, weekly, monthly, quarterly and all-time.
- Weekly competition runs Monday 00:00 to Sunday 23:59 Asia/Kolkata. Monthly and quarterly periods follow the calendar in the same timezone. The API stores quarters under the `season` period type and maps requests/responses transparently.
- Default ranking metric: **Performance score** — a 0–100 combined score = 100 × (earnings weight × verified revenue ÷ highest verified revenue + growth weight × normalised profit growth + consistency weight × min(active days ÷ 7, 1) + goals weight × min(completed goals ÷ 3, 1)). Missing prior data counts as zero growth. Weights default to 40% / 20% / 20% / 20%, must sum to 1, and are configurable by the owner in Admin → Community settings. Pending, rejected, reversed and private expense details are never used. The formula and weights are shown on the Leaderboard page.
- Other metrics: verified profit, verified revenue, profit margin, work consistency, completed tasks, new clients, completed goals, biggest improvement and productivity.
- Verified profit leaderboard only counts verified records; work/task metrics use completed tasks and activity logs for the period.
- Ended periods are finalized by a background check (on startup and every 30 minutes) or manually by an admin. Finalization archives snapshots for every metric, announces the weekly winner, awards the Weekly Champion achievement and notifies members.
- Archived periods are served from snapshots. Finalizing an already archived period returns the existing snapshot; live periods are rejected with `409 PERIOD_ACTIVE`.
- Members and public visitors can browse previous periods with the previous/next controls.

### Projects, activities, tasks, goals, achievements

- **Businesses & Projects:** create, edit, archive, delete with dependency handling; statuses Idea/Planning/Active/Paused/Completed/Cancelled; optional public visibility; detail tabs for overview, tasks, transactions, analytics and activity; verified project revenue, expenses and profit.
- **Tasks:** title, description, due date, priority, project, status (To Do/In Progress/Completed/Blocked/Cancelled), estimated/actual minutes, private notes; complete/reopen/edit/delete.
- **Activity:** date, time, category, description, project, duration, status, leads/contacts/sales/products launched counters; weekly heatmap, month calendar, day selection and CRUD.
- **Goals & challenges:** daily/weekly/monthly/yearly/financial/business milestones and personal productivity goals; target, current progress, unit, deadline, status, linked project; community challenges are visible to members.
- **Achievements & XP:** first verified earning, first customer, first business, task milestones, 7-day and 30-day streaks, first profit, USD/INR revenue milestones, monthly goal completion, weekly champion and more; level, XP, current/best streak. XP is productivity-only and is never money. Confetti appears only for meaningful achievements and respects reduced-motion preferences.

### Analytics and community

- Analytics: date range and project filters, summary cards that keep claimed, pending, verified, rejected and reversed separate, revenue/expense/profit series, monthly performance, daily activity, source breakdown, expense categories, currency breakdown, project comparison table, CSV export and print-friendly report.
- Community feed: internal feed plus public events generated only from approved activity; no proof or private notes.
- Notifications: proof decisions, deadlines, leaderboard results, achievements, account/security notices, with read/unread state, mark-all-read, delete and preferences.
- Profile & settings: profile editing, public profile visibility, display currency, timezone, theme (dark/light), notification preferences, password change and "sign out other sessions". Email notification preference exists but email delivery is not configured.

### Admin panel

Overview and platform verified totals; members (role/status, reset links); invitations (create, one-time copy link, revoke); verification queue with proof viewer, OCR text, flags, score, comments and history; disputes and correction requests; leaderboard finalization and archives; project moderation; community settings; audit log with filters/pagination; security events.

### Motion and design

Pure black monochrome design system: #000000 background, #101010 solid charcoal content cards, white primary buttons with black text, grayscale charts and icons, pill controls, 32px card corners and a floating 36px sidebar. Floating UI (sidebar, header, dropdowns, drawers, modals, search palette, mobile navigation) uses a layered liquid-glass material with backdrop blur, edge highlights and an opaque fallback. Toggle switches use a 260ms spring-like thumb motion with reduced-motion support. Spring-tab motion, subtle page transitions, card hover lift, modal/toast animations and `prefers-reduced-motion` are preserved.

---

## 5. Database model (SQLite)

Tables in `server/db.ts` mirror the suggested relational model:

`profiles`, `invitations`, `projects`, `project_members`, `transactions`, `transaction_proofs`, `verification_reviews`, `verification_flags`, `disputes`, `correction_requests`, `activities`, `tasks`, `goals`, `achievements`, `member_achievements`, `leaderboard_periods`, `leaderboard_snapshots`, `exchange_rates`, `notifications`, `notification_preferences`, `audit_logs`, `community_events`, `app_settings`, `habits`, `habit_checkins`, `budgets`, `recurring_expenses`, `community_comments`, `community_likes`, plus `sessions`, `password_resets` and `security_events`. Additive profile columns: `approval_status`, `onboarding_completed`, `avatar_url`, `cover_url`, `social_links`. Task CHECK constraint now includes `Review` (existing database tables are rebuilt safely in a transaction).

Notable design points:

- Transaction money fields are stored in original and converted form with rate and base currency.
- Foreign keys and check constraints are enabled; sensitive multi-step operations use SQLite transactions.
- Totals are always computed from eligible rows on the server; browser-supplied totals are never trusted.
- Proof metadata (SHA-256, OCR text, detected amount/date/confidence) is stored with the file row.
- Audit logs record actor, action, entity, JSON details, IP and timestamp.

### Schema diagrams

Not included. The source of truth is `server/db.ts`.

---

## 6. Configuration

Copy `.env.example` to `.env`.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | 3000 in production, 3001 otherwise | API/server port |
| `APP_URL` | `http://localhost:<PORT>` | Public origin used for CSRF origin checks, invite/reset links |
| `DATA_DIR` | `./data` | SQLite database directory |
| `STORAGE_DIR` | `./storage` | Private proof storage root |
| `OWNER_EMAIL`, `OWNER_PASSWORD`, `OWNER_NAME` | demo values | Seed owner account |
| `MEMBER_EMAIL`, `MEMBER_PASSWORD`, `MEMBER_NAME` | demo values | Seeded co-admin account |
| `SEED_DEMO_DATA` | `false` | Opt-in only: add the demo member and sample records (used by API tests) |
| `OCR_ENABLED` | `true` | Enable Tesseract/PDF text extraction. Risk checks and duplicate detection still run when off. |
| `OCR_MAX_FILE_MB`, `PROOF_MAX_FILE_MB` | `8` | Upload size limits |

No secrets belong in frontend code. The server sends security headers with Helmet (CSP allows self-hosted scripts/styles and images from self/data/blob; framing is allowed so the app can be embedded in the preview panel).

---

## 7. Tests and checks

Commands:

```bash
npm run typecheck   # TypeScript check for frontend and server
npm run build       # typecheck + Vite production build
npm run test:api    # API integration test suite
```

`npm run test:api` starts its own production server on a random local port with a temporary SQLite database and temporary storage, runs **34 integration checks**, and deletes the temporary workspace. It does not touch `data/` or `storage/`.

Covered by the test suite:

- Open registration + admin approval/rejection, pending login block, approval unlocks login with onboarding pending, registration toggle closes signup.
- Habits: today/yesterday check-ins, streak, duplicate safety, future-date rejection, cross-member privacy.
- Budgets + recurring expenses: validation, base-currency conversion, due generation as Pending with original USD + converted amount/rate, receipts-required rule.
- Community: like/celebrate toggle without duplicates, comment validation, ownership/admin deletion permissions.
- Quarterly + combined performance leaderboard, transparent weights, invalid weight sum rejected, owner weight update applied, no proof/private data leak.
- CSV and Excel (SpreadsheetML) exports: auth required, conversion metadata present, no credential data.
- Account JSON backup: shape + no secrets + auth required.
- Account deletion: password + DELETE confirmation, owner protected, session revoked, relogin blocked, audit logged.

- Invalid/valid login, logout, anonymous access blocked, CSRF origin guard.
- Admin endpoints blocked for members; members cannot edit another member's record; administrators can read for review but still cannot edit others' records.
- Invitation create/inspect/accept once/reuse rejected/expired/revoked; admin list masking.
- Suspension immediately revokes sessions and blocks login until restored.
- Income proof required server-side; original currency/amount and converted estimate stored.
- Private proof signed URL allowed for owner/reviewer, blocked for anonymous/unrelated members.
- Self-approval blocked; rejection needs a reason; dispute → overturn → verification updates verified totals.
- Duplicate reference + duplicate proof file flags; flagged records are never auto-approved; high-risk approval requires explicit override.
- Expense approval reduces profit but never revenue.
- Correction self-approval blocked; approval changes working values while preserving original submitted amount.
- Reversal excludes the record from verified revenue/profit and keeps a linked reversal record.
- Leaderboards: pending income excluded, newly verified income included; daily/weekly/monthly/all-time; multiple metrics; archived snapshot immutable; live period cannot be finalized early.
- Public leaderboard/profiles do not leak private references, proof IDs or emails.
- Audit log entries for submissions, reviews, proof views, disputes, corrections, reversals, member changes and invitations; security events recorded.
- Reporting currency lock after transactions exist.

Checked manually during development (not automated):

- Full page rendering of every public/auth/app route in a desktop browser, admin tabs, and opening the review modal with proof/OCR/flags.
- Branded UI screenshots reviewed for the admin overview and review modal.
- Demo SQLite data is disabled by default and was removed from the live workspace. Seeded fixtures are used only by the isolated `npm run test:api` workspace.

**Not verified end-to-end:**

- Real OCR extraction with Tesseract on user-uploaded images/PDFs. The test environment disables OCR (`OCR_ENABLED=false`) to stay fast and offline-safe; the OCR code path and offline language data were not exercised. A SQL bug in the risk-scan proof query was found and fixed; after that, heuristic flags (duplicate reference, duplicate file, image size, OCR-unavailable) ran correctly in the test suite.
- Live exchange-rate lookup from `open.er-api.com` (the seeded/test runs use the stored fetch or fallback rate).
- Email delivery (not configured; manual links only).
- Exhaustive click-through of every button/filter/empty state and every screen size. Page-level render smoke checks and key flows were tested, but a full manual UI matrix was not completed.
- Load/performance testing and multi-instance concurrency.

---

## 8. Known limitations and manual fallbacks

- **Supabase is not connected yet.** SQL migrations, RLS/storage policies, a migration script and a runbook are prepared in `supabase/`, but no Supabase project exists in this environment. The live app still uses SQLite and local proof storage; database-level RLS is not active until the Supabase switch is completed and tested.
- **Single-server, local disk.** Proofs live on local disk. File uploads are not shared across instances.
- **No email provider.** Invitations and password reset links are generated by admins and copied manually. Forgot-password tells the member to contact the owner. Invitation links are one-time, hashed at rest, and expire (default 7 days, configurable 1–30 days on creation).
- **No payment-provider or bank API/webhooks.** Verification is human-reviewed with OCR/heuristic signals. Never treat an evidence score as proof of payment.
- **OCR is best-effort.** Tesseract language data may need network access on first use in some environments. PDFs without a text layer will not yield OCR text. All such cases create manual-review signals.
- **Tasks and activities do not have file attachments/proof uploads.** Their schemas have description and private notes only. The original spec mentions optional proof/attachment; that part is not implemented.
- **Project collaborators/teams are minimal.** A `project_members` table exists in the schema, but there is no full team-management UI or collaborator workflow.
- **Competition periods** are daily, weekly, monthly, quarterly and all-time. Custom-date competitions are not implemented.
- **Google sign-in, email verification and two-factor authentication** are not implemented. Google sign-in needs `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` plus an OAuth callback route; email needs an SMTP/API provider. No fake buttons are shown for these.
- **Real-time updates** use reload/refetch, not WebSockets.
- **Exports**: CSV and Excel (SpreadsheetML `.xls`) transaction exports respect filters and permissions and are audit-logged; Analytics offers CSV and a print-optimised report (use the browser's Print → Save as PDF for a PDF). Members can download a JSON account backup from Settings → Data & account. Proof files are not embedded in the JSON backup.
- **Account deletion** is in Settings → Data & account: password + typed `DELETE` confirmation. It removes personal workspace data (habits, budgets, recurring rules, sessions, comments) and anonymises the profile, while financial records and proof metadata are retained under a deleted-member reference for audit and dispute integrity.
- **Profile media**: backend fields `avatar_url`, `cover_url` and `social_links` exist, but profile editing UI for avatar/cover/social links is not finished.
- **Backups** of the full server are manual (see below); member self-service JSON backup is available in Settings.
- **Preview proxy hostname** must match `APP_URL`; otherwise login and other writes fail the origin guard with "Request origin is not allowed."

---

## 9. Backup and recovery guidance

All state lives in:

1. `data/thrive.db` (SQLite database, with WAL files while the server is running).
2. `storage/proofs/` (private proof files).
3. `.env` (configuration).

Recommended manual backup, with the server stopped (or briefly paused):

```bash
# Stop the server, then:
cp -a data /path/to/backup/thrive-data-$(date +%F)
cp -a storage /path/to/backup/thrive-storage-$(date +%F)
cp .env /path/to/backup/thrive-env-$(date +%F)
```

If you cannot stop the server, use SQLite's online backup or at minimum run `PRAGMA wal_checkpoint(TRUNCATE);` before copying the database and always copy the proof folder together with the database so proof rows and files stay consistent.

To restore: stop the server, put `thrive.db` back in `DATA_DIR`, restore `storage/proofs/` into `STORAGE_DIR`, restore `.env` (or set the same variables), then start the server. Seeding only runs when there are no profiles, so restoring an existing database will not overwrite it.

Tested backup/restore: not automated. The file locations above are fixed by `server/config.ts`.

---

## 10. Project structure

```
.
├── index.html
├── package.json
├── vite.config.ts
├── tailwind.config.js
├── .env.example
├── data/                       # SQLite database created at runtime (gitignored)
├── storage/proofs/             # Private proof files created at runtime (gitignored)
├── server/
│   ├── index.ts                # Express app, security headers, static SPA serving
│   ├── config.ts               # Env + paths + seed config
│   ├── db.ts                   # SQLite schema + helpers
│   ├── seed.ts                 # First-run seed accounts and labelled demo data
│   ├── lib/
│   │   ├── auth.ts             # Sessions, password hashing, audit/security logging, permissions
│   │   ├── finance.ts          # Money conversion, verified totals, analytics, leaderboards, finalization
│   │   ├── verification.ts     # File validation, private proof storage, OCR + risk flags
│   │   ├── achievements.ts     # XP/levels/streaks/achievement rules
│   │   ├── serializers.ts      # API row serializers and member stats
│   │   ├── rateLimit.ts, http.ts, time.ts
│   ├── routes/
│   │   ├── auth.ts, public.ts, transactions.ts, workspace.ts, insights.ts, admin.ts
│   └── tests/api.test.ts       # Isolated API integration tests
└── src/
    ├── main.tsx, App.tsx       # Providers, router, guards
    ├── index.css               # Design tokens, dark/light theme, utilities, print/reduced-motion
    ├── shared/                 # Shared TypeScript types + Zod validation
    ├── lib/                    # API client, fetch hooks, formatting, achievement icons
    ├── context/                # Auth and toast providers
    ├── components/             # UI kit, charts, layout, modals, proof viewer, celebration host
    └── pages/
        ├── public/             # Home, public leaderboard, public profile, legal pages
        ├── auth/               # Login, invite acceptance, forgot/reset password, status pages
        └── app/                # All workspace pages + Admin panel
```

---

## 11. Notes on the product name and tagline

The requested brand is **THRIVE** with the line “Build. Earn. Grow. Repeat. A platform for ambitious people building their future.” The logo subtitle uses “Build. Earn. Grow.” and page copy uses the THRIVE name throughout. The original working name MONEY MAKERS and the tagline “Build. Earn. Verify. Compete. Grow.” are retained here as product history; the interface reflects the THRIVE name the user chose.
