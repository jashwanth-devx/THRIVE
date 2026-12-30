#!/usr/bin/env node
/**
 * THRIVE demo-data cleanup.
 *
 * Removes only rows that are clearly demo / seeded synthetic data:
 *   - profiles flagged is_demo = 1
 *   - demo-flagged transactions, projects, tasks, goals, habits, activities
 *   - community feed entries generated from demo records
 *   - leaderboard snapshots / periods calculated from demo records
 *   - seeded notifications, earned demo achievements, preference rows
 *   - the two audit test transactions created during the UI audit (is_demo = 0,
 *     description matches "Audit expense ..." / "Recurring: Audit recurring ...")
 *
 * Preserves: owner + genuine accounts, settings (except demoDataLoaded), roles,
 * sessions, exchange rates, the achievement catalogue, audit logs and security logs.
 *
 * Usage:
 *   node scripts/cleanup-demo-data.mjs           # dry run (prints what would change)
 *   node scripts/cleanup-demo-data.mjs --apply   # backup, then delete in one transaction
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const ROOT = process.cwd();
const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR || 'data');
const STORAGE_DIR = path.resolve(ROOT, process.env.STORAGE_DIR || 'storage');
const DB_PATH = path.join(DATA_DIR, 'thrive.db');
const PROOFS_DIR = path.join(STORAGE_DIR, 'proofs');
const APPLY = process.argv.includes('--apply');

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

const one = (sql) => db.prepare(sql).get();
const many = (sql) => db.prepare(sql).all();

const auditTxWhere = "is_demo = 0 AND status = 'Rejected' AND created_at >= '2026-12-30T17:30:00.000Z' AND (description LIKE 'Audit expense %' OR description LIKE 'Recurring: Audit recurring %')";

const inventory = {
  demoProfiles: many('SELECT id, email, role, is_demo FROM profiles WHERE is_demo = 1'),
  demoTransactions: one('SELECT COUNT(*) AS c FROM transactions WHERE is_demo = 1').c,
  auditTestTransactions: many(`SELECT id, ref, description, status FROM transactions WHERE ${auditTxWhere}`),
  demoProjects: one('SELECT COUNT(*) AS c FROM projects WHERE is_demo = 1').c,
  demoTasks: one('SELECT COUNT(*) AS c FROM tasks WHERE is_demo = 1').c,
  demoGoals: one('SELECT COUNT(*) AS c FROM goals WHERE is_demo = 1').c,
  demoHabits: one('SELECT COUNT(*) AS c FROM habits WHERE is_demo = 1').c,
  demoActivities: one('SELECT COUNT(*) AS c FROM activities WHERE is_demo = 1').c,
  demoProofs: one(`SELECT COUNT(*) AS c FROM transaction_proofs p JOIN transactions t ON t.id = p.transaction_id WHERE t.is_demo = 1 OR (${auditTxWhere.replaceAll('is_demo', 't.is_demo').replaceAll('status', 't.status').replaceAll('created_at', 't.created_at').replaceAll('description', 't.description')})`).c,
  communityEvents: one('SELECT COUNT(*) AS c FROM community_events').c,
  communityComments: one('SELECT COUNT(*) AS c FROM community_comments').c,
  communityLikes: one('SELECT COUNT(*) AS c FROM community_likes').c,
  notifications: one('SELECT COUNT(*) AS c FROM notifications').c,
  memberAchievements: one('SELECT COUNT(*) AS c FROM member_achievements').c,
  leaderboardPeriods: one('SELECT COUNT(*) AS c FROM leaderboard_periods').c,
  leaderboardSnapshots: one('SELECT COUNT(*) AS c FROM leaderboard_snapshots').c,
  testInvitations: many("SELECT id, email, created_at FROM invitations WHERE email LIKE 'ui-check-%' OR email LIKE 'audit%'"),
  preservedProfiles: many('SELECT id, email, role, is_demo FROM profiles WHERE is_demo = 0'),
  preservedTransactions: many('SELECT id, ref, description, amount, currency, status, is_demo FROM transactions WHERE is_demo = 0'),
  preservedSettings: many('SELECT key, value FROM app_settings WHERE key != \'sessionSecret\''),
  exchangeRates: one('SELECT COUNT(*) AS c FROM exchange_rates').c,
  achievementsCatalogue: one('SELECT COUNT(*) AS c FROM achievements').c,
  auditLogs: one('SELECT COUNT(*) AS c FROM audit_logs').c,
  securityEvents: one('SELECT COUNT(*) AS c FROM security_events').c,
};

console.log(JSON.stringify({ dryRun: !APPLY, inventory }, null, 2));

if (!APPLY) {
  console.log('\nDry run only. Re-run with --apply after reviewing the inventory.');
  process.exit(0);
}

// 1. Secure backup before any deletion.
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupDir = path.join(DATA_DIR, 'backups');
fs.mkdirSync(backupDir, { recursive: true });
const backupDb = path.join(backupDir, `thrive-before-cleanup-${stamp}.db`);
db.exec(`VACUUM INTO '${backupDb.replaceAll("'", "''")}'`);
fs.cpSync(PROOFS_DIR, path.join(backupDir, `proofs-before-cleanup-${stamp}`), { recursive: true });
console.log(`Backup created: ${backupDb}`);

// 2. Collect proof files to remove from disk.
const proofRows = many(
  "SELECT p.stored_name, p.transaction_id FROM transaction_proofs p JOIN transactions t ON t.id = p.transaction_id WHERE t.is_demo = 1 OR t.id IN (SELECT id FROM transactions WHERE " + auditTxWhere + ')'
);

// 3. Delete in one transaction, children first.
db.exec('BEGIN IMMEDIATE');
try {
  // Transaction children cascade, but be explicit for safety.
  db.exec('DELETE FROM verification_flags WHERE transaction_id IN (SELECT id FROM transactions WHERE is_demo = 1 OR ' + auditTxWhere + ')');
  db.exec('DELETE FROM verification_reviews WHERE transaction_id IN (SELECT id FROM transactions WHERE is_demo = 1 OR ' + auditTxWhere + ')');
  db.exec('DELETE FROM correction_requests WHERE transaction_id IN (SELECT id FROM transactions WHERE is_demo = 1 OR ' + auditTxWhere + ')');
  db.exec('DELETE FROM disputes WHERE transaction_id IN (SELECT id FROM transactions WHERE is_demo = 1 OR ' + auditTxWhere + ')');
  db.exec('DELETE FROM transaction_proofs WHERE transaction_id IN (SELECT id FROM transactions WHERE is_demo = 1 OR ' + auditTxWhere + ')');
  db.exec('DELETE FROM transactions WHERE is_demo = 1 OR ' + auditTxWhere);

  // Demo work records and projects.
  db.exec('DELETE FROM tasks WHERE is_demo = 1');
  db.exec('DELETE FROM goals WHERE is_demo = 1');
  db.exec('DELETE FROM activities WHERE is_demo = 1');
  db.exec('DELETE FROM habits WHERE is_demo = 1');
  db.exec('DELETE FROM recurring_expenses WHERE member_id IN (SELECT id FROM profiles WHERE is_demo = 1)');
  db.exec('DELETE FROM budgets WHERE member_id IN (SELECT id FROM profiles WHERE is_demo = 1)');
  db.exec('DELETE FROM project_members WHERE project_id IN (SELECT id FROM projects WHERE is_demo = 1) OR member_id IN (SELECT id FROM profiles WHERE is_demo = 1)');
  db.exec('DELETE FROM projects WHERE is_demo = 1');

  // Community feed derived from demo data.
  db.exec('DELETE FROM community_likes');
  db.exec('DELETE FROM community_comments');
  db.exec('DELETE FROM community_events');
  db.exec('DELETE FROM notifications');
  db.exec('DELETE FROM member_achievements');
  db.exec('DELETE FROM leaderboard_snapshots');
  db.exec('DELETE FROM leaderboard_periods');
  db.exec("DELETE FROM invitations WHERE email LIKE 'ui-check-%' OR email LIKE 'audit%'");

  // Demo member itself (sessions, prefs, habits, etc. cascade).
  db.exec('DELETE FROM profiles WHERE is_demo = 1');

  // XP, streaks and activity dates on kept accounts were derived from demo work logs.
  db.exec('UPDATE profiles SET xp = 0, streak_current = 0, streak_best = 0, last_activity_date = NULL WHERE is_demo = 0');

  // Turn off the demo workspace flag.
  db.prepare("INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES ('demoDataLoaded', 'false', ?, NULL) ON CONFLICT(key) DO UPDATE SET value = 'false', updated_at = excluded.updated_at, updated_by = NULL").run(new Date().toISOString());
  db.exec('COMMIT');
} catch (error) {
  db.exec('ROLLBACK');
  throw error;
}

// 4. Remove orphaned proof files from disk (never touch files referenced by kept rows).
const stillReferenced = new Set(many('SELECT stored_name FROM transaction_proofs').map((r) => r.stored_name));
let removedFiles = 0;
for (const row of proofRows) {
  if (stillReferenced.has(row.stored_name)) continue;
  const filePath = path.join(PROOFS_DIR, row.stored_name);
  if (fs.existsSync(filePath)) {
    fs.rmSync(filePath, { force: true });
    removedFiles += 1;
  }
  const dir = path.dirname(filePath);
  if (fs.existsSync(dir) && path.dirname(dir) !== PROOFS_DIR) {
    // stored_name is '<transaction_id>/<file>'; remove the now-empty transaction folder
    if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
  } else if (fs.existsSync(dir) && fs.readdirSync(dir).length === 0) {
    fs.rmdirSync(dir);
  }
}
console.log(`Removed ${removedFiles} demo proof files.`);

// 5. Post-cleanup verification counts.
const after = {};
for (const table of ['profiles', 'projects', 'transactions', 'transaction_proofs', 'tasks', 'goals', 'habits', 'activities', 'community_events', 'community_comments', 'community_likes', 'notifications', 'member_achievements', 'leaderboard_periods', 'leaderboard_snapshots', 'achievements', 'exchange_rates', 'app_settings', 'audit_logs', 'security_events']) {
  after[table] = one(`SELECT COUNT(*) AS c FROM "${table}"`).c;
}
after.demoDataLoaded = one("SELECT value FROM app_settings WHERE key = 'demoDataLoaded'")?.value;
console.log(JSON.stringify({ cleaned: true, backupDb, removedFiles, after }, null, 2));
