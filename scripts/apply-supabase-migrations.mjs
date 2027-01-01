#!/usr/bin/env node
/**
 * Apply the prepared THRIVE SQL migrations to the Supabase PostgreSQL database.
 *
 * Requires SUPABASE_DB_URL (server-side secret). Each migration runs in its own
 * transaction and is recorded in the existing migration ledger.
 *
 * Usage:
 *   node scripts/apply-supabase-migrations.mjs
 *   node scripts/apply-supabase-migrations.mjs --verify
 */
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { databaseOptions } from './supabase-db-tls.mjs';

const ROOT = process.cwd();
const MIGRATIONS_DIR = path.join(ROOT, 'supabase', 'migrations');
const DB_URL = process.env.SUPABASE_DB_URL || '';
const VERIFY_ONLY = process.argv.includes('--verify');

if (!DB_URL) {
  console.error('Missing SUPABASE_DB_URL. Save it in Freebuff project secrets and retry.');
  process.exit(1);
}


const client = new pg.Client(databaseOptions(DB_URL));

const EXPECTED_TABLES = [
  'profiles', 'sessions', 'password_resets', 'invitations', 'projects', 'project_members',
  'transactions', 'transaction_proofs', 'verification_reviews', 'verification_flags',
  'disputes', 'correction_requests', 'activities', 'tasks', 'goals', 'habits', 'habit_checkins',
  'budgets', 'recurring_expenses', 'achievements', 'member_achievements', 'leaderboard_periods',
  'leaderboard_snapshots', 'exchange_rates', 'notifications', 'notification_preferences',
  'audit_logs', 'community_events', 'community_comments', 'community_likes', 'app_settings',
  'security_events',
];

async function verify() {
  const tables = await client.query(
    `select tablename, rowsecurity from pg_tables where schemaname = 'public' order by tablename`
  );
  const present = new Map(tables.rows.map((r) => [r.tablename, r.rowsecurity]));
  const missing = EXPECTED_TABLES.filter((t) => !present.has(t));
  const rlsOff = EXPECTED_TABLES.filter((t) => present.get(t) === false);
  const policies = await client.query(
    `select tablename, count(*)::int as policies from pg_policies where schemaname = 'public' group by tablename`
  );
  const buckets = await client.query(`select id, public, file_size_limit from storage.buckets where id in ('proofs','avatars') order by id`);
  const views = await client.query(
    `select table_name from information_schema.views where table_schema = 'public' and table_name in ('public_profiles','public_leaderboard','public_community_feed') order by table_name`
  );
  const anonPrivs = await client.query(
    `select count(*)::int as c from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public' and table_name in (select tablename from pg_tables where schemaname = 'public')`
  );
  const report = {
    tables: EXPECTED_TABLES.length - missing.length,
    missingTables: missing,
    rlsEnabled: EXPECTED_TABLES.length - rlsOff.length,
    rlsDisabled: rlsOff,
    policyCount: policies.rows.reduce((sum, r) => sum + r.policies, 0),
    buckets: buckets.rows.map((b) => ({ id: b.id, public: b.public, maxBytes: Number(b.file_size_limit) })),
    publicViews: views.rows.map((v) => v.table_name),
    anonTableGrants: anonPrivs.rows[0].c,
  };
  console.log(JSON.stringify(report, null, 2));
  if (missing.length || rlsOff.length || buckets.rows.length !== 2 || views.rows.length !== 3 || anonPrivs.rows[0].c !== 0) {
    throw new Error('Supabase schema verification failed.');
  }
}

async function main() {
  await client.connect();
  if (!VERIFY_ONLY) {
    const ledger = await client.query("select to_regclass('supabase_migrations.schema_migrations') is not null as present, to_regclass('public.profiles') is not null as existing");
    if (!ledger.rows[0].present || !ledger.rows[0].existing) {
      throw new Error('An existing THRIVE schema and migration ledger are required. Review the baseline manually.');
    }
    const applied = new Set((await client.query('select version from supabase_migrations.schema_migrations')).rows.map(r => r.version));
    if (!applied.size) throw new Error('The migration ledger is empty. Review the baseline before applying changes.');
    const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      const version = file.split('_')[0].split('.')[0];
      // These baseline files predate this project's migration ledger.
      if (applied.has(version) || ['202612300001','202612300002'].includes(version)) continue;
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
      console.log(`Applying ${file} ...`);
      await client.query('begin');
      try {
        await client.query(sql);
        await client.query('insert into supabase_migrations.schema_migrations(version,name,statements) values ($1,$2,$3)',
          [version, file.slice(version.length + 1, -4), [sql]]);
        await client.query('commit');
        console.log(`  applied ${file}`);
      } catch (error) {
        await client.query('rollback').catch(() => {});
        throw new Error(`${file} failed: ${error.message}`);
      }
    }
    // Ask PostgREST to pick up the new tables, views and grants immediately.
    await client.query(`notify pgrst, 'reload schema'`);
    await client.query(`notify pgrst, 'reload config'`);
  }
  console.log('Verifying schema and security settings ...');
  await verify();
}

main()
  .catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await client.end().catch(() => {});
  });
