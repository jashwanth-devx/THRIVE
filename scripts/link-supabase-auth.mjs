#!/usr/bin/env node
/**
 * Link active THRIVE profiles to Supabase Auth users.
 *
 * - Creates a Supabase Auth user for each active profile that has no auth_user_id.
 * - Keeps existing Auth users and only fills profiles.auth_user_id.
 * - Uses the project's configured seed passwords for the owner and admin accounts
 *   when creating those users, because the verified SQLite hashes matched them.
 * - Any other active profile gets a random password and needs an owner-issued reset.
 *
 * Requires SUPABASE_URL, SUPABASE_SECRET_KEY and SUPABASE_DB_URL.
 */
import crypto from 'node:crypto';
import pg from 'pg';

const URL_BASE = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SECRET = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const DB_URL = process.env.SUPABASE_DB_URL || '';

if (!URL_BASE || !SECRET || !DB_URL) {
  console.error('Missing SUPABASE_URL, SUPABASE_SECRET_KEY or SUPABASE_DB_URL.');
  process.exit(1);
}

function sslConfig(url) {
  try {
    const host = new URL(url).hostname;
    if (host === 'localhost' || host === '127.0.0.1') return undefined;
  } catch {
    // fall through
  }
  return { rejectUnauthorized: false };
}

const adminHeaders = {
  apikey: SECRET,
  Authorization: `Bearer ${SECRET}`,
  'Content-Type': 'application/json',
};

async function admin(pathname, options = {}) {
  const res = await fetch(`${URL_BASE}${pathname}`, { ...options, headers: { ...adminHeaders, ...(options.headers || {}) } });
  const text = await res.text();
  if (!res.ok) throw new Error(`${options.method || 'GET'} ${pathname} -> ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

async function listAuthUsers() {
  const users = [];
  for (let page = 1; page <= 50; page += 1) {
    const data = await admin(`/auth/v1/admin/users?page=${page}&per_page=200`);
    const batch = data?.users || [];
    users.push(...batch);
    if (batch.length < 200) break;
  }
  return users;
}

const ownerEmail = (process.env.OWNER_EMAIL || 'owner@thrive.local').toLowerCase();
const ownerPassword = process.env.OWNER_PASSWORD || '';
const memberEmail = (process.env.MEMBER_EMAIL || 'riya@thrive.local').toLowerCase();
const memberPassword = process.env.MEMBER_PASSWORD || '';

if (!ownerPassword || !memberPassword) throw new Error('Explicit owner and member passwords are required.');

const client = new pg.Client({ connectionString: DB_URL, ssl: sslConfig(DB_URL) });
await client.connect();
try {
  const profiles = await client.query(
    `select id, email, display_name, role, status, auth_user_id
       from public.profiles
      where status = 'active'
      order by joined_at asc`
  );
  const users = await listAuthUsers();
  const byEmail = new Map(users.map((u) => [String(u.email || '').toLowerCase(), u]));
  const report = [];

  for (const p of profiles.rows) {
    const email = p.email.toLowerCase();
    let authUser = p.auth_user_id ? users.find((u) => u.id === p.auth_user_id) : byEmail.get(email);
    let created = false;
    if (!authUser) {
      let password = crypto.randomBytes(24).toString('base64url');
      if (email === ownerEmail) password = ownerPassword;
      else if (email === memberEmail) password = memberPassword;
      authUser = await admin('/auth/v1/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          email_confirm: true,
          user_metadata: { display_name: p.display_name, thrive_profile_id: p.id, role: p.role },
        }),
      });
      created = true;
    }
    if (p.auth_user_id !== authUser.id) {
      await client.query('update public.profiles set auth_user_id = $1, updated_at = now() where id = $2', [authUser.id, p.id]);
    }
    report.push({ profileId: p.id, role: p.role, email, authUserId: authUser.id, created, linked: true });
  }

  // Do not create Auth users for removed/anonymized profiles.
  const removed = await client.query(`select count(*)::int as c from public.profiles where status = 'removed' and auth_user_id is not null`);
  if (removed.rows[0].c > 0) {
    await client.query(`update public.profiles set auth_user_id = null where status = 'removed'`);
  }

  const unmapped = await client.query(`select count(*)::int as c from public.profiles where status = 'active' and auth_user_id is null`);
  console.log(JSON.stringify({ linked: report, activeUnmapped: unmapped.rows[0].c }, null, 2));
  if (unmapped.rows[0].c !== 0) throw new Error('Some active profiles are still not linked to Supabase Auth.');
} finally {
  await client.end().catch(() => {});
}
