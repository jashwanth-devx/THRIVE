/**
 * End-to-end API integration tests for THRIVE.
 *
 * Starts its own production server on a random local port against an isolated
 * temporary schema in the Supabase project and a temporary private Storage
 * bucket. Test auth users use +run-id email addresses and are deleted afterwards.
 * The real public schema and proofs bucket are never modified by these tests.
 *
 * Run with: npm run test:api
 */
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = 3100 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'thrive-api-test-'));
const DATA_DIR = path.join(TMP, 'data');
const STORAGE_DIR = path.join(TMP, 'storage');

const RUN_ID = crypto.randomBytes(4).toString('hex');
const SCHEMA = `thrive_test_${RUN_ID}`;
const BUCKET = `proofs_test_${RUN_ID}`;
const MAIL = (local: string) => `${local}+${RUN_ID}@thrive.local`;
const OWNER = { email: MAIL('owner'), password: 'ThriveOwner#2026' };
const RIYA = { email: MAIL('riya'), password: 'ThriveMember#2026' };
const KABIR = { email: MAIL('kabir'), password: 'ThriveMember#2026' };

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_SECRET = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const SUPABASE_DB_URL = process.env.SUPABASE_DB_URL || '';
if (!SUPABASE_URL || !SUPABASE_SECRET || !SUPABASE_DB_URL) {
  throw new Error('API tests need SUPABASE_URL, SUPABASE_SECRET_KEY and SUPABASE_DB_URL in the environment.');
}
const adminHeaders = {
  apikey: SUPABASE_SECRET,
  Authorization: `Bearer ${SUPABASE_SECRET}`,
  'Content-Type': 'application/json',
};
let sqlClient: pg.Client | null = null;

function databaseOptions(url: string) {
  const u = new URL(url);
  if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return { connectionString: url };
  for (const key of ['ssl','sslmode','sslcert','sslkey','sslrootcert','uselibpqcompat']) u.searchParams.delete(key);
  return { connectionString: u.toString(), ssl: { rejectUnauthorized: true, ...(process.env.SUPABASE_DB_CA ? { ca: process.env.SUPABASE_DB_CA } : {}) } };
}

async function setupTestResources(): Promise<void> {
  sqlClient = new pg.Client(databaseOptions(SUPABASE_DB_URL));
  await sqlClient.connect();
  await sqlClient.query(`create schema if not exists "${SCHEMA}"`);
  let schemaSql = fs.readFileSync(path.join(ROOT, 'supabase', 'migrations', '202612300001_initial_schema.sql'), 'utf8');
  schemaSql = schemaSql.replace(/create extension if not exists pgcrypto;/gi, '');
  schemaSql = schemaSql.replace(/auth_user_id uuid unique references auth\.users\(id\) on delete set null,/g, 'auth_user_id uuid unique,');
  schemaSql = schemaSql.replaceAll('public.', `"${SCHEMA}".`);
  await sqlClient.query(schemaSql);
  const bucket = await fetch(`${SUPABASE_URL}/storage/v1/bucket`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      id: BUCKET,
      name: BUCKET,
      public: false,
      file_size_limit: 8388608,
      allowed_mime_types: ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'],
    }),
  });
  if (!bucket.ok && bucket.status !== 409) {
    throw new Error(`Could not create test bucket: ${bucket.status} ${(await bucket.text()).slice(0, 200)}`);
  }
}

async function cleanupTestResources(): Promise<void> {
  // Delete test auth users by their unique +run-id email marker.
  try {
    for (let page = 1; page <= 20; page += 1) {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users?page=${page}&per_page=200`, { headers: adminHeaders });
      if (!res.ok) break;
      const data = (await res.json()) as { users?: { id: string; email?: string }[] };
      const batch = data.users || [];
      for (const user of batch) {
        if (String(user.email || '').includes(`+${RUN_ID}@thrive.local`)) {
          await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${user.id}`, { method: 'DELETE', headers: adminHeaders }).catch(() => {});
        }
      }
      if (batch.length < 200) break;
    }
  } catch {
    // best effort
  }
  try {
    const cleanup = new pg.Client(databaseOptions(SUPABASE_DB_URL));
    await cleanup.connect();
    try {
      await cleanup.query(`drop schema if exists "${SCHEMA}" cascade`);
      const objects = await cleanup.query('select name from storage.objects where bucket_id = $1', [BUCKET]);
      const names = objects.rows.map((r) => r.name as string);
      if (names.length > 0) {
        await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}`, {
          method: 'DELETE',
          headers: adminHeaders,
          body: JSON.stringify({ prefixes: names }),
        }).catch(() => {});
      }
    } finally {
      await cleanup.end().catch(() => {});
    }
    await fetch(`${SUPABASE_URL}/storage/v1/bucket/${BUCKET}`, { method: 'DELETE', headers: adminHeaders }).catch(() => {});
  } catch (error) {
    console.error('Test resource cleanup warning:', error);
  }
}

// A real 1x1 PNG. The duplicate test reuses the exact same bytes; other tests
// append a unique marker so their file hashes differ.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);
const UNIQUE_PNG = (marker: string) => Buffer.concat([PNG, Buffer.from(`\n${marker}\n`, 'utf8')]);

function todayKey(): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

type Json = Record<string, any>;

class ApiClient {
  cookie = '';

  constructor(private readonly base = BASE) {}

  async request(
    pathName: string,
    options: { method?: string; body?: unknown; form?: FormData; noAuth?: boolean; omitOrigin?: boolean } = {}
  ): Promise<{ status: number; data: Json; headers: Headers }> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (!options.noAuth && this.cookie) headers.Cookie = this.cookie;
    if (!options.omitOrigin) headers.Origin = this.base;
    let body: BodyInit | undefined;
    if (options.form) {
      body = options.form;
    } else if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.body);
    }
    const response = await fetch(`${this.base}${pathName}`, {
      method: options.method || (body !== undefined ? 'POST' : 'GET'),
      headers,
      body,
      redirect: 'manual',
    });
    const setCookies = response.headers.getSetCookie?.() ?? [];
    for (const raw of setCookies) {
      const match = raw.match(/^thrive_session=([^;]*)/);
      if (match) this.cookie = match[1] ? `thrive_session=${match[1]}` : '';
    }
    const text = await response.text();
    let data: Json = {};
    try {
      data = text ? (JSON.parse(text) as Json) : {};
    } catch {
      data = { raw: text };
    }
    return { status: response.status, data, headers: response.headers };
  }

  get(pathName: string) {
    return this.request(pathName);
  }
  post(pathName: string, body?: unknown) {
    return this.request(pathName, { method: 'POST', body });
  }
  patch(pathName: string, body?: unknown) {
    return this.request(pathName, { method: 'PATCH', body });
  }
  put(pathName: string, body?: unknown) {
    return this.request(pathName, { method: 'PUT', body });
  }
  delete(pathName: string) {
    return this.request(pathName, { method: 'DELETE' });
  }
  async login(email: string, password: string) {
    const res = await this.post('/api/auth/login', { email, password });
    return res;
  }
}

function incomeForm(overrides: Record<string, string> = {}, proof?: { bytes: Buffer; name?: string }) {
  const form = new FormData();
  const fields: Record<string, string> = {
    type: 'income',
    amount: '120',
    currency: 'USD',
    originalDate: todayKey(),
    source: 'Client Work',
    paymentMethod: 'Stripe',
    description: 'Integration test income with private proof',
    action: 'submit',
    verifyAccurate: 'true',
    ...overrides,
  };
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null) form.append(key, value);
  }
  if (proof) form.append('proof', new Blob([new Uint8Array(proof.bytes)], { type: 'image/png' }), proof.name || 'proof.png');
  return form;
}

function expenseForm(overrides: Record<string, string> = {}, proof?: { bytes: Buffer; name?: string }) {
  const form = new FormData();
  const fields: Record<string, string> = {
    type: 'expense',
    amount: '1000',
    currency: 'INR',
    originalDate: todayKey(),
    category: 'Software',
    paymentMethod: 'UPI',
    description: 'Integration test expense for verified profit',
    action: 'submit',
    verifyAccurate: 'true',
    ...overrides,
  };
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null) form.append(key, value);
  }
  if (proof) form.append('proof', new Blob([new Uint8Array(proof.bytes)], { type: 'image/png' }), proof.name || 'receipt.png');
  return form;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
function close(actual: number, expected: number, tolerance = 0.02) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `Expected ${actual} to be within ${tolerance} of ${expected}`);
}

const results: { name: string; ok: boolean; error?: string }[] = [];
let server: ChildProcess | null = null;
let serverOutput = '';

async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  PASS  ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.stack || error.message : String(error);
    results.push({ name, ok: false, error: message });
    console.log(`  FAIL  ${name}\n${message.split('\n').slice(0, 4).map((line) => `        ${line}`).join('\n')}`);
  }
}

async function waitForServer(): Promise<void> {
  const deadline = Date.now() + 600_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      // server still starting
    }
    if (server && server.exitCode !== null) throw new Error(`Server exited early with code ${server.exitCode}\n${serverOutput}`);
    await sleep(250);
  }
  throw new Error(`Server did not start in time\n${serverOutput}`);
}

async function main() {
  console.log(`THRIVE API tests — isolated Supabase schema ${SCHEMA} and bucket ${BUCKET}`);
  await setupTestResources();
  server = spawn(path.join(ROOT, 'node_modules', '.bin', 'tsx'), ['server/index.ts'], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(PORT),
      APP_URL: BASE,
      DATA_DIR,
      STORAGE_DIR,
      DB_SCHEMA: SCHEMA,
      PROOF_BUCKET: BUCKET,
      OWNER_EMAIL: OWNER.email,
      MEMBER_EMAIL: RIYA.email,
      DEMO_MEMBER_EMAIL: KABIR.email,
      DEMO_MEMBER_PASSWORD: KABIR.password,
      OCR_ENABLED: 'false',
      SEED_DEMO_DATA: 'true',
      SEED_SKIP_PREV_MONTH: 'true',
      SKIP_STARTUP_FINALIZE: 'true',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout?.on('data', (chunk: Buffer) => { serverOutput += chunk.toString(); });
  server.stderr?.on('data', (chunk: Buffer) => { serverOutput += chunk.toString(); });
  await waitForServer();

  const anon = new ApiClient();
  const owner = new ApiClient();
  const riya = new ApiClient();
  const kabir = new ApiClient();

  // Shared values across tests
  let baseline: { revenue: number; expenses: number; profit: number };
  let incomeTxId = '';
  let incomeProofId = '';
  let incomeConverted = 0;
  let expenseTxId = '';

  // -------------------------------------------------------------------------
  // Authentication and access control
  // -------------------------------------------------------------------------
  await test('Rejects an invalid password', async () => {
    const res = await anon.login(OWNER.email, 'definitely-the-wrong-password');
    assert.equal(res.status, 401);
    assert.ok(res.data.error);
  });

  await test('Blocks anonymous access to private data, allows public overview', async () => {
    assert.equal((await anon.get('/api/dashboard')).status, 401);
    assert.equal((await anon.get('/api/admin/overview')).status, 401);
    assert.equal((await anon.get('/api/transactions')).status, 401);
    assert.equal((await anon.get('/api/proofs/any/signed')).status, 401);
    const overview = await anon.get('/api/public/overview');
    assert.equal(overview.status, 200);
    assert.equal(typeof overview.data.stats?.verifiedProfit, 'number');
  });

  await test('Signs in seeded owner, admin and demo member', async () => {
    for (const [client, account] of [[owner, OWNER], [riya, RIYA], [kabir, KABIR]] as const) {
      const res = await client.login(account.email, account.password);
      assert.equal(res.status, 200, `login failed for ${account.email}: ${JSON.stringify(res.data)}`);
      assert.ok(client.cookie.startsWith('thrive_session='));
      const me = await client.get('/api/auth/me');
      assert.equal(me.status, 200);
      assert.equal(me.data.user.email, account.email);
    }
  });

  await test('Rejects cross-site state-changing requests without a matching origin', async () => {
    const res = await owner.request('/api/projects', { method: 'POST', body: {}, omitOrigin: true });
    // Missing Origin is allowed (non-browser clients), but a foreign Origin must be blocked.
    const foreign = await fetch(`${BASE}/api/projects`, {
      method: 'POST',
      headers: { Origin: 'https://evil.example', Cookie: owner.cookie, 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(foreign.status, 403);
    assert.notEqual(res.status, 403);
  });

  await test('Logout ends the session', async () => {
    const temp = new ApiClient();
    assert.equal((await temp.login(OWNER.email, OWNER.password)).status, 200);
    assert.equal((await temp.get('/api/auth/me')).status, 200);
    const out = await temp.post('/api/auth/logout');
    assert.equal(out.status, 200);
    const me = await temp.get('/api/auth/me');
    assert.equal(me.status, 401);
  });

  await test('Members cannot use admin endpoints or edit another member\'s record', async () => {
    assert.equal((await kabir.get('/api/admin/members')).status, 403);
    assert.equal((await kabir.post('/api/admin/invitations', { email: 'x@example.com', role: 'member', expiresInDays: 7 })).status, 403);
    const evidenceRead = await kabir.get('/api/transactions/tx-o1');
    assert.ok([403, 404].includes(evidenceRead.status), `expected 403/404, got ${evidenceRead.status}`);
    // Administrators may read records for review, but still cannot edit another member's record.
    const kabirReadsAdmin = await kabir.get('/api/transactions/tx-r1');
    assert.ok([403, 404].includes(kabirReadsAdmin.status), `expected 403/404, got ${kabirReadsAdmin.status}`);
    assert.equal((await riya.get('/api/transactions/tx-k1')).status, 200);
    const edit = await riya.patch('/api/transactions/tx-o1', { description: 'Tampered description by another member' });
    assert.equal(edit.status, 403);
    const ownerView = await owner.get('/api/transactions/tx-o1');
    assert.equal(ownerView.status, 200);
    assert.notEqual(ownerView.data.transaction.description, 'Tampered description by another member');
  });

  // -------------------------------------------------------------------------
  // Invitations
  // -------------------------------------------------------------------------
  let newMemberClient: ApiClient | null = null;
  await test('Invitation can be created, inspected, accepted once, and reused acceptance fails', async () => {
    const created = await owner.post('/api/admin/invitations', { email: MAIL('newmember'), role: 'member', expiresInDays: 7 });
    assert.equal(created.status, 201);
    assert.equal(created.data.delivery, 'manual');
    const token = String(created.data.inviteUrl).split('/invite/')[1];
    assert.ok(token && token.length >= 20);

    const info = await anon.get(`/api/auth/invite/${token}`);
    assert.equal(info.status, 200);
    assert.equal(info.data.valid, true);
    assert.ok(String(info.data.email).endsWith('@thrive.local'), 'invite info should show the masked email domain');

    newMemberClient = new ApiClient();
    const accepted = await newMemberClient.post('/api/auth/accept-invite', {
      token,
      displayName: 'New Member',
      username: 'new_member',
      password: 'StrongPass#2026',
      bio: 'Joined through an integration test invitation.',
    });
    assert.equal(accepted.status, 201);
    assert.equal(accepted.data.user.email, MAIL('newmember'));
    assert.equal(accepted.data.user.role, 'member');
    const me = await newMemberClient.get('/api/auth/me');
    assert.equal(me.status, 200);

    const reused = await new ApiClient().post('/api/auth/accept-invite', {
      token,
      displayName: 'Second Attempt',
      username: 'second_attempt',
      password: 'StrongPass#2026',
    });
    assert.ok([400, 409, 410].includes(reused.status), `expected rejection, got ${reused.status}`);
    const infoAfter = await anon.get(`/api/auth/invite/${token}`);
    assert.equal(infoAfter.data.valid, false);
  });

  await test('Expired invitation cannot be accepted', async () => {
    const created = await owner.post('/api/admin/invitations', { email: MAIL('expired'), role: 'member', expiresInDays: 1 });
    assert.equal(created.status, 201);
    const token = String(created.data.inviteUrl).split('/invite/')[1];
    await sqlClient!.query(`UPDATE "${SCHEMA}".invitations SET expires_at = $1 WHERE id = $2`, [new Date(Date.now() - 60_000).toISOString(), created.data.invitation.id]);
    const info = await anon.get(`/api/auth/invite/${token}`);
    assert.equal(info.status, 200);
    assert.equal(info.data.valid, false);
    assert.equal(info.data.status, 'Expired');
    const accepted = await new ApiClient().post('/api/auth/accept-invite', {
      token,
      displayName: 'Expired Person',
      username: 'expired_person',
      password: 'StrongPass#2026',
    });
    assert.ok([400, 409, 410].includes(accepted.status), `expected rejection, got ${accepted.status}`);
  });

  await test('Revoked invitation stops working', async () => {
    const created = await owner.post('/api/admin/invitations', { email: MAIL('revoked'), role: 'member', expiresInDays: 7 });
    assert.equal(created.status, 201);
    const token = String(created.data.inviteUrl).split('/invite/')[1];
    const revoked = await owner.delete(`/api/admin/invitations/${created.data.invitation.id}`);
    assert.equal(revoked.status, 200);
    const info = await anon.get(`/api/auth/invite/${token}`);
    assert.equal(info.data.valid, false);
    assert.equal(info.data.status, 'Revoked');
  });

  // -------------------------------------------------------------------------
  // Suspension
  // -------------------------------------------------------------------------
  await test('Suspended member loses existing access and cannot sign in until restored', async () => {
    const suspend = await owner.patch('/api/admin/members/m-kabir', { status: 'suspended' });
    assert.equal(suspend.status, 200);
    assert.equal(suspend.data.member.status, 'suspended');
    assert.equal((await kabir.get('/api/dashboard')).status, 401);
    const blocked = await new ApiClient().login(KABIR.email, KABIR.password);
    assert.equal(blocked.status, 403);
    assert.equal(blocked.data.code, 'ACCOUNT_SUSPENDED');
    const restore = await owner.patch('/api/admin/members/m-kabir', { status: 'active' });
    assert.equal(restore.status, 200);
    const login = await kabir.login(KABIR.email, KABIR.password);
    assert.equal(login.status, 200);
  });

  // -------------------------------------------------------------------------
  // Proof submission, private proof access and verification workflow
  // -------------------------------------------------------------------------
  await test('Captures verified baseline totals before new activity', async () => {
    const res = await owner.get('/api/admin/overview');
    assert.equal(res.status, 200);
    baseline = { revenue: res.data.stats.verifiedRevenue, expenses: res.data.stats.verifiedExpenses, profit: res.data.stats.verifiedProfit };
    assert.equal(typeof baseline.profit, 'number');
  });

  await test('Income submission without proof is rejected (server-side)', async () => {
    const res = await riya.request('/api/transactions', {
      method: 'POST',
      form: incomeForm({ amount: '1500', currency: 'INR', paymentMethod: 'UPI', description: 'Missing proof must be blocked' }),
    });
    assert.equal(res.status, 422);
    assert.match(`${res.data.error} ${JSON.stringify(res.data.fields || {})}`, /proof/i);
  });

  await test('Income with proof is stored as Pending with original currency and converted estimate', async () => {
    const res = await riya.request('/api/transactions', {
      method: 'POST',
      form: incomeForm(
        { amount: '120', currency: 'USD', txnReference: 'TEST-USD-REF-001', customerName: 'Test Client', projectId: 'pr-bloom' },
        { bytes: PNG, name: 'test-usd-income.png' }
      ),
    });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    const tx = res.data.transaction;
    incomeTxId = tx.id;
    incomeConverted = tx.convertedAmount;
    assert.equal(tx.status, 'Pending');
    assert.equal(tx.currency, 'USD');
    assert.equal(tx.amount, 120);
    assert.equal(tx.originalAmount, 120);
    assert.equal(tx.originalCurrency, 'USD');
    assert.ok(tx.rateToBase > 0, 'rate must be stored');
    assert.ok(tx.rateDate, 'rate date must be stored');
    close(tx.convertedAmount, Math.round(120 * tx.rateToBase * 100) / 100, 0.02);
    assert.ok(tx.proofs?.length === 1);
    incomeProofId = tx.proofs[0].id;
  });

  await test('Private proof is available only to authorized viewers via an expiring signed link', async () => {
    const ownerSigned = await owner.get(`/api/proofs/${incomeProofId}/signed`);
    assert.equal(ownerSigned.status, 200);
    assert.ok(String(ownerSigned.data.url).length > 10);
    const ownerDetail = await owner.get(`/api/transactions/${incomeTxId}`);
    assert.equal(ownerDetail.status, 200);
    assert.ok(ownerDetail.data.audit.some((a: Json) => /proof/i.test(a.action)));
    const anonSigned = await anon.get(`/api/proofs/${incomeProofId}/signed`);
    assert.equal(anonSigned.status, 401);
    const kabirSigned = await kabir.get(`/api/proofs/${incomeProofId}/signed`);
    assert.ok([403, 404].includes(kabirSigned.status), `expected 403/404, got ${kabirSigned.status}`);
    const riyaDetail = await riya.get(`/api/transactions/${incomeTxId}`);
    assert.equal(riyaDetail.status, 200);
    assert.equal(riyaDetail.data.transaction.status, 'Pending');
  });

  await test('A member cannot review or approve their own submission', async () => {
    const res = await riya.post(`/api/transactions/${incomeTxId}/review`, { action: 'approve', note: 'Self approval attempt' });
    assert.equal(res.status, 403);
    assert.equal(res.data.code, 'SELF_REVIEW');
    assert.equal((await owner.get(`/api/transactions/${incomeTxId}`)).data.transaction.status, 'Pending');
  });

  await test('Rejection requires a reason; member can dispute; admin overturn verifies and updates totals', async () => {
    const noReason = await owner.post(`/api/transactions/${incomeTxId}/review`, { action: 'reject' });
    assert.equal(noReason.status, 422);

    const rejected = await owner.post(`/api/transactions/${incomeTxId}/review`, { action: 'reject', note: 'Payment date in the proof is not readable.' });
    assert.equal(rejected.status, 200);
    assert.equal(rejected.data.transaction.status, 'Rejected');

    const dispute = await riya.post(`/api/transactions/${incomeTxId}/dispute`, { reason: 'The proof clearly shows the payment date and amount.' });
    assert.equal(dispute.status, 201);
    assert.equal(dispute.data.transaction.status, 'Disputed');

    const disputes = await owner.get('/api/admin/disputes');
    assert.equal(disputes.status, 200);
    const match = disputes.data.disputes.find((d: Json) => d.transactionId === incomeTxId);
    assert.ok(match, 'dispute must be listed for admins');
    assert.equal(match.status, 'Open');

    const resolved = await owner.post(`/api/admin/disputes/${match.id}/resolve`, { action: 'overturn', resolution: 'Reviewed the proof manually and confirmed the payment.' });
    assert.equal(resolved.status, 200);
    assert.equal(resolved.data.transactionStatus, 'Verified');

    const detail = await owner.get(`/api/transactions/${incomeTxId}`);
    assert.equal(detail.data.transaction.status, 'Verified');
    assert.equal(detail.data.transaction.verifiedBy, 'm-owner');
    assert.ok(detail.data.transaction.reviews.length >= 2);
    assert.ok(detail.data.transaction.proofs.length === 1);

    const overview = await owner.get('/api/admin/overview');
    close(overview.data.stats.verifiedRevenue, baseline.revenue + incomeConverted);
    close(overview.data.stats.verifiedProfit, baseline.profit + incomeConverted);
    close(overview.data.stats.verifiedExpenses, baseline.expenses);

    const audit = await owner.get('/api/admin/audit?q=dispute.resolve');
    assert.equal(audit.status, 200);
    assert.ok(audit.data.logs.some((entry: Json) => entry.action === 'dispute.resolve' && entry.actorName === 'Aarav Mehta'));
  });

  await test('Duplicate reference and duplicate proof file raise high-risk flags; approval requires explicit override', async () => {
    const res = await riya.request('/api/transactions', {
      method: 'POST',
      form: incomeForm(
        { amount: '120', currency: 'USD', txnReference: 'TEST-USD-REF-001', customerName: 'Test Client', description: 'Duplicate reference and proof file test' },
        { bytes: PNG, name: 'duplicate-income.png' }
      ),
    });
    assert.equal(res.status, 201);
    const dupId = res.data.transaction.id;
    assert.equal(res.data.transaction.status, 'Pending');

    let detail: Json | null = null;
    for (let i = 0; i < 20; i++) {
      detail = (await owner.get(`/api/transactions/${dupId}`)).data;
      const flags = (detail?.transaction?.flags || []) as Json[];
      if (flags.some((f) => f.code === 'duplicate_file') && flags.some((f) => f.code === 'duplicate_reference')) break;
      await sleep(150);
    }
    const flags = (detail?.transaction?.flags || []) as Json[];
    assert.ok(flags.some((f) => f.code === 'duplicate_file'), 'duplicate file flag expected');
    assert.ok(flags.some((f) => f.code === 'duplicate_reference'), 'duplicate reference flag expected');
    assert.ok(['Pending', 'Under Review'].includes(detail?.transaction?.status), 'risk flags must never auto-approve or auto-reject');

    const blocked = await owner.post(`/api/transactions/${dupId}/review`, { action: 'approve', note: 'Trying to approve without override.' });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.data.code, 'HIGH_RISK_FLAGS');

    const rejected = await owner.post(`/api/transactions/${dupId}/review`, { action: 'reject', note: 'Duplicate reference and duplicate proof file.' });
    assert.equal(rejected.status, 200);
    assert.equal(rejected.data.transaction.status, 'Rejected');
  });

  await test('Expense approval reduces profit but never counts as revenue', async () => {
    const submitted = await riya.request('/api/transactions', {
      method: 'POST',
      form: expenseForm({ amount: '1000', currency: 'INR', projectId: 'pr-bloom' }, { bytes: UNIQUE_PNG('expense-1'), name: 'software-receipt.png' }),
    });
    assert.equal(submitted.status, 201, JSON.stringify(submitted.data));
    expenseTxId = submitted.data.transaction.id;
    assert.equal(submitted.data.transaction.status, 'Pending');
    assert.equal(submitted.data.transaction.type, 'expense');
    assert.equal(submitted.data.transaction.category, 'Software');

    const approved = await owner.post(`/api/transactions/${expenseTxId}/review`, { action: 'approve', note: 'Receipt matches the expense.' });
    assert.equal(approved.status, 200);
    assert.equal(approved.data.transaction.status, 'Verified');

    const overview = await owner.get('/api/admin/overview');
    close(overview.data.stats.verifiedRevenue, baseline.revenue + incomeConverted);
    close(overview.data.stats.verifiedExpenses, baseline.expenses + 1000);
    close(overview.data.stats.verifiedProfit, baseline.profit + incomeConverted - 1000);
  });

  await test('Correction request cannot be self-approved; approval updates the value and preserves the original', async () => {
    const requested = await riya.post(`/api/transactions/${expenseTxId}/correction`, {
      reason: 'The software invoice was 900, not 1000.',
      amount: 900,
    });
    assert.equal(requested.status, 201, JSON.stringify(requested.data));
    const correction = requested.data.corrections.find((c: Json) => c.status === 'Open');
    assert.ok(correction, 'open correction request expected');
    assert.equal(correction.requestedChanges.amount, 900);

    const self = await riya.post(`/api/admin/corrections/${correction.id}/resolve`, { action: 'approve', note: 'Approving my own request.' });
    assert.equal(self.status, 403);
    assert.equal(self.data.code, 'SELF_REVIEW');

    const approved = await owner.post(`/api/admin/corrections/${correction.id}/resolve`, { action: 'approve', note: 'Verified against the updated invoice.' });
    assert.equal(approved.status, 200);

    const detail = await owner.get(`/api/transactions/${expenseTxId}`);
    assert.equal(detail.data.transaction.amount, 900);
    assert.equal(detail.data.transaction.originalAmount, 1000, 'original submitted amount must be preserved');
    assert.equal(detail.data.transaction.convertedAmount, 900);
    assert.equal(detail.data.transaction.status, 'Verified');
    assert.ok(detail.data.transaction.reviews.some((r: Json) => r.action === 'correction_approved'));

    const overview = await owner.get('/api/admin/overview');
    close(overview.data.stats.verifiedRevenue, baseline.revenue + incomeConverted);
    close(overview.data.stats.verifiedExpenses, baseline.expenses + 900);
    close(overview.data.stats.verifiedProfit, baseline.profit + incomeConverted - 900);
  });

  await test('Reversing a verified income reduces verified revenue and profit and keeps a reversal record', async () => {
    const reversed = await owner.post(`/api/transactions/${incomeTxId}/reverse`, { reason: 'Test reversal: the client returned the payment.' });
    assert.equal(reversed.status, 201, JSON.stringify(reversed.data));
    assert.ok(reversed.data.reversalId);
    const detail = await owner.get(`/api/transactions/${incomeTxId}`);
    assert.equal(detail.data.transaction.status, 'Reversed');
    const reversal = detail.data.related.find((t: Json) => t.type === 'reversal');
    assert.ok(reversal, 'linked reversal record expected');
    assert.equal(reversal.status, 'Reversed');
    assert.equal(reversal.reversalOfType, 'income');
    assert.equal(reversal.parentTransactionId, incomeTxId);
    assert.equal(reversal.convertedAmount, incomeConverted);

    const overview = await owner.get('/api/admin/overview');
    close(overview.data.stats.verifiedRevenue, baseline.revenue);
    close(overview.data.stats.verifiedExpenses, baseline.expenses + 900);
    close(overview.data.stats.verifiedProfit, baseline.profit - 900);
  });

  await test('Leaderboards exclude pending income and include newly verified income', async () => {
    const beforeRes = await riya.get('/api/leaderboards?period=weekly&metric=revenue');
    assert.equal(beforeRes.status, 200);
    assert.equal(beforeRes.data.baseCurrency, 'INR');
    const beforeRow = (beforeRes.data.rows as Json[]).find((r) => r.memberId === 'm-kabir');
    assert.ok(beforeRow, 'Kabir should have a weekly row from seeded verified income');
    const beforeRevenue = beforeRow.score;

    const submitted = await kabir.request('/api/transactions', {
      method: 'POST',
      form: incomeForm(
        {
          amount: '50000',
          currency: 'INR',
          paymentMethod: 'UPI',
          txnReference: 'TEST-KABIR-BIG-001',
          customerName: 'Ledger Client',
          projectId: 'pr-pixelforge',
          description: 'Integration test verified income for leaderboard',
        },
        { bytes: UNIQUE_PNG('kabir-1'), name: 'kabir-income.png' }
      ),
    });
    assert.equal(submitted.status, 201, JSON.stringify(submitted.data));
    const kabirTxId = submitted.data.transaction.id;
    assert.equal(submitted.data.transaction.status, 'Pending');

    const midRes = await riya.get('/api/leaderboards?period=weekly&metric=revenue');
    const midRow = (midRes.data.rows as Json[]).find((r) => r.memberId === 'm-kabir');
    assert.ok(midRow, 'Kabir row should still exist while the new income is pending');
    assert.equal(midRow.score, beforeRevenue, 'pending income must not change the verified leaderboard');

    // Wait for the async risk scan so the approval decision has complete signals.
    for (let i = 0; i < 20; i++) {
      const d = await owner.get(`/api/transactions/${kabirTxId}`);
      if (d.data.transaction.verificationConfidence !== null && d.data.transaction.verificationConfidence !== undefined) break;
      await sleep(150);
    }
    const approved = await owner.post(`/api/transactions/${kabirTxId}/review`, { action: 'approve', note: 'Proof matches the bank credit.' });
    assert.equal(approved.status, 200, JSON.stringify(approved.data));
    assert.equal(approved.data.transaction.status, 'Verified');

    const afterRes = await riya.get('/api/leaderboards?period=weekly&metric=revenue');
    const afterRow = (afterRes.data.rows as Json[]).find((r) => r.memberId === 'm-kabir');
    assert.ok(afterRow, 'Kabir row should exist after approval');
    close(afterRow.score, beforeRevenue + 50000, 0.01);
  });

  await test('Daily, weekly, monthly and all-time leaderboards return verified rows and multiple metrics', async () => {
    for (const period of ['daily', 'weekly', 'monthly', 'all_time']) {
      const res = await riya.get(`/api/leaderboards?period=${period}&metric=profit`);
      assert.equal(res.status, 200, `period=${period}: ${JSON.stringify(res.data)}`);
      assert.ok(Array.isArray(res.data.rows));
      assert.equal(typeof res.data.metricLabel, 'string');
      assert.ok(res.data.period?.startKey);
    }
    const margin = await riya.get('/api/leaderboards?period=weekly&metric=margin');
    assert.equal(margin.status, 200);
    const bad = await riya.get('/api/leaderboards?period=weekly&metric=not-a-metric');
    assert.equal(bad.status, 422);
  });

  await test('Weekly archive snapshots exist and the live period cannot be finalized early', async () => {
    const periodsRes = await owner.get('/api/admin/leaderboards');
    assert.equal(periodsRes.status, 200);
    const weekly = periodsRes.data.weekly as Json[];
    const archived = weekly.find((p) => p.ended && p.finalizedAt);
    assert.ok(archived, 'finalizeDuePeriods should have archived ended weeks on startup');
    const snapshot = await riya.get(`/api/leaderboards?period=weekly&metric=profit&anchor=${archived.startKey}`);
    assert.equal(snapshot.status, 200);
    assert.equal(snapshot.data.period.archived, true);
    assert.equal(snapshot.data.period.key, archived.key);

    const live = weekly.find((p) => !p.ended);
    assert.ok(live, 'a live weekly period should exist');
    const early = await owner.post('/api/admin/leaderboards/finalize', { periodType: 'weekly', anchor: live.startKey });
    assert.equal(early.status, 409);
    assert.equal(early.data.code, 'PERIOD_ACTIVE');

    // Finalizing an already archived period returns the existing snapshot and does not rewrite it.
    const refinalize = await owner.post('/api/admin/leaderboards/finalize', { periodType: 'weekly', anchor: archived.startKey });
    assert.equal(refinalize.status, 200);
    const snapshotAfter = await riya.get(`/api/leaderboards?period=weekly&metric=profit&anchor=${archived.startKey}`);
    assert.deepEqual(snapshotAfter.data.rows, snapshot.data.rows, 'archived snapshot rows must stay unchanged');
  });

  await test('Public leaderboard and profiles expose only authorized information', async () => {
    const board = await anon.get('/api/public/leaderboard?period=weekly&metric=profit');
    assert.equal(board.status, 200);
    assert.ok(Array.isArray(board.data.rows));
    const profile = await anon.get('/api/public/members/riya');
    assert.equal(profile.status, 200);
    assert.equal(profile.data.profile.email, undefined);
    assert.equal(profile.data.profile.email, undefined);
    assert.ok(!JSON.stringify(profile.data).includes('TEST-USD-REF-001'), 'private references must not leak to public profiles');
    assert.ok(!JSON.stringify(profile.data).includes('proofId'), 'proofs must not leak to public profiles');
    const privateOrMissing = await anon.get('/api/public/members/does-not-exist');
    assert.equal(privateOrMissing.status, 404);
  });

  await test('Audit log records proof views, reviews and financial corrections', async () => {
    const audit = await owner.get('/api/admin/audit?limit=100');
    assert.equal(audit.status, 200);
    const actions = (audit.data.logs as Json[]).map((l) => l.action);
    for (const expected of ['transaction.submit', 'transaction.reverse', 'dispute.resolve', 'correction.resolve', 'admin.member_update', 'invitation.create']) {
      assert.ok(actions.includes(expected), `audit log should include ${expected}`);
    }
    assert.ok(actions.some((a) => /proof/i.test(a)), 'proof viewing should be audited');
    const security = await owner.get('/api/admin/security');
    assert.equal(security.status, 200);
    assert.ok((security.data.events as Json[]).length > 0, 'suspended/blocked login should create a security event');
  });

  await test('Admin settings reject changing reporting currency once transactions exist', async () => {
    const current = await owner.get('/api/admin/settings');
    assert.equal(current.status, 200);
    const before = current.data.settings;
    assert.equal(before.baseCurrency, 'INR');
    const blocked = await owner.put('/api/admin/settings', {
      communityName: before.communityName,
      baseCurrency: 'USD',
      expenseRequireProof: before.expenseRequireProof,
      publicStatsEnabled: before.publicStatsEnabled,
      publicLeaderboardEnabled: before.publicLeaderboardEnabled,
      allowPublicProfiles: before.allowPublicProfiles,
      registrationNote: before.registrationNote || '',
    });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.data.code, 'BASE_CURRENCY_LOCKED');
  });

  // -------------------------------------------------------------------------
  // New platform features: approvals, planning, community, scores, exports
  // -------------------------------------------------------------------------

  await test('Open registration creates pending accounts that require admin approval', async () => {
    const current = await owner.get('/api/admin/settings');
    assert.equal(current.status, 200);
    const base = current.data.settings;
    const enabled = await owner.put('/api/admin/settings', {
      communityName: base.communityName,
      baseCurrency: base.baseCurrency,
      expenseRequireProof: base.expenseRequireProof,
      publicStatsEnabled: base.publicStatsEnabled,
      publicLeaderboardEnabled: base.publicLeaderboardEnabled,
      allowPublicProfiles: base.allowPublicProfiles,
      allowRegistration: true,
      scoreWeights: base.scoreWeights,
      riskReviewThreshold: base.riskReviewThreshold,
      riskManualValue: base.riskManualValue,
      registrationNote: base.registrationNote || '',
    });
    assert.equal(enabled.status, 200, JSON.stringify(enabled.data));
    assert.equal(enabled.data.settings.allowRegistration, true);

    const anon = new ApiClient();
    const reg = await anon.post('/api/auth/register', {
      displayName: 'New Founder',
      email: MAIL('new.founder'),
      username: 'newfounder',
      password: 'NewFounderPass#2026',
      bio: 'Building a studio.',
    });
    assert.equal(reg.status, 201, JSON.stringify(reg.data));
    assert.equal(reg.data.pending, true);
    const dup = await anon.post('/api/auth/register', {
      displayName: 'New Founder',
      email: MAIL('new.founder'),
      username: 'otherfounder',
      password: 'NewFounderPass#2026',
    });
    assert.equal(dup.status, 409);

    const pendingClient = new ApiClient();
    const blockedLogin = await pendingClient.login(MAIL('new.founder'), 'NewFounderPass#2026');
    assert.equal(blockedLogin.status, 403);
    const meBlocked = await pendingClient.get('/api/auth/me');
    assert.notEqual(meBlocked.status, 200);

    const list = await owner.get('/api/admin/registrations');
    assert.equal(list.status, 200);
    const pending = (list.data.registrations as Json[]).find((r) => r.email === MAIL('new.founder'));
    assert.ok(pending, 'pending registration should be listed');
    const memberListBlocked = await kabir.get('/api/admin/registrations');
    assert.equal(memberListBlocked.status, 403);

    const rejectedCandidate = await anon.post('/api/auth/register', {
      displayName: 'Rejected Applicant',
      email: MAIL('rejected.applicant'),
      username: 'rejectedapplicant',
      password: 'RejectedPass#2026',
    });
    assert.equal(rejectedCandidate.status, 201);
    const list2 = await owner.get('/api/admin/registrations');
    const rejected = (list2.data.registrations as Json[]).find((r) => r.email === MAIL('rejected.applicant'));
    assert.ok(rejected);
    const rejectRes = await owner.post(`/api/admin/members/${rejected.id}/approval`, { decision: 'reject' });
    assert.equal(rejectRes.status, 200, JSON.stringify(rejectRes.data));
    const rejectedLogin = await new ApiClient().login(MAIL('rejected.applicant'), 'RejectedPass#2026');
    assert.equal(rejectedLogin.status, 403);

    const approveRes = await owner.post(`/api/admin/members/${pending.id}/approval`, { decision: 'approve' });
    assert.equal(approveRes.status, 200, JSON.stringify(approveRes.data));
    const approvedClient = new ApiClient();
    const login = await approvedClient.login(MAIL('new.founder'), 'NewFounderPass#2026');
    assert.equal(login.status, 200);
    assert.equal(login.data.user.approvalStatus, 'approved');
    assert.equal(login.data.user.onboardingCompleted, false);
    const me = await approvedClient.get('/api/auth/me');
    assert.equal(me.status, 200);

    // Keep registration enabled for the account deletion test; it is disabled afterwards.
    (globalThis as Json).__approvedClient = approvedClient;
    (globalThis as Json).__newMemberId = pending.id;
  });

  await test('Habits support today/yesterday check-ins, streak calculation, duplicate safety and private ownership', async () => {
    const created = await riya.post('/api/habits', { name: 'Deep work block', targetPerWeek: 5, color: '#8B5CF6' });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const habit = (created.data.habits as Json[]).find((h) => h.name === 'Deep work block');
    assert.ok(habit);
    assert.equal(habit.targetPerWeek, 5);

    const dateKey = (offsetDays: number) => {
      const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(Date.now() + offsetDays * 86400000));
      const get = (t: string) => parts.find((x) => x.type === t)?.value || '';
      return `${get('year')}-${get('month')}-${get('day')}`;
    };
    const yesterday = dateKey(-1);
    const today = dateKey(0);
    const tomorrow = dateKey(1);
    const future = await riya.post(`/api/habits/${habit.id}/checkins`, { date: tomorrow });
    assert.equal(future.status, 422);

    const first = await riya.post(`/api/habits/${habit.id}/checkins`, { date: yesterday });
    assert.equal(first.status, 200, JSON.stringify(first.data));
    const second = await riya.post(`/api/habits/${habit.id}/checkins`, { date: today });
    assert.equal(second.status, 200, JSON.stringify(second.data));
    const third = await riya.post(`/api/habits/${habit.id}/checkins`, { date: today });
    assert.equal(third.status, 200);
    const updated = (third.data.habits as Json[]).find((h) => h.id === habit.id);
    assert.ok(updated);
    assert.ok(updated.stats.currentStreak >= 2, 'streak should include yesterday and today');
    assert.equal(updated.stats.totalCheckins, 2, 'duplicate check-in must not double count');
    assert.equal(updated.stats.weeklyTarget, 5);
    assert.equal(updated.stats.todayChecked, true);

    const foreign = await kabir.post(`/api/habits/${habit.id}/checkins`, { date: today });
    assert.equal(foreign.status, 404);
    const listRiya = await riya.get('/api/habits');
    assert.equal(listRiya.status, 200);
    assert.ok((listRiya.data.habits as Json[]).some((h) => h.id === habit.id));
    const listKabir = await kabir.get('/api/habits');
    assert.ok(!(listKabir.data.habits as Json[]).some((h) => h.id === habit.id));

    const removed = await riya.delete(`/api/habits/${habit.id}`);
    assert.equal(removed.status, 200);
    assert.ok(!(removed.data.habits as Json[]).some((h) => h.id === habit.id));
  });

  await test('Budgets and recurring expenses validate input and generate pending expenses only when receipts are not required', async () => {
    const badBudget = await riya.put('/api/budgets', { category: 'Not A Category', monthlyLimit: 100 });
    assert.ok(badBudget.status === 422 || badBudget.status === 400);
    const budget = await riya.put('/api/budgets', { category: 'Software', monthlyLimit: 5000, currency: 'INR' });
    assert.equal(budget.status, 200, JSON.stringify(budget.data));
    const software = (budget.data.budgets as Json[]).find((b) => b.category === 'Software');
    assert.ok(software);
    assert.equal(software.monthlyLimit, 5000);

    const today = todayKey();
    const badRecurring = await riya.post('/api/recurring-expenses', { category: 'Software', amount: 0, currency: 'USD', paymentMethod: 'Card', description: 'Bad', frequency: 'monthly', nextDate: today });
    assert.equal(badRecurring.status, 422);

    const settings = await owner.get('/api/admin/settings');
    const before = settings.data.settings;
    if (before.expenseRequireProof) {
      const setNoProof = await owner.put('/api/admin/settings', {
        ...before,
        expenseRequireProof: false,
      });
      assert.equal(setNoProof.status, 200);
    }

    const created = await riya.post('/api/recurring-expenses', {
      category: 'Software',
      amount: 25,
      currency: 'USD',
      paymentMethod: 'Credit Card',
      description: 'Design subscription',
      frequency: 'monthly',
      nextDate: today,
    });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const rule = (created.data.recurring as Json[]).find((r) => r.description === 'Design subscription');
    assert.ok(rule);
    assert.equal(rule.currency, 'USD');
    assert.ok(created.data.created >= 1, 'due recurring expense should generate a pending expense');
    assert.ok(rule.nextDate > today, 'next date should advance after generation');

    const txs = await riya.get('/api/transactions?type=expense&limit=50');
    assert.equal(txs.status, 200);
    const generated = (txs.data.rows as Json[]).find((t) => typeof t.ref === 'string' && t.ref.startsWith('REC-') && String(t.description || '').includes('Design subscription'));
    assert.ok(generated, 'generated recurring expense should exist');
    assert.equal(generated.status, 'Pending');
    assert.equal(generated.originalCurrency, 'USD');
    assert.equal(generated.originalAmount, 25);
    assert.ok(generated.convertedAmount > 0 && generated.rateToBase > 0, 'conversion metadata must be recorded');

    // Cleanup the rule, budget, and generated pending expense so later summaries are not distorted.
    const delRule = await riya.delete(`/api/recurring-expenses/${rule.id}`);
    assert.equal(delRule.status, 200);
    const delBudget = await riya.delete(`/api/budgets/${software.id}`);
    assert.equal(delBudget.status, 200);
  });

  await test('Community feed supports likes, celebrations, comments and ownership-based deletion', async () => {
    const feed = await riya.get('/api/community?limit=30');
    assert.equal(feed.status, 200);
    const events = feed.data.events as Json[];
    assert.ok(events.length > 0, 'feed should contain seeded activity');
    const event = events[0];

    const like = await kabir.post(`/api/community/${event.id}/like`, { kind: 'like' });
    assert.equal(like.status, 200, JSON.stringify(like.data));
    assert.equal(like.data.liked, true);
    assert.equal(like.data.kind, 'like');
    const celebrate = await kabir.post(`/api/community/${event.id}/like`, { kind: 'celebrate' });
    assert.equal(celebrate.status, 200);
    assert.equal(celebrate.data.kind, 'celebrate');
    assert.equal(celebrate.data.likesCount, 1, 'switching reaction must not duplicate');
    const toggleOff = await kabir.post(`/api/community/${event.id}/like`, { kind: 'celebrate' });
    assert.equal(toggleOff.status, 200);
    assert.equal(toggleOff.data.liked, false);
    assert.equal(toggleOff.data.likesCount, 0);
    const badKind = await kabir.post(`/api/community/${event.id}/like`, { kind: 'boost' });
    assert.equal(badKind.status, 422);

    const emptyComment = await kabir.post(`/api/community/${event.id}/comments`, { body: '   ' });
    assert.equal(emptyComment.status, 422);
    const comment = await kabir.post(`/api/community/${event.id}/comments`, { body: 'Great milestone — keep going!' });
    assert.equal(comment.status, 201, JSON.stringify(comment.data));
    const commentId = comment.data.comment.id;
    const adminComment = await riya.post(`/api/community/${event.id}/comments`, { body: 'Pinned note from admin' });
    assert.equal(adminComment.status, 201, JSON.stringify(adminComment.data));
    const adminCommentId = adminComment.data.comment.id;

    const after = await riya.get('/api/community?limit=30');
    const refreshed = (after.data.events as Json[]).find((e) => e.id === event.id);
    assert.ok(refreshed);
    assert.equal(refreshed.commentsCount, 2);
    assert.equal(refreshed.comments[0].body, 'Great milestone — keep going!');
    assert.equal(refreshed.comments[0].memberUsername, 'kabir');

    // A regular member cannot delete another member's comment; an admin can moderate any comment.
    const forbiddenDelete = await kabir.delete(`/api/community/comments/${adminCommentId}`);
    assert.equal(forbiddenDelete.status, 403);
    const moderatedDelete = await riya.delete(`/api/community/comments/${commentId}`);
    assert.equal(moderatedDelete.status, 200);
    const ownDelete = await riya.delete(`/api/community/comments/${adminCommentId}`);
    assert.equal(ownDelete.status, 200);
    const finalFeed = await kabir.get('/api/community?limit=30');
    const finalEvent = (finalFeed.data.events as Json[]).find((e) => e.id === event.id);
    assert.ok(finalEvent);
    assert.equal(finalEvent.commentsCount, 0);
  });

  await test('Combined performance score and quarterly leaderboards are transparent, configurable and include verified rows', async () => {
    const res = await riya.get(`/api/leaderboards?period=quarterly&metric=performance&anchor=${todayKey()}`);
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal(res.data.metric, 'performance');
    assert.ok(res.data.scoring && res.data.scoring.weights, 'scoring weights must be exposed');
    const weights = res.data.scoring.weights;
    const sum = weights.earnings + weights.growth + weights.consistency + weights.goals;
    assert.ok(Math.abs(sum - 1) < 0.001, 'weights must sum to 1');
    assert.ok(Array.isArray(res.data.rows));
    assert.ok(res.data.rows.length > 0, 'verified activity should produce ranked rows this quarter');
    for (const row of res.data.rows as Json[]) {
      assert.ok(typeof row.score === 'number' && row.score >= 0, 'performance score should be numeric and non-negative');
    }
    assert.ok(!JSON.stringify(res.data).includes('proofId'), 'leaderboard must not expose proof ids');
    assert.ok(!JSON.stringify(res.data).includes('customerName'), 'leaderboard must not expose private customer data');

    const publicRes = await new ApiClient().get(`/api/public/leaderboard?period=quarterly&metric=performance&anchor=${todayKey()}`);
    assert.equal(publicRes.status, 200, JSON.stringify(publicRes.data));
    assert.equal(publicRes.data.metric, 'performance');

    // Owner can change weights; invalid sums are rejected and valid updates apply.
    const current = await owner.get('/api/admin/settings');
    const base = current.data.settings;
    const invalid = await owner.put('/api/admin/settings', { ...base, scoreWeights: { earnings: 0.5, growth: 0.5, consistency: 0.5, goals: 0 } });
    assert.equal(invalid.status, 422);
    const valid = await owner.put('/api/admin/settings', { ...base, scoreWeights: { earnings: 0.5, growth: 0.2, consistency: 0.1, goals: 0.2 } });
    assert.equal(valid.status, 200, JSON.stringify(valid.data));
    const after = await riya.get(`/api/leaderboards?period=quarterly&metric=performance&anchor=${todayKey()}`);
    assert.equal(after.data.scoring.weights.earnings, 0.5);
    const restore = await owner.put('/api/admin/settings', { ...base });
    assert.equal(restore.status, 200);
  });

  await test('CSV and Excel transaction exports respect authentication and include conversion metadata', async () => {
    const anonCsv = await new ApiClient().get('/api/transactions/export.csv');
    assert.equal(anonCsv.status, 401);
    const csv = await riya.get('/api/transactions/export.csv?type=income');
    assert.equal(csv.status, 200);
    assert.ok((csv.headers.get('content-type') || '').includes('text/csv'));
    const csvText = String(csv.data.raw || '');
    assert.ok(csvText.includes('Converted amount (base)'), 'CSV header should describe converted totals');
    const xls = await riya.get('/api/transactions/export.xls?type=income');
    assert.equal(xls.status, 200);
    assert.ok((xls.headers.get('content-type') || '').includes('ms-excel'));
    const xlsText = String(xls.data.raw || '');
    assert.ok(xlsText.includes('<Workbook') && xlsText.includes('Worksheet'), 'Excel export should be a SpreadsheetML workbook');
    assert.ok(!xlsText.includes('password_hash'), 'exports must never include credential data');
  });

  await test('Account backup returns private workspace data without secrets', async () => {
    const res = await riya.get('/api/account/backup');
    assert.equal(res.status, 200, JSON.stringify(res.data).slice(0, 200));
    assert.equal(res.data.format, 'thrive-account-backup-v1');
    assert.equal(res.data.profile.email, RIYA.email);
    assert.ok(Array.isArray(res.data.transactions));
    assert.ok(Array.isArray(res.data.projects));
    assert.ok(!JSON.stringify(res.data).includes('password_hash'));
    assert.ok(!JSON.stringify(res.data).includes('passwordHash'));
    const anon = await new ApiClient().get('/api/account/backup');
    assert.equal(anon.status, 401);
  });

  await test('Account deletion requires password and DELETE confirmation, anonymises the member and revokes access', async () => {
    const client = (globalThis as Json).__approvedClient as ApiClient;
    assert.ok(client, 'approved client should exist from registration test');
    const habit = await client.post('/api/habits', { name: 'Temporary habit', targetPerWeek: 3 });
    assert.equal(habit.status, 201);

    const wrong = await client.post('/api/auth/delete-account', { password: 'WrongPassword#1', confirmation: 'DELETE' });
    assert.equal(wrong.status, 422);
    const missingConfirm = await client.post('/api/auth/delete-account', { password: 'NewFounderPass#2026', confirmation: 'delete' });
    assert.equal(missingConfirm.status, 422);
    const ownerAttempt = await owner.post('/api/auth/delete-account', { password: OWNER.password, confirmation: 'DELETE' });
    assert.equal(ownerAttempt.status, 409, 'owner account must be protected');

    const deleted = await client.post('/api/auth/delete-account', { password: 'NewFounderPass#2026', confirmation: 'DELETE' });
    assert.equal(deleted.status, 200, JSON.stringify(deleted.data));
    const oldSession = await client.get('/api/auth/me');
    assert.equal(oldSession.status, 401);
    const relogin = await new ApiClient().login(MAIL('new.founder'), 'NewFounderPass#2026');
    assert.notEqual(relogin.status, 200);
    const audit = await owner.get('/api/admin/audit?limit=100');
    assert.ok((audit.data.logs as Json[]).some((l) => l.action === 'account.delete'));

    // Disable registration again so open signup is opt-in.
    const settings = await owner.get('/api/admin/settings');
    const base = settings.data.settings;
    const disabled = await owner.put('/api/admin/settings', { ...base, allowRegistration: false });
    assert.equal(disabled.status, 200);
    const blockedRegister = await new ApiClient().post('/api/auth/register', {
      displayName: 'Too Late',
      email: MAIL('too.late'),
      username: 'toolate',
      password: 'TooLatePass#2026',
    });
    assert.equal(blockedRegister.status, 403);
  });

  // -------------------------------------------------------------------------
  // Summary
  // -------------------------------------------------------------------------
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} tests passed.`);
  if (failed.length > 0) {
    console.error('\nFailed tests:');
    for (const f of failed) console.error(`- ${f.name}`);
    console.error('\nServer log (tail):\n' + serverOutput.slice(-3000));
    process.exitCode = 1;
  }
}

try {
  await main();
} catch (error) {
  console.error('Test runner crashed:', error);
  process.exitCode = 1;
} finally {
  const child = server as ChildProcess | null;
  if (child && child.exitCode === null) {
    child.kill('SIGTERM');
    await sleep(400);
    if (child.exitCode === null) child.kill('SIGKILL');
  }
  try {
    const openClient = sqlClient as pg.Client | null;
    if (openClient) await openClient.end();
  } catch {
    // best-effort cleanup
  }
  await cleanupTestResources();
  try {
    fs.rmSync(TMP, { recursive: true, force: true });
  } catch {
    // best-effort cleanup
  }
}
