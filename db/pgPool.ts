import { Pool, types, type PoolConfig } from 'pg';

/**
 * Type parsers aligned with PostgREST JSON semantics:
 * - NUMERIC (OID 1700) defaults to string in node-postgres ("1250.50"), which breaks
 *   JS arithmetic; parse to finite number when non-null.
 * - DATE (OID 1082) defaults to a local-midnight JS Date object in node-postgres,
 *   which shifts dates by timezone; preserve exact 'YYYY-MM-DD' string.
 */
types.setTypeParser(1700, (val: string | null) => {
  if (val === null) return null;
  const num = parseFloat(val);
  return Number.isFinite(num) ? num : val;
});

types.setTypeParser(1082, (val: string | null) => val);

function stripWrappingQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

const rawDatabaseUrl = stripWrappingQuotes(process.env.DATABASE_URL || '');
const rawSsl = stripWrappingQuotes(process.env.DATABASE_SSL || '').toLowerCase();
const rawPoolMax = Number(stripWrappingQuotes(process.env.PG_POOL_MAX || ''));

let poolInstance: Pool | null = null;
let initIssue = '';

if (rawDatabaseUrl) {
  try {
    const parsed = new URL(rawDatabaseUrl);
    if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
      initIssue = 'DATABASE_URL must start with postgresql:// or postgres://';
    } else {
      const config: PoolConfig = {
        connectionString: rawDatabaseUrl,
        max: Number.isInteger(rawPoolMax) && rawPoolMax > 0 && rawPoolMax <= 100 ? rawPoolMax : 15,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 10_000,
        ssl: rawSsl === 'true' || rawSsl === 'require' ? { rejectUnauthorized: true } : false,
      };
      poolInstance = new Pool(config);
      poolInstance.on('error', (err) => {
        console.error('[PostgreSQL pool] Unexpected idle client error:', err.message);
      });
    }
  } catch {
    initIssue = 'DATABASE_URL is not a valid PostgreSQL connection URI.';
  }
}

export function getPgPool(): Pool | null {
  return poolInstance;
}

export function getPgInitIssue(): string {
  return initIssue;
}

export function isPgConfigured(): boolean {
  return Boolean(poolInstance);
}

export function getPgConnectionHint(): string {
  if (initIssue) return initIssue;
  if (!rawDatabaseUrl) {
    return 'DATABASE_URL is not set. Configure PostgreSQL 18 connection string in .env (e.g. postgresql://neydhal_app:<password>@127.0.0.1:5432/neydhal).';
  }
  return '';
}

export async function pingPg(): Promise<{ ok: boolean; error?: string; version?: string }> {
  if (!poolInstance) {
    return { ok: false, error: getPgConnectionHint() };
  }
  try {
    const res = await poolInstance.query('SELECT version() AS version, current_database() AS db');
    const row = res.rows[0] as { version?: string; db?: string } | undefined;
    return { ok: true, version: row?.version || 'PostgreSQL' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: msg };
  }
}

export async function closePgPool(): Promise<void> {
  if (poolInstance) {
    const target = poolInstance;
    poolInstance = null;
    await target.end().catch(() => {});
  }
}
