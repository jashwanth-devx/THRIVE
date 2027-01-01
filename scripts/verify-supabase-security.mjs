#!/usr/bin/env node
/**
 * Verify Supabase Auth + Row Level Security with real accounts.
 *
 * Creates two temporary Member accounts, one temp transaction and one private
 * proof object, checks Member/Admin/Anon access through the Supabase APIs, then
 * removes every temporary row, object and Auth user in finally.
 *
 * Requires SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY and
 * SUPABASE_DB_URL. Nothing is left in the project after the check.
 */
import crypto from 'node:crypto';
import pg from 'pg';

const URL_BASE = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const PUB = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || '';
const SECRET = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const DB_URL = process.env.SUPABASE_DB_URL || '';
if (!URL_BASE || !PUB || !SECRET || !DB_URL) {
  console.error('Missing SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY or SUPABASE_DB_URL.');
  process.exit(1);
}

function sslFor(url) {
  try {
    const host = new URL(url).hostname;
    if (host === 'localhost' || host === '127.0.0.1') return undefined;
  } catch {
    // use ssl
  }
  return { rejectUnauthorized: false };
}

const adminHeaders = { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' };
const runId = crypto.randomBytes(4).toString('hex');
const emails = {
  a: `rls.member.a+${runId}@thrive.local`,
  b: `rls.member.b+${runId}@thrive.local`,
};
const password = `RlsCheck#${crypto.randomBytes(6).toString('hex')}`;
const profileA = `rls-a-${runId}`;
const profileB = `rls-b-${runId}`;
const txA = crypto.randomUUID();
const txB = crypto.randomUUID();
const noteA = crypto.randomUUID();
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const storagePath = `${txA}/rls-${runId}.png`;
const proofPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');

const createdAuthIds = [];
const results = [];
const db = new pg.Client({ connectionString: DB_URL, ssl: sslFor(DB_URL) });

function check(name, condition, detail = '') {
  results.push({ name, ok: Boolean(condition), detail });
  console.log(`${condition ? '  PASS' : '  FAIL'}  ${name}${condition ? '' : `  ${detail}`}`);
}

async function signIn(email, pass = password) {
  const res = await fetch(`${URL_BASE}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: PUB, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: pass }),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) throw new Error(`Sign-in failed for ${email}: ${res.status}`);
  return data.access_token;
}

async function rest(pathname, token) {
  const headers = { apikey: PUB };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${URL_BASE}/rest/v1/${pathname}`, { headers });
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, body, text };
}

async function restWrite(pathname, token, method, body, prefer = 'return=representation') {
  const res = await fetch(`${URL_BASE}/rest/v1/${pathname}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), apikey: PUB, 'Content-Type': 'application/json', Prefer: prefer },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, text: await res.text() };
}

async function createTempAuthUser(email, profileId) {
  const res = await fetch(`${URL_BASE}/auth/v1/admin/users`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { thrive_profile_id: profileId, role: 'member' } }),
  });
  const data = await res.json();
  if (!res.ok || !data.id) throw new Error(`Could not create temp auth user: ${res.status} ${data.msg || ''}`);
  createdAuthIds.push(data.id);
  return data.id;
}

async function main() {
  await db.connect();
  const ownerToken = await signIn(process.env.OWNER_EMAIL || 'owner@thrive.local', process.env.OWNER_PASSWORD || '').catch(() => null);
  const adminToken = await signIn(process.env.MEMBER_EMAIL || 'riya@thrive.local', process.env.MEMBER_PASSWORD || '').catch(() => null);
  const authA = await createTempAuthUser(emails.a, profileA);
  const authB = await createTempAuthUser(emails.b, profileB);
  const memberAToken = await signIn(emails.a);
  const memberBToken = await signIn(emails.b);

  await db.query('begin');
  for (const [id, authId, email] of [[profileA, authA, emails.a], [profileB, authB, emails.b]]) {
    await db.query(
      `insert into public.profiles (id, auth_user_id, email, password_hash, display_name, username, role, status, approval_status, public_profile, joined_at, updated_at)
       values ($1, $2, $3, 'supabase-auth', $4, $5, 'member', 'active', 'approved', 0, now(), now())`,
      [id, authId, email, `RLS ${id}`, id]
    );
  }
  // Two temporary transactions so cross-member reads can be checked.
  for (const [txId, memberId, ref] of [[txA, profileA, `RLS-${runId}-A`], [txB, profileB, `RLS-${runId}-B`]]) {
    await db.query(
      `insert into public.transactions
        (id, ref, member_id, type, amount, currency, original_amount, original_currency, original_date, source, payment_method, description, status, rate_to_base, rate_date, converted_amount, base_currency, created_at, updated_at)
       values ($1, $2, $3, 'income', 10, 'INR', 10, 'INR', $4, 'RLS check', 'None', 'Temporary RLS check row', 'Pending', 1, $4, 10, 'INR', now(), now())`,
      [txId, ref, memberId, today]
    );
  }
  await db.query(
    `insert into public.notifications (id, member_id, type, title, body, link, is_read, created_at)
     values ($1, $2, 'security', 'RLS check', 'Temporary RLS check notification', '/app', 0, now())`,
    [noteA, profileA]
  );
  await db.query('commit');

  // Private proof object uploaded by the server-only key.
  const upload = await fetch(`${URL_BASE}/storage/v1/object/proofs/${storagePath}`, {
    method: 'POST',
    headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'Content-Type': 'image/png', 'x-upsert': 'true' },
    body: proofPng,
  });
  check('Server can upload a private proof object', upload.ok, `status ${upload.status}`);

  const anonProfiles = await rest('profiles?select=id,email', null);
  check('Anonymous cannot read private profiles table', [401, 403].includes(anonProfiles.status), `status ${anonProfiles.status}`);
  const anonPublic = await rest('public_profiles?select=id,display_name,username', null);
  check('Anonymous can read safe public profile view', anonPublic.status === 200 && Array.isArray(anonPublic.body), `status ${anonPublic.status}`);
  check('Public profile view hides email and private fields', anonPublic.status === 200 && !anonPublic.text.includes('@thrive.local') && !anonPublic.text.includes('password'), 'private fields found');
  const anonTx = await rest('transactions?select=id', null);
  check('Anonymous cannot read transactions table', [401, 403].includes(anonTx.status), `status ${anonTx.status}`);

  const memberAProfiles = await rest('profiles?select=id,email,role', memberAToken);
  const memberAProfileIds = Array.isArray(memberAProfiles.body) ? memberAProfiles.body.map((r) => r.id) : [];
  check('Member sees only their own profile row', memberAProfiles.status === 200 && memberAProfileIds.length === 1 && memberAProfileIds[0] === profileA, memberAProfiles.text.slice(0, 200));
  const hashRead = await rest('profiles?select=password_hash', memberAToken);
  check('Member cannot read password_hash', [401, 403].includes(hashRead.status), `status ${hashRead.status}`);
  const settingsRead = await rest('app_settings?select=key,value', memberAToken);
  check('Member cannot read app_settings', settingsRead.status === 200 && Array.isArray(settingsRead.body) && settingsRead.body.length === 0, settingsRead.text.slice(0, 150));
  const auditRead = await rest('audit_logs?select=id&limit=1', memberAToken);
  check('Member cannot read audit_logs', auditRead.status === 200 && Array.isArray(auditRead.body) && auditRead.body.length === 0, auditRead.text.slice(0, 150));
  const sessionsRead = await rest('sessions?select=id', memberAToken);
  check('Member cannot read sessions table', sessionsRead.status === 200 && Array.isArray(sessionsRead.body) && sessionsRead.body.length === 0, sessionsRead.text.slice(0, 150));

  const memberATx = await rest('transactions?select=id,ref,member_id', memberAToken);
  const memberATxIds = Array.isArray(memberATx.body) ? memberATx.body.map((r) => r.id) : [];
  check('Member sees only their own transactions', memberATx.status === 200 && memberATxIds.length === 1 && memberATxIds[0] === txA, `ids ${JSON.stringify(memberATxIds)}`);
  const memberBTx = await rest('transactions?select=id,member_id', memberBToken);
  const memberBTxIds = Array.isArray(memberBTx.body) ? memberBTx.body.map((r) => r.id) : [];
  check('Other member cannot see member A transactions', memberBTx.status === 200 && memberBTxIds.length === 1 && memberBTxIds[0] === txB, `ids ${JSON.stringify(memberBTxIds)}`);

  const memberANotes = await rest('notifications?select=id,member_id', memberAToken);
  const memberANoteIds = Array.isArray(memberANotes.body) ? memberANotes.body.map((r) => r.id) : [];
  check('Member sees only their own notifications', memberANotes.status === 200 && memberANoteIds.length === 1 && memberANoteIds[0] === noteA, memberANotes.text.slice(0, 180));
  const memberBNotes = await rest('notifications?select=id', memberBToken);
  check('Other member cannot see member A notifications', memberBNotes.status === 200 && Array.isArray(memberBNotes.body) && memberBNotes.body.length === 0, memberBNotes.text.slice(0, 150));

  const roleUpdate = await restWrite(`profiles?id=eq.${profileA}`, memberAToken, 'PATCH', { role: 'owner' });
  check('Member cannot promote their own role', [401, 403].includes(roleUpdate.status), `status ${roleUpdate.status} ${roleUpdate.text.slice(0, 120)}`);
  const roleAfter = await db.query('select role from public.profiles where id = $1', [profileA]);
  check('Role stayed member after blocked update', roleAfter.rows[0]?.role === 'member', String(roleAfter.rows[0]?.role));

  const nowIso = new Date().toISOString();
  const crossInsert = await restWrite('transactions', memberAToken, 'POST', {
    id: crypto.randomUUID(), ref: `RLS-BAD-${runId}`, member_id: profileB, type: 'income', amount: 1, currency: 'INR',
    original_amount: 1, original_currency: 'INR', original_date: today, description: 'Cross member insert must fail', created_at: nowIso, updated_at: nowIso,
  });
  check('Member cannot insert a transaction for another member', [401, 403].includes(crossInsert.status), `status ${crossInsert.status}`);
  const ownInsert = await restWrite('transactions', memberAToken, 'POST', {
    id: crypto.randomUUID(), ref: `RLS-OK-${runId}`, member_id: profileA, type: 'income', amount: 1, currency: 'INR',
    original_amount: 1, original_currency: 'INR', original_date: today, description: 'Own RLS insert check', status: 'Pending', created_at: nowIso, updated_at: nowIso,
  });
  check('Member can insert a valid transaction for themselves', [200, 201].includes(ownInsert.status), `status ${ownInsert.status} ${ownInsert.text.slice(0, 150)}`);
  const memberBSeesOwnInsert = await rest(`transactions?select=id&member_id=eq.${profileA}`, memberBToken);
  check('Other member still cannot see the new member A row', memberBSeesOwnInsert.status === 200 && Array.isArray(memberBSeesOwnInsert.body) && memberBSeesOwnInsert.body.length === 0, memberBSeesOwnInsert.text.slice(0, 150));

  if (ownerToken) {
    const ownerTx = await rest(`transactions?select=id&id=in.(${txA},${txB})`, ownerToken);
    const ownerIds = Array.isArray(ownerTx.body) ? ownerTx.body.map((r) => r.id) : [];
    check('Owner can review member transactions under RLS', ownerTx.status === 200 && ownerIds.includes(txA) && ownerIds.includes(txB), `ids ${JSON.stringify(ownerIds)}`);
  } else {
    check('Owner Supabase Auth login works for RLS check', false, 'owner sign-in failed');
  }
  if (adminToken) {
    const adminSettings = await rest('app_settings?select=key&limit=1', adminToken);
    check('Admin can read app_settings under RLS', adminSettings.status === 200 && Array.isArray(adminSettings.body) && adminSettings.body.length > 0, adminSettings.text.slice(0, 150));
  } else {
    check('Admin Supabase Auth login works for RLS check', false, 'admin sign-in failed');
  }

  async function downloadProof(token) {
    const headers = { apikey: PUB };
    if (token) headers.Authorization = `Bearer ${token}`;
    return fetch(`${URL_BASE}/storage/v1/object/proofs/${storagePath}`, { headers });
  }
  const anonProof = await downloadProof(null);
  check('Anonymous cannot download private proof', [400, 401, 403, 404].includes(anonProof.status), `status ${anonProof.status}`);
  const memberAProof = await downloadProof(memberAToken);
  check('Proof owner can download their private proof', memberAProof.ok, `status ${memberAProof.status}`);
  const memberBProof = await downloadProof(memberBToken);
  check('Other member cannot download member A proof', !memberBProof.ok, `status ${memberBProof.status}`);

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} security checks passed.`);
  if (failed.length > 0) process.exitCode = 1;
}

async function cleanup() {
  try {
    await db.query('begin').catch(() => {});
    await db.query('delete from public.transactions where member_id = any($1::text[])', [[profileA, profileB]]).catch(() => {});
    await db.query('delete from public.notifications where member_id = any($1::text[])', [[profileA, profileB]]).catch(() => {});
    await db.query('delete from public.profiles where id = any($1::text[])', [[profileA, profileB]]).catch(() => {});
    await db.query('commit').catch(() => {});
  } catch {
    // best effort
  }
  await fetch(`${URL_BASE}/storage/v1/object/proofs/${storagePath}`, { method: 'DELETE', headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}` } }).catch(() => {});
  for (const id of createdAuthIds) {
    await fetch(`${URL_BASE}/auth/v1/admin/users/${id}`, { method: 'DELETE', headers: adminHeaders }).catch(() => {});
  }
  await db.end().catch(() => {});
}

try {
  await main();
} catch (error) {
  console.error('Security check crashed:', error.message || error);
  process.exitCode = 1;
} finally {
  await cleanup();
}
