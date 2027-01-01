import { Worker } from 'node:worker_threads';
import { DB_SCHEMA } from './config';

/**
 * THRIVE data layer — Supabase PostgreSQL.
 *
 * All reads and writes go through the worker in pg-worker.mjs using the
 * server-only SUPABASE_DB_URL connection. The exported all/get/run/tx API is
 * synchronous so the existing Express routes keep their behaviour and checks.
 * SQLite is no longer opened by the application.
 */

export type SqlParam = string | number | bigint | null | Uint8Array | boolean | undefined;

const BUFFER_BYTES = 64 * 1024 * 1024;
const HEADER_BYTES = 64;
const QUERY_TIMEOUT_MS = 90_000;

const shared = new SharedArrayBuffer(HEADER_BYTES + BUFFER_BYTES);
const state = new Int32Array(shared, 0, 16);
const response = new Uint8Array(shared, HEADER_BYTES);

const worker = new Worker(new URL('./pg-worker.mjs', import.meta.url), {
  // Do not pass tsx/--input-type flags to the plain Node worker.
  execArgv: [],
  workerData: {
    connectionString: process.env.SUPABASE_DB_URL || process.env.DATABASE_URL || '',
    schema: DB_SCHEMA || '',
    sharedBuffer: shared,
    control: 0,
  },
});
worker.unref();

function normalize(params: SqlParam[]): (string | number | null | Uint8Array)[] {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    if (typeof p === 'bigint') return Number(p);
    return p;
  });
}

interface WorkerResult {
  ok: boolean;
  result?: { rows: Record<string, unknown>[]; rowCount: number };
  error?: { message: string; code?: string; detail?: string; constraint?: string };
}

function invokeMessage(message: Record<string, unknown>): unknown {
  if (Atomics.load(state, 0) !== 0) {
    throw new Error('A previous database call did not finish.');
  }
  Atomics.store(state, 0, 1);
  worker.postMessage(message);
  const waited = Atomics.wait(state, 0, 1, QUERY_TIMEOUT_MS);
  if (waited === 'timed-out') {
    Atomics.store(state, 0, 0);
    throw new Error('Database query timed out.');
  }
  const length = Atomics.load(state, 1);
  try {
    const text = Buffer.from(response.buffer, response.byteOffset, length).toString('utf8');
    const parsed = JSON.parse(text) as WorkerResult;
    if (!parsed.ok) {
      const error = new Error(parsed.error?.message || 'Database query failed.') as Error & {
        code?: string;
        detail?: string;
        constraint?: string;
      };
      error.code = parsed.error?.code;
      error.detail = parsed.error?.detail;
      error.constraint = parsed.error?.constraint;
      throw error;
    }
    return parsed.result;
  } finally {
    Atomics.store(state, 0, 0);
  }
}

function invoke(sql: string, params: SqlParam[]): { rows: Record<string, unknown>[]; rowCount: number } {
  const result = invokeMessage({ type: 'query', sql, params: normalize(params) }) as
    | { rows: Record<string, unknown>[]; rowCount: number }
    | undefined;
  return result || { rows: [], rowCount: 0 };
}

/** Synchronous bridge for private Supabase Storage calls used by proof handling. */
export function callStorageBridge<T>(payload: {
  action: 'upload' | 'download' | 'delete';
  bucket: string;
  path: string;
  mime?: string;
  base64?: string;
}): T {
  return invokeMessage({ type: 'storage', ...payload }) as T;
}

export function all<T = Record<string, unknown>>(sql: string, ...params: SqlParam[]): T[] {
  if (txDepth > 0) flushTxQueue();
  return invoke(sql, params).rows as T[];
}

export function get<T = Record<string, unknown>>(sql: string, ...params: SqlParam[]): T | undefined {
  if (txDepth > 0) flushTxQueue();
  return (invoke(sql, params).rows[0] as T | undefined) ?? undefined;
}

export function run(sql: string, ...params: SqlParam[]): { changes: number; lastInsertRowid: number | bigint } {
  if (txDepth > 0) {
    // INSERT OR IGNORE callers read .changes, so run it immediately. Other
    // writes are queued and sent as one batch before the next read or COMMIT.
    if (!/\bINSERT\s+OR\s+IGNORE\b/i.test(sql)) {
      txQueue.push({ sql, params: normalize(params) });
      return { changes: 0, lastInsertRowid: 0 };
    }
    flushTxQueue();
  }
  const result = invoke(sql, params);
  return { changes: result.rowCount || 0, lastInsertRowid: 0 };
}

let txDepth = 0;
let txQueue: { sql: string; params: (string | number | null | Uint8Array)[] }[] = [];

function flushTxQueue(): void {
  if (txQueue.length === 0) return;
  const batch = txQueue;
  txQueue = [];
  invokeMessage({ type: 'batch', statements: batch });
}

/** Run a synchronous callback inside one PostgreSQL transaction (savepoint when nested). */
export function tx<T>(fn: () => T): T {
  const savepoint = txDepth > 0 ? `thrive_sp_${txDepth}` : null;
  if (savepoint) flushTxQueue();
  invoke(savepoint ? `SAVEPOINT ${savepoint}` : 'BEGIN', []);
  txDepth += 1;
  try {
    const result = fn();
    flushTxQueue();
    invoke(savepoint ? `RELEASE SAVEPOINT ${savepoint}` : 'COMMIT', []);
    txDepth -= 1;
    return result;
  } catch (error) {
    txDepth -= 1;
    txQueue = [];
    try {
      invoke(savepoint ? `ROLLBACK TO SAVEPOINT ${savepoint}` : 'ROLLBACK', []);
    } catch {
      // ignore rollback error and keep the original error
    }
    throw error;
  }
}

export const DEFAULT_SETTINGS: Record<string, string> = {
  communityName: 'THRIVE',
  baseCurrency: 'INR',
  expenseRequireProof: 'false',
  publicStatsEnabled: 'true',
  publicLeaderboardEnabled: 'true',
  allowPublicProfiles: 'true',
  registrationNote: 'Membership is by invitation only.',
  allowRegistration: 'true',
  scoreWeights: JSON.stringify({ earnings: 0.4, growth: 0.2, consistency: 0.2, goals: 0.2 }),
  riskReviewThreshold: '45',
  riskManualValue: '50000',
  demoDataLoaded: 'false',
};

let settingsCache: { map: Record<string, string>; at: number } | null = null;
const SETTINGS_TTL_MS = 60_000;

function loadSettingsMap(): Record<string, string> {
  if (settingsCache && Date.now() - settingsCache.at < SETTINGS_TTL_MS) return settingsCache.map;
  const rows = all<{ key: string; value: string }>('SELECT key, value FROM app_settings');
  const map: Record<string, string> = { ...DEFAULT_SETTINGS };
  for (const r of rows) map[r.key] = r.value;
  settingsCache = { map, at: Date.now() };
  return map;
}

export function invalidateSettingsCache(): void {
  settingsCache = null;
}

export function getSetting(key: string): string {
  return loadSettingsMap()[key] ?? DEFAULT_SETTINGS[key] ?? '';
}

export function getBoolSetting(key: string): boolean {
  return getSetting(key) === 'true';
}

export function setSetting(key: string, value: string | boolean | number, actorId?: string | null): void {
  run(
    `INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    key,
    String(value),
    new Date().toISOString(),
    actorId ?? null
  );
  settingsCache = null;
}

export function getSettings() {
  const map = loadSettingsMap();
  return {
    communityName: map.communityName || 'THRIVE',
    baseCurrency: (map.baseCurrency === 'USD' ? 'USD' : 'INR') as 'INR' | 'USD',
    expenseRequireProof: map.expenseRequireProof === 'true',
    publicStatsEnabled: map.publicStatsEnabled === 'true',
    publicLeaderboardEnabled: map.publicLeaderboardEnabled === 'true',
    allowPublicProfiles: map.allowPublicProfiles === 'true',
    registrationNote: map.registrationNote || '',
    allowRegistration: map.allowRegistration !== 'false',
    scoreWeights: parseScoreWeights(map.scoreWeights),
    riskReviewThreshold: Math.max(0, Math.min(100, Number(map.riskReviewThreshold) || 45)),
    riskManualValue: Math.max(0, Number(map.riskManualValue) || 50000),
    demoDataLoaded: map.demoDataLoaded === 'true',
  };
}

function parseScoreWeights(raw: string | undefined): { earnings: number; growth: number; consistency: number; goals: number } {
  const fallback = { earnings: 0.4, growth: 0.2, consistency: 0.2, goals: 0.2 };
  if (!raw) return fallback;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    const out = {
      earnings: Number(value.earnings),
      growth: Number(value.growth),
      consistency: Number(value.consistency),
      goals: Number(value.goals),
    };
    if (Object.values(out).some((n) => !Number.isFinite(n) || n < 0)) return fallback;
    return out;
  } catch {
    return fallback;
  }
}
