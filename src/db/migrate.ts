/**
 * Tiny migration runner. Applies migrations/*.sql in filename order, each in
 * its own transaction, and records them in `_migrations`.
 *
 *   up        apply any migrations that have not been applied yet
 *   reset     drop everything, then `up`                      (empty database)
 *   prod-sim  drop everything, apply only what production has today, load the
 *             production snapshot, then apply the remaining migrations — i.e.
 *             exactly what will happen when your branch is deployed.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sqlClient } from './client';

// The last migration that is live in production right now.
const PRODUCTION_HEAD = '0001_init.sql';

const MIGRATIONS_DIR = join(import.meta.dir, '../../migrations');
const SNAPSHOT_FILE = join(import.meta.dir, '../../data/production-snapshot.sql');

function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
}

async function dropEverything() {
  await sqlClient.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
}

async function up(only?: (file: string) => boolean) {
  await sqlClient.unsafe(
    'CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMP NOT NULL DEFAULT NOW())',
  );
  const applied = new Set(
    (await sqlClient<{ name: string }[]>`SELECT name FROM _migrations`).map((r) => r.name),
  );
  for (const file of migrationFiles()) {
    if (applied.has(file) || (only && !only(file))) continue;
    const body = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
    await sqlClient.begin(async (tx) => {
      await tx.unsafe(body);
      await tx`INSERT INTO _migrations (name) VALUES (${file})`;
    });
    console.log(`[migrate] applied ${file}`);
  }
}

export async function loadSnapshot() {
  await sqlClient.unsafe(readFileSync(SNAPSHOT_FILE, 'utf8'));
  console.log('[seed] production snapshot loaded');
}

// Two instances starting together must not migrate at the same time. A session
// lock on one reserved connection serialises every command. Postgres drops it
// if the process dies, so it cannot be left behind.
const MIGRATION_LOCK = 'aerocity:migrations';

async function withMigrationLock(fn: () => Promise<void>) {
  const conn = await sqlClient.reserve();
  try {
    await conn`SELECT pg_advisory_lock(hashtext(${MIGRATION_LOCK}))`;
    await fn();
  } finally {
    await conn`SELECT pg_advisory_unlock(hashtext(${MIGRATION_LOCK}))`;
    conn.release();
  }
}

async function main() {
  const command = process.argv[2] ?? 'up';
  if (command === 'up') {
    await withMigrationLock(() => up());
  } else if (command === 'reset') {
    await withMigrationLock(async () => {
      await dropEverything();
      await up();
    });
  } else if (command === 'prod-sim') {
    await withMigrationLock(async () => {
      await dropEverything();
      await up((file) => file <= PRODUCTION_HEAD);
      await loadSnapshot();
      await up();
    });
  } else {
    throw new Error(`unknown command: ${command}`);
  }
}

if (import.meta.main) {
  main()
    .then(() => sqlClient.end())
    .catch(async (e) => {
      console.error(e);
      await sqlClient.end();
      process.exit(1);
    });
}
