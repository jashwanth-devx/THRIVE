/**
 * PostgreSQL worker for the synchronous THRIVE data layer.
 *
 * The existing Express route code calls synchronous database helpers. This worker
 * runs `pg` on one shared connection and returns each result through a shared
 * buffer, so the server talks to Supabase PostgreSQL without changing every route.
 * Queries are serialized, which also makes the synchronous tx() helper safe.
 */
import { parentPort, workerData } from 'node:worker_threads';
import pg from 'pg';

const { connectionString, schema, sharedBuffer } = workerData;
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_SECRET = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';

// Return numbers as JavaScript numbers and timestamps as ISO strings, matching
// the shapes the existing route code already expects.
pg.types.setTypeParser(1082, (v) => v); // date keys stay in the database calendar
pg.types.setTypeParser(20, (v) => Number.parseInt(v, 10)); // int8 / COUNT(*)
pg.types.setTypeParser(1700, (v) => Number.parseFloat(v)); // numeric
pg.types.setTypeParser(1184, (v) => new Date(v).toISOString()); // timestamptz
pg.types.setTypeParser(1114, (v) => new Date(`${v.replace(' ', 'T')}Z`).toISOString()); // timestamp

// Worker threads share memory; keep the offsets explicit and small.
const state = new Int32Array(sharedBuffer, 0, 16);
const response = new Uint8Array(sharedBuffer, 64);

let client = null;

function sslConfig() {
  try {
    const host = new URL(connectionString || '').hostname;
    if (host === 'localhost' || host === '127.0.0.1') return undefined;
  } catch {
    // fall through to ssl
  }
  return { rejectUnauthorized: true, ...(process.env.SUPABASE_DB_CA ? { ca: process.env.SUPABASE_DB_CA } : {}) };
}

function secureConnectionString() {
  try {
    const url = new URL(connectionString);
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return connectionString;
    // pg parses SSL URL parameters after the explicit ssl option. Keep TLS verification
    // controlled here even when a copied pooler URL includes sslmode=require.
    for (const key of ['ssl','sslmode','sslcert','sslkey','sslrootcert','uselibpqcompat']) url.searchParams.delete(key);
    return url.toString();
  } catch {
    return connectionString;
  }
}

async function connect() {
  if (client) return client;
  if (!connectionString) throw new Error('Missing SUPABASE_DB_URL. Save it in project secrets.');
  const next = new pg.Client({
    connectionString: secureConnectionString(),
    ssl: sslConfig(),
    ...(schema ? { options: `-c search_path=${schema},public` } : {}),
    keepAlive: true,
    connectionTimeoutMillis: 20_000,
  });
  next.on('error', () => {
    if (client === next) client = null;
  });
  await next.connect();
  if (schema) await next.query(`set search_path to "${schema.replace(/"/g, '')}", public`);
  client = next;
  return client;
}

function sqlLiteral(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'number' || typeof value === 'bigint') return Number.isFinite(Number(value)) ? String(value) : 'NULL';
  if (value instanceof Uint8Array) return `'\\x${Buffer.from(value).toString('hex')}'`;
  return `'${String(value).replace(/'/g, "''")}'`;
}

function rewriteSql(sql, inlineParams = null) {
  let text = String(sql);
  const ignoreConflict = /\bINSERT\s+OR\s+IGNORE\b/i.test(text);
  text = text.replace(/\bINSERT\s+OR\s+IGNORE\s+INTO\b/gi, 'INSERT INTO');
  if (ignoreConflict && !/\bON\s+CONFLICT\b/i.test(text)) {
    text = `${text.trimEnd()} ON CONFLICT DO NOTHING`;
  }
  // SQLite LIKE ignores letter case; PostgreSQL ILIKE keeps that behaviour.
  text = text.replace(/\bLIKE\b/gi, 'ILIKE');

  // Convert SQLite-style ? placeholders to PostgreSQL $1, $2, ... while
  // skipping quoted string literals and dollar-quoted blocks.
  let out = '';
  let index = 0;
  let inSingle = false;
  let inDouble = false;
  let inDollar = false;
  let dollarTag = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (inDollar) {
      out += ch;
      if (ch === '$' && text.startsWith(dollarTag, i)) {
        out += text.slice(i + 1, i + dollarTag.length);
        i += dollarTag.length - 1;
        inDollar = false;
        dollarTag = '';
      }
      continue;
    }
    if (inSingle) {
      out += ch;
      if (ch === "'" && next === "'") {
        out += next;
        i += 1;
      } else if (ch === "'") {
        inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      out += ch;
      if (ch === '"' && next === '"') {
        out += next;
        i += 1;
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      out += ch;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      out += ch;
      continue;
    }
    if (ch === '$') {
      const match = text.slice(i).match(/^\$[A-Za-z0-9_]*\$/);
      if (match) {
        dollarTag = match[0];
        inDollar = true;
        out += dollarTag;
        i += dollarTag.length - 1;
        continue;
      }
    }
    if (ch === '?') {
      if (inlineParams) out += sqlLiteral(inlineParams[index]);
      else out += `$${index + 1}`;
      index += 1;
      continue;
    }
    out += ch;
  }
  return out;
}

function finish(payload) {
  const bytes = Buffer.from(JSON.stringify(payload), 'utf8');
  if (bytes.length > response.length) {
    const fallback = Buffer.from(
      JSON.stringify({ ok: false, error: { message: 'Database response exceeded the bridge buffer.', code: 'RESULT_TOO_LARGE' } }),
      'utf8'
    );
    response.set(fallback);
    Atomics.store(state, 1, fallback.length);
  } else {
    response.set(bytes);
    Atomics.store(state, 1, bytes.length);
  }
  Atomics.store(state, 0, 2);
  Atomics.notify(state, 0);
}

function encodeObjectPath(value) {
  return String(value)
    .split('/')
    .filter((part) => part.length > 0)
    .map(encodeURIComponent)
    .join('/');
}

async function callStorageApi(pathname, options) {
  if (!SUPABASE_URL || !SUPABASE_SECRET) throw new Error('Supabase Storage is not configured.');
  const response = await fetch(`${SUPABASE_URL}/storage/v1${pathname}`, options);
  if (!response.ok && response.status !== 404) {
    const text = await response.text().catch(() => '');
    const error = new Error(`Supabase Storage ${options?.method || 'GET'} failed (${response.status}): ${text.slice(0, 200)}`);
    error.code = 'STORAGE_ERROR';
    throw error;
  }
  return response;
}

async function handleStorage(message) {
  const bucket = String(message.bucket || 'proofs');
  const objectPath = encodeObjectPath(message.path);
  const headers = { apikey: SUPABASE_SECRET, Authorization: `Bearer ${SUPABASE_SECRET}` };
  if (message.action === 'upload') {
    const response = await callStorageApi(`/object/${encodeURIComponent(bucket)}/${objectPath}`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': message.mime || 'application/octet-stream', 'x-upsert': 'true' },
      body: Buffer.from(String(message.base64 || ''), 'base64'),
    });
    if (!response.ok) throw new Error(`Supabase Storage upload failed (${response.status}).`);
    await response.text().catch(() => '');
    return { path: message.path };
  }
  if (message.action === 'download') {
    const response = await callStorageApi(`/object/${encodeURIComponent(bucket)}/${objectPath}`, {
      method: 'GET',
      headers,
    });
    if (response.status === 404) {
      const error = new Error('Proof file is missing.');
      error.code = 'STORAGE_NOT_FOUND';
      throw error;
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    return { base64: bytes.toString('base64'), contentType: response.headers.get('content-type') || '' };
  }
  if (message.action === 'delete') {
    const response = await callStorageApi(`/object/${encodeURIComponent(bucket)}/${objectPath}`, {
      method: 'DELETE',
      headers,
    });
    await response.text().catch(() => '');
    return { deleted: response.status !== 404 };
  }
  throw new Error(`Unknown storage action: ${message.action}`);
}

parentPort.on('message', async (message) => {
  if (!message || (message.type !== 'query' && message.type !== 'storage' && message.type !== 'batch')) return;
  try {
    if (message.type === 'storage') {
      const result = await handleStorage(message);
      finish({ ok: true, result });
      return;
    }
    const db = await connect();
    if (message.type === 'batch') {
      const statements = Array.isArray(message.statements) ? message.statements : [];
      if (statements.length === 0) {
        finish({ ok: true, result: { rows: [], rowCount: 0 } });
        return;
      }
      // Inline values and run the whole batch in one round trip inside the open transaction.
      const text = statements
        .map((st) => rewriteSql(st.sql, Array.isArray(st.params) ? st.params : []))
        .join(';\n');
      const result = await db.query(text);
      const results = Array.isArray(result) ? result : [result];
      const last = results[results.length - 1] || { rows: [], rowCount: 0 };
      finish({ ok: true, result: { rows: last.rows || [], rowCount: last.rowCount ?? 0 } });
      return;
    }
    const sql = rewriteSql(message.sql);
    const result = await db.query(sql, Array.isArray(message.params) ? message.params : []);
    finish({ ok: true, result: { rows: result.rows || [], rowCount: result.rowCount ?? 0 } });
  } catch (error) {
    const code = error && typeof error === 'object' ? error.code : undefined;
    if (code === '57P01' || code === '08006' || code === 'ECONNRESET' || code === 'ETIMEDOUT') {
      try {
        await client?.end();
      } catch {
        // ignore cleanup error
      }
      client = null;
    }
    finish({
      ok: false,
      error: {
        message: error instanceof Error ? error.message : String(error),
        code,
        detail: error && typeof error === 'object' ? error.detail : undefined,
        constraint: error && typeof error === 'object' ? error.constraint : undefined,
      },
    });
  }
});
