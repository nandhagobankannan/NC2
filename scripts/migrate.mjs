import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import pg from 'pg';

dotenv.config();

const { Pool } = pg;
const MIGRATIONS_DIR = path.resolve(process.cwd(), 'db', 'migrations');
const DATABASE_URL = String(process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL || '').trim();
const args = process.argv.slice(2);
const command = args[0] || 'up'; // 'up' | 'status' | 'baseline'

if (!DATABASE_URL) {
  console.error('Missing DATABASE_MIGRATION_URL or DATABASE_URL in .env');
  process.exit(1);
}

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' || process.env.DATABASE_SSL === 'require'
    ? { rejectUnauthorized: true }
    : false,
});

function sha256(content) {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

function loadMigrationFiles() {
  if (!fs.existsSync(MIGRATIONS_DIR)) {
    throw new Error(`Migrations directory not found: ${MIGRATIONS_DIR}`);
  }
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((filename) => {
      const fullPath = path.join(MIGRATIONS_DIR, filename);
      const sql = fs.readFileSync(fullPath, 'utf8');
      return { filename, sql, checksum: sha256(sql) };
    });
}

async function ensureLedger(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS public.schema_migrations (
      filename   text PRIMARY KEY,
      checksum   text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    );
  `);
}

async function run() {
  const client = await pool.connect();
  try {
    await ensureLedger(client);
    const files = loadMigrationFiles();
    const { rows } = await client.query(
      'SELECT filename, checksum, applied_at FROM public.schema_migrations ORDER BY filename'
    );
    const applied = new Map(rows.map((r) => [r.filename, r]));

    if (command === 'status') {
      if (files.length === 0) {
        console.log('No migration files found in db/migrations/.');
        return;
      }
      for (const f of files) {
        const row = applied.get(f.filename);
        if (!row) {
          console.log(`[PENDING]  ${f.filename}`);
        } else if (row.checksum !== f.checksum) {
          console.log(
            `[MODIFIED] ${f.filename} (applied ${row.applied_at.toISOString()} — checksum mismatch!)`
          );
        } else {
          console.log(`[APPLIED]  ${f.filename} (${row.applied_at.toISOString()})`);
        }
      }
      return;
    }

    if (command === 'baseline') {
      const target = args[1];
      for (const f of files) {
        if (target && f.filename !== target) continue;
        if (applied.has(f.filename)) {
          console.log(`[SKIP]     ${f.filename} (already recorded)`);
          continue;
        }
        await client.query(
          'INSERT INTO public.schema_migrations (filename, checksum) VALUES ($1, $2)',
          [f.filename, f.checksum]
        );
        console.log(`[BASELINED] ${f.filename}`);
      }
      return;
    }

    if (command !== 'up') {
      throw new Error(`Unknown command "${command}". Use: up | status | baseline [filename]`);
    }

    let count = 0;
    for (const f of files) {
      const existing = applied.get(f.filename);
      if (existing) {
        if (existing.checksum !== f.checksum) {
          throw new Error(
            `Checksum mismatch on already-applied migration "${f.filename}". Never edit applied migrations — add a new migration file instead.`
          );
        }
        continue;
      }

      console.log(`Applying ${f.filename}...`);
      await client.query('BEGIN');
      try {
        await client.query(f.sql);
        await client.query(
          'INSERT INTO public.schema_migrations (filename, checksum) VALUES ($1, $2)',
          [f.filename, f.checksum]
        );
        await client.query('COMMIT');
        console.log(`[OK] ${f.filename}`);
        count += 1;
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Failed on ${f.filename}: ${err.message}`);
      }
    }

    console.log(count === 0 ? 'Database is already up to date.' : `Applied ${count} migration(s).`);
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch((err) => {
  console.error('[db:migrate]', err.message || err);
  process.exit(1);
});
