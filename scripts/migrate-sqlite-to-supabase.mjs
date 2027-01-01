#!/usr/bin/env node
/**
 * THRIVE — copy genuine records from local SQLite to a Supabase project.
 *
 * PREREQUISITES (must be done first by the project owner):
 *   1. Create the Supabase project and run supabase/migrations/*.sql against it.
 *   2. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY as server-side secrets.
 *      Never expose SUPABASE_SERVICE_ROLE_KEY in Vite/client variables or GitHub.
 *   3. Stop the THRIVE server before running this script, so the source DB is stable.
 *
 * Usage:
 *   node scripts/migrate-sqlite-to-supabase.mjs             # inventory only
 *   node scripts/migrate-sqlite-to-supabase.mjs --apply     # create backup, then migrate
 *
 * The script only copies rows. It does not modify or delete the SQLite source.
 * Existing rows in Supabase with the same primary key are upserted (merge-duplicates).
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const ROOT = process.cwd();
const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR || 'data');
const STORAGE_DIR = path.resolve(ROOT, process.env.STORAGE_DIR || 'storage');
const PROOFS_DIR = path.join(STORAGE_DIR, 'proofs');
const DB_PATH = path.join(DATA_DIR, 'thrive.db');
const APPLY = process.argv.includes('--apply');
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
// Accept the new Supabase secret key name and the legacy service-role key name.
const SERVICE_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';

// Dependency order: parents before children.
const TABLES = [
  ['profiles', 'id'],
  // Sessions are kept so existing browser logins stay valid after the switch.
  ['sessions', 'id'],
  ['password_resets', 'id'],
  ['invitations', 'id'],
  ['projects', 'id'],
  ['project_members', null],
  ['transactions', 'id'],
  ['transaction_proofs', 'id'],
  ['verification_reviews', 'id'],
  ['verification_flags', 'id'],
  ['disputes', 'id'],
  ['correction_requests', 'id'],
  ['activities', 'id'],
  ['tasks', 'id'],
  ['goals', 'id'],
  ['habits', 'id'],
  ['habit_checkins', 'id'],
  ['budgets', 'id'],
  ['recurring_expenses', 'id'],
  ['achievements', 'id'],
  ['member_achievements', null],
  ['leaderboard_periods', 'id'],
  ['leaderboard_snapshots', 'id'],
  ['exchange_rates', 'id'],
  ['notifications', 'id'],
  ['notification_preferences', 'member_id'],
  ['community_events', 'id'],
  ['community_comments', 'id'],
  ['community_likes', null],
  ['app_settings', 'key'],
  ['audit_logs', 'id'],
  ['security_events', 'id'],
];

const db = new DatabaseSync(DB_PATH, { readOnly: true });
const countOf = (table) => db.prepare(`SELECT COUNT(*) AS c FROM "${table}"`).get().c;

const inventory = {};
for (const [table] of TABLES) inventory[table] = countOf(table);
const demoRemaining = db.prepare("SELECT COUNT(*) AS c FROM profiles WHERE is_demo = 1").get().c;
const proofsOnDisk = fs.existsSync(PROOFS_DIR)
  ? fs.readdirSync(PROOFS_DIR, { recursive: true }).filter((f) => fs.statSync(path.join(PROOFS_DIR, f)).isFile()).length
  : 0;

console.log(JSON.stringify({ dryRun: !APPLY, sourceDb: DB_PATH, demoRemaining, proofsOnDisk, inventory }, null, 2));

if (demoRemaining > 0) {
  console.error('\nRefusing to migrate: is_demo rows still exist. Run scripts/cleanup-demo-data.mjs first.');
  process.exit(1);
}
if (!APPLY) {
  console.log('\nInventory only. Re-run with --apply after Supabase migrations are applied.');
  process.exit(0);
}
if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('\nMissing SUPABASE_URL or SUPABASE_SECRET_KEY. Set them as server-side secrets and retry.');
  process.exit(1);
}
if (!/^https:\/\//.test(SUPABASE_URL)) {
  console.error('\nSUPABASE_URL must start with https://');
  process.exit(1);
}

// 1. Secure backup of the SQLite database before migrating.
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupDir = path.join(DATA_DIR, 'backups');
fs.mkdirSync(backupDir, { recursive: true });
const backupDb = path.join(backupDir, `thrive-before-supabase-${stamp}.db`);
const writer = new DatabaseSync(DB_PATH);
writer.exec(`VACUUM INTO '${backupDb.replaceAll("'", "''")}'`);
writer.close();
console.log(`Backup created: ${backupDb}`);

const headers = {
  apikey: SERVICE_KEY,
  Authorization: `Bearer ${SERVICE_KEY}`,
  'Content-Type': 'application/json',
};

async function api(pathname, options = {}) {
  const res = await fetch(`${SUPABASE_URL}${pathname}`, { ...options, headers: { ...headers, ...(options.headers || {}) } });
  const text = await res.text();
  if (!res.ok) throw new Error(`${options.method || 'GET'} ${pathname} -> ${res.status}: ${text.slice(0, 400)}`);
  return { text, headers: res.headers };
}

// Keep byte-for-byte values. SQLite has no PostgreSQL timestamp type, so ISO strings pass through.
function cleanRow(row) {
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === undefined) out[k] = null;
    else if (v instanceof Uint8Array) out[k] = Buffer.from(v).toString('base64');
    else if (typeof v === 'bigint') out[k] = Number(v);
    else out[k] = v;
  }
  return out;
}

// 2. Copy rows in dependency order.
for (const [table, pk] of TABLES) {
  const rows = db.prepare(`SELECT * FROM "${table}"`).all().map(cleanRow);
  if (rows.length === 0) {
    console.log(`  ${table}: 0 rows (skipped)`);
    continue;
  }
  const batchSize = 200;
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    const query = pk ? `?on_conflict=${encodeURIComponent(pk)}` : '';
    await api(`/rest/v1/${table}${query}`, {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(batch),
    });
  }
  // Verify count matches the source.
  const { headers: head } = await api(`/rest/v1/${table}?select=*&limit=1`, {
    method: 'GET',
    headers: { Prefer: 'count=exact', Range: '0-0' },
  });
  const range = head.get('content-range') || '';
  const remoteCount = Number(range.split('/')[1]);
  if (Number.isFinite(remoteCount) && remoteCount < rows.length) {
    throw new Error(`Count mismatch for ${table}: source=${rows.length}, supabase=${remoteCount}`);
  }
  console.log(`  ${table}: migrated ${rows.length} rows (supabase total ${Number.isFinite(remoteCount) ? remoteCount : '?'})`);
}

// 3. Upload private proof files to the private "proofs" bucket.
const proofs = db.prepare('SELECT transaction_id, stored_name, mime_type FROM transaction_proofs').all();
let uploaded = 0;
for (const p of proofs) {
  const localPath = path.join(PROOFS_DIR, p.stored_name);
  if (!fs.existsSync(localPath)) {
    console.warn(`  proof missing on disk, skipped: ${p.stored_name}`);
    continue;
  }
  const objectPath = p.stored_name.split('/').map(encodeURIComponent).join('/');
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/proofs/${objectPath}`, {
    method: 'POST',
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': p.mime_type || 'application/octet-stream',
      'x-upsert': 'true',
    },
    body: fs.readFileSync(localPath),
  });
  if (!res.ok) throw new Error(`Upload failed for ${p.stored_name}: ${res.status} ${(await res.text()).slice(0, 300)}`);
  uploaded += 1;
}
console.log(`  storage/proofs: uploaded ${uploaded}/${proofs.length} private files`);

console.log('\nMigration copy finished. Verify the live API, RLS, and storage access before deleting the SQLite backup.');
