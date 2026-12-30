import { DatabaseSync } from 'node:sqlite';
import { DB_PATH, IS_PROD } from './config';

export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA busy_timeout = 5000;');

export type SqlParam = string | number | bigint | null | Uint8Array | boolean | undefined;

function normalize(params: SqlParam[]): (string | number | bigint | null | Uint8Array)[] {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
}

export function all<T = Record<string, unknown>>(sql: string, ...params: SqlParam[]): T[] {
  return db.prepare(sql).all(...normalize(params)) as T[];
}

export function get<T = Record<string, unknown>>(sql: string, ...params: SqlParam[]): T | undefined {
  return db.prepare(sql).get(...normalize(params)) as T | undefined;
}

export function run(sql: string, ...params: SqlParam[]): { changes: number; lastInsertRowid: number | bigint } {
  return db.prepare(sql).run(...normalize(params)) as { changes: number; lastInsertRowid: number | bigint };
}

export function tx<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback error
    }
    throw error;
  }
}

db.exec(`
CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  bio TEXT,
  avatar_color TEXT DEFAULT '#3f3f46',
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner','admin','member')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','removed')),
  theme TEXT NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark','light')),
  display_currency TEXT NOT NULL DEFAULT 'original' CHECK (display_currency IN ('INR','USD','original')),
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  public_profile INTEGER NOT NULL DEFAULT 1,
  xp INTEGER NOT NULL DEFAULT 0,
  streak_current INTEGER NOT NULL DEFAULT 0,
  streak_best INTEGER NOT NULL DEFAULT 0,
  last_activity_date TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0,
  joined_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_member ON sessions(member_id);

CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS invitations (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member','admin')),
  token_hash TEXT NOT NULL UNIQUE,
  invited_by TEXT NOT NULL REFERENCES profiles(id),
  expires_at TEXT NOT NULL,
  accepted_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_invitations_email ON invitations(email);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES profiles(id),
  name TEXT NOT NULL,
  description TEXT,
  logo TEXT,
  category TEXT,
  kind TEXT NOT NULL DEFAULT 'Business' CHECK (kind IN ('Business','Project')),
  start_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Idea','Planning','Active','Paused','Completed','Cancelled')),
  startup_cost REAL NOT NULL DEFAULT 0 CHECK (startup_cost >= 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR','USD')),
  is_public INTEGER NOT NULL DEFAULT 1,
  is_demo INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_members (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'collaborator',
  created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, member_id)
);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  ref TEXT NOT NULL UNIQUE,
  member_id TEXT NOT NULL REFERENCES profiles(id),
  type TEXT NOT NULL CHECK (type IN ('income','expense','reversal')),
  reversal_of_type TEXT CHECK (reversal_of_type IN ('income','expense')),
  amount REAL NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL CHECK (currency IN ('INR','USD')),
  original_amount REAL NOT NULL CHECK (original_amount > 0),
  original_currency TEXT NOT NULL CHECK (original_currency IN ('INR','USD')),
  original_date TEXT NOT NULL,
  source TEXT,
  category TEXT,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  payment_method TEXT,
  txn_reference TEXT,
  txn_reference_hash TEXT,
  invoice_number TEXT,
  customer_name TEXT,
  description TEXT NOT NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Draft','Pending','Under Review','Verified','Rejected','Disputed','Reversed')),
  verification_confidence INTEGER,
  rate_to_base REAL,
  rate_date TEXT,
  converted_amount REAL,
  base_currency TEXT,
  verified_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  verified_at TEXT,
  parent_transaction_id TEXT REFERENCES transactions(id) ON DELETE SET NULL,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tx_member ON transactions(member_id);
CREATE INDEX IF NOT EXISTS idx_tx_status ON transactions(status);
CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(original_date);
CREATE INDEX IF NOT EXISTS idx_tx_verified ON transactions(verified_at);
CREATE INDEX IF NOT EXISTS idx_tx_refhash ON transactions(txn_reference_hash);
CREATE INDEX IF NOT EXISTS idx_tx_parent ON transactions(parent_transaction_id);
CREATE INDEX IF NOT EXISTS idx_tx_project ON transactions(project_id);

CREATE TABLE IF NOT EXISTS transaction_proofs (
  id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'proof' CHECK (kind IN ('proof','invoice')),
  file_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  ocr_text TEXT,
  ocr_amount REAL,
  ocr_date TEXT,
  ocr_confidence REAL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_proofs_tx ON transaction_proofs(transaction_id);
CREATE INDEX IF NOT EXISTS idx_proofs_sha ON transaction_proofs(sha256);

CREATE TABLE IF NOT EXISTS verification_reviews (
  id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  reviewer_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reviews_tx ON verification_reviews(transaction_id);

CREATE TABLE IF NOT EXISTS verification_flags (
  id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  label TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('low','medium','high')),
  detail TEXT,
  resolved INTEGER NOT NULL DEFAULT 0,
  resolved_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_flags_tx ON verification_flags(transaction_id);

CREATE TABLE IF NOT EXISTS disputes (
  id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES profiles(id),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open','Resolved','Rejected')),
  resolution TEXT,
  resolved_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS correction_requests (
  id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES profiles(id),
  requested_changes TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open','Approved','Rejected')),
  reviewer_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  review_note TEXT,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS activities (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES profiles(id),
  activity_date TEXT NOT NULL,
  activity_time TEXT,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
  status TEXT NOT NULL DEFAULT 'Completed',
  private_notes TEXT,
  leads INTEGER NOT NULL DEFAULT 0,
  contacts INTEGER NOT NULL DEFAULT 0,
  sales INTEGER NOT NULL DEFAULT 0,
  products_launched INTEGER NOT NULL DEFAULT 0,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activities_member_date ON activities(member_id, activity_date);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES profiles(id),
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  due_date TEXT,
  priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low','Medium','High','Urgent')),
  status TEXT NOT NULL DEFAULT 'To Do' CHECK (status IN ('To Do','In Progress','Completed','Blocked','Cancelled')),
  estimated_minutes INTEGER NOT NULL DEFAULT 0,
  actual_minutes INTEGER NOT NULL DEFAULT 0,
  private_notes TEXT,
  proof_file TEXT,
  completed_at TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tasks_member ON tasks(member_id, status);

CREATE TABLE IF NOT EXISTS goals (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES profiles(id),
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  goal_type TEXT NOT NULL DEFAULT 'Monthly',
  target_value REAL NOT NULL CHECK (target_value > 0),
  current_value REAL NOT NULL DEFAULT 0 CHECK (current_value >= 0),
  unit TEXT NOT NULL DEFAULT 'units',
  deadline TEXT,
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Completed','Paused','Cancelled')),
  visibility TEXT NOT NULL DEFAULT 'community' CHECK (visibility IN ('private','community','public')),
  is_challenge INTEGER NOT NULL DEFAULT 0,
  is_demo INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS achievements (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  icon TEXT NOT NULL,
  xp INTEGER NOT NULL DEFAULT 0,
  tier TEXT NOT NULL DEFAULT 'bronze'
);

CREATE TABLE IF NOT EXISTS member_achievements (
  member_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  achievement_id TEXT NOT NULL REFERENCES achievements(id) ON DELETE CASCADE,
  earned_at TEXT NOT NULL,
  PRIMARY KEY (member_id, achievement_id)
);

CREATE TABLE IF NOT EXISTS leaderboard_periods (
  id TEXT PRIMARY KEY,
  period_type TEXT NOT NULL CHECK (period_type IN ('daily','weekly','monthly','season')),
  period_key TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  label TEXT NOT NULL,
  finalized_at TEXT,
  finalized_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  UNIQUE (period_type, period_key)
);

CREATE TABLE IF NOT EXISTS leaderboard_snapshots (
  id TEXT PRIMARY KEY,
  period_id TEXT NOT NULL REFERENCES leaderboard_periods(id) ON DELETE CASCADE,
  metric TEXT NOT NULL,
  member_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  rank INTEGER NOT NULL,
  revenue REAL NOT NULL DEFAULT 0,
  expenses REAL NOT NULL DEFAULT 0,
  profit REAL NOT NULL DEFAULT 0,
  margin REAL NOT NULL DEFAULT 0,
  tasks_completed INTEGER NOT NULL DEFAULT 0,
  consistency INTEGER NOT NULL DEFAULT 0,
  clients INTEGER NOT NULL DEFAULT 0,
  goals_completed INTEGER NOT NULL DEFAULT 0,
  productivity REAL NOT NULL DEFAULT 0,
  hours REAL NOT NULL DEFAULT 0,
  score REAL NOT NULL DEFAULT 0,
  rank_change INTEGER,
  created_at TEXT NOT NULL,
  UNIQUE (period_id, metric, member_id)
);

CREATE TABLE IF NOT EXISTS exchange_rates (
  id TEXT PRIMARY KEY,
  base TEXT NOT NULL,
  quote TEXT NOT NULL,
  rate REAL NOT NULL CHECK (rate > 0),
  rate_date TEXT NOT NULL,
  source TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  UNIQUE (base, quote, rate_date)
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_member ON notifications(member_id, is_read);

CREATE TABLE IF NOT EXISTS notification_preferences (
  member_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  proof_updates INTEGER NOT NULL DEFAULT 1,
  deadlines INTEGER NOT NULL DEFAULT 1,
  leaderboard INTEGER NOT NULL DEFAULT 1,
  achievements INTEGER NOT NULL DEFAULT 1,
  community INTEGER NOT NULL DEFAULT 1,
  email_enabled INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details TEXT,
  ip TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);

CREATE TABLE IF NOT EXISTS community_events (
  id TEXT PRIMARY KEY,
  member_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link TEXT,
  is_public INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT REFERENCES profiles(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS security_events (
  id TEXT PRIMARY KEY,
  member_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  detail TEXT,
  ip TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_security_created ON security_events(created_at);

CREATE TABLE IF NOT EXISTS habits (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  color TEXT NOT NULL DEFAULT '#a1a1aa',
  target_per_week INTEGER NOT NULL DEFAULT 7 CHECK (target_per_week BETWEEN 1 AND 7),
  is_demo INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_habits_member ON habits(member_id);

CREATE TABLE IF NOT EXISTS habit_checkins (
  id TEXT PRIMARY KEY,
  habit_id TEXT NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  checkin_date TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (habit_id, checkin_date)
);
CREATE INDEX IF NOT EXISTS idx_habit_checkins_member ON habit_checkins(member_id, checkin_date);

CREATE TABLE IF NOT EXISTS budgets (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  monthly_limit REAL NOT NULL CHECK (monthly_limit > 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR','USD')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (member_id, category)
);

CREATE TABLE IF NOT EXISTS recurring_expenses (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  category TEXT NOT NULL,
  amount REAL NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL CHECK (currency IN ('INR','USD')),
  payment_method TEXT NOT NULL,
  description TEXT NOT NULL,
  frequency TEXT NOT NULL CHECK (frequency IN ('weekly','monthly','yearly')),
  next_date TEXT NOT NULL,
  end_date TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_run_date TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recurring_member ON recurring_expenses(member_id, is_active);

CREATE TABLE IF NOT EXISTS community_comments (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES community_events(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_community_comments_event ON community_comments(event_id, created_at);

CREATE TABLE IF NOT EXISTS community_likes (
  event_id TEXT NOT NULL REFERENCES community_events(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'like' CHECK (kind IN ('like','celebrate')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (event_id, member_id)
);
`);

// Additive migrations for existing databases. Existing users are approved by default.
function ensureColumn(table: string, column: string, definition: string): void {
  const columns = all<{ name: string }>(`PRAGMA table_info(${table})`);
  if (!columns.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumn('profiles', 'approval_status', "TEXT NOT NULL DEFAULT 'approved'");
ensureColumn('profiles', 'onboarding_completed', 'INTEGER NOT NULL DEFAULT 1');
ensureColumn('profiles', 'avatar_url', 'TEXT');
ensureColumn('profiles', 'cover_url', 'TEXT');
ensureColumn('profiles', 'social_links', 'TEXT');

// Extend task statuses with Review. SQLite cannot alter a CHECK constraint, so rebuild only when needed.
const taskTableSql = get<{ sql: string }>("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'tasks'")?.sql || '';
if (!taskTableSql.includes("'Review'")) {
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`CREATE TABLE tasks_new (
      id TEXT PRIMARY KEY,
      member_id TEXT NOT NULL REFERENCES profiles(id),
      project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      description TEXT,
      due_date TEXT,
      priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low','Medium','High','Urgent')),
      status TEXT NOT NULL DEFAULT 'To Do' CHECK (status IN ('To Do','In Progress','Review','Completed','Blocked','Cancelled')),
      estimated_minutes INTEGER NOT NULL DEFAULT 0,
      actual_minutes INTEGER NOT NULL DEFAULT 0,
      private_notes TEXT,
      proof_file TEXT,
      completed_at TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`);
    db.exec(`INSERT INTO tasks_new (id, member_id, project_id, title, description, due_date, priority, status, estimated_minutes, actual_minutes, private_notes, proof_file, completed_at, is_demo, created_at, updated_at)
      SELECT id, member_id, project_id, title, description, due_date, priority, status, estimated_minutes, actual_minutes, private_notes, proof_file, completed_at, is_demo, created_at, updated_at FROM tasks`);
    db.exec('DROP TABLE tasks');
    db.exec('ALTER TABLE tasks_new RENAME TO tasks');
    db.exec('CREATE INDEX IF NOT EXISTS idx_tasks_member ON tasks(member_id, status)');
    db.exec('COMMIT');
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw error;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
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

export function getSetting(key: string): string {
  const row = get<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', key);
  return row?.value ?? DEFAULT_SETTINGS[key] ?? '';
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
}

export function getSettings() {
  const rows = all<{ key: string; value: string }>('SELECT key, value FROM app_settings');
  const map: Record<string, string> = { ...DEFAULT_SETTINGS };
  for (const r of rows) map[r.key] = r.value;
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

// Small bootstrap log in development only.
if (!IS_PROD) {
  const count = get<{ c: number }>('SELECT COUNT(*) AS c FROM profiles')?.c ?? 0;
  if (count === 0) console.log('[db] Fresh database created at', DB_PATH);
}
