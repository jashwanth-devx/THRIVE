# THRIVE deployment

## Recommended host

Render Web Service runs the existing Node/Express server and serves the Vite build from the same origin. The included `render.yaml` selects the free instance explicitly, disables automatic deployment on commits, and creates no database. The existing Supabase project remains the database and authentication provider.

The free instance can spin down when idle and has shared usage limits. Render advises against relying on free instances for production workloads. A paid always-on instance may be appropriate later, but requires separate approval. No paid plan or domain is configured here.

[Vercel](https://vercel.com/docs/functions/limitations) uses serverless functions and would need an adapter and review of the persistent database worker. Its [Hobby plan](https://vercel.com/legal/terms) is for personal or non-commercial use. [Cloudflare Workers](https://developers.cloudflare.com/workers/runtime-apis/nodejs/) has partial Node compatibility and would require reviewing the worker-thread database layer and runtime dependencies. Render supports the existing long-running server with minimal changes. See [Render free limits](https://render.com/docs/free).

## Launch prerequisites

- Obtain authorized access to the Render dashboard. Browser access was declined during preparation, so no service or public URL has been created.
- Review the two active `.local` Supabase Auth accounts found in the existing project. Confirm which are development accounts, then disable their credentials or migrate their owners to verified production identities while preserving historical records. They were left unchanged because they may include the only owner account. Production startup now refuses to run while an active profile has a `.local` email.
- Set the environment variables in Render's secret environment settings. Never commit values or paste secrets into chat. Use the existing Supabase project and its TLS-verified PostgreSQL pooler URL.
- Configure Supabase Auth and OAuth redirects after the hosting URL is known. Confirm live email and Google sign-in before announcing the site.

## Service configuration

Use the feature branch `freebuff/c4ffc8c3ce253fe46d84e980` once the reviewed commit has been pushed to GitHub. Import the Blueprint or create a free Node web service with the build and start commands in `render.yaml`. Do not select a paid instance. Render sets `RENDER_EXTERNAL_URL`; THRIVE uses it as the default public origin. Set `APP_URL` to the exact HTTPS custom origin when connecting a domain.

Required server-only environment variables are `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` and `SUPABASE_DB_URL`. Optional settings include `SUPABASE_DB_CA` for a trusted custom CA and `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `SPOTIFY_TOKEN_KEY` for Spotify. Keep the encryption key stable and secret. The Blueprint disables development seeding. Cookies are secure on HTTPS and writes require the configured origin. No cross-origin API access is needed.

## Authentication

The live Supabase Auth settings currently enable email signup with confirmation, disable anonymous sign-in, and have Google sign-in disabled. Google requires its OAuth client configuration before it can be tested.

Set the Supabase Auth Site URL to the canonical HTTPS origin. Add the exact `/app/today` email redirect and the Google callback path with its state query allowance, `/api/auth/google/callback**`, to the redirect allowlist. In Google Cloud, register the Supabase project's `/auth/v1/callback` URL for the Google OAuth client. Register the canonical `/api/spotify/callback` URL with Spotify if account linking is enabled. Do not enable a provider without its credentials.

[Supabase redirect configuration](https://supabase.com/docs/guides/auth/redirect-urls) · [Google setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)

## Domain and DNS

No domain was purchased or connected. On 2027-01-01, registry RDAP reported no record for `thrive.site`, while `thrive.app` and `thrive.space` had registration records. The `.so` registry WHOIS returned a record for `thrive.so`. A missing registry record does not guarantee a domain can be purchased or that standard pricing applies.

Cloudflare advertises standard `.site` pricing around US$4.99 for the first year and US$27.70 per renewal. This is extension pricing, not a quote for `thrive.site`. Check the registrar's exact availability, premium price, taxes and renewal before approving any purchase. [Cloudflare pricing](https://pricing.registrar.cloudflare.com/)

If you already own a domain, add it under the Render service's Custom Domains settings. At your DNS provider, enter the CNAME or apex record shown by Render. Remove conflicting records only after reviewing what they serve. Verify the domain in Render and wait for HTTPS issuance. Update `APP_URL` and all OAuth redirects to the canonical domain. The Render subdomain can be disabled after verification if desired.

[Render custom-domain instructions](https://render.com/docs/custom-domains)

## Verification after launch

Open the actual HTTPS URL, check `/api/health`, browse without login, and verify a private save with a production test account. Test cross-account isolation, email and Google sign-in, Spotify if configured, and desktop/mobile layouts. Review Render logs and Supabase security advisors. Never use real private records in test output.

The live Supabase review confirmed RLS and no anonymous SELECT on the sampled financial, journal and habit tables. The security advisor also reported leaked-password protection disabled and three authenticated-executable security-definer helpers used for ownership checks. Review the password protection setting and plan availability before launch. No database records or policies were changed during this review.
