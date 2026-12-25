import type { Pool } from 'pg';
import { getPgConnectionHint, getPgPool } from './pgPool.ts';

export interface PgErrorShape {
  code?: string;
  message: string;
  details?: string;
  hint?: string;
}

export interface PgQueryResult<T = Record<string, unknown>> {
  data: T | null;
  error: PgErrorShape | null;
  count: number | null;
}

const ALLOWED_TABLES = new Set<string>([
  'categories',
  'gst_categories',
  'products',
  'product_images',
  'orders',
  'notices',
  'couriers',
  'store_settings',
  'admin_users',
  'staff_users',
  'customer_users',
  'customer_sessions',
  'admin_notifications',
  'admin_push_subscriptions',
  'customer_notifications',
  'customer_push_subscriptions',
  'shipment_tracking',
  'product_reviews',
  'invoice_archives',
  'manual_gst_invoices',
  'schema_migrations',
]);

/**
 * Columns whose PostgreSQL type is `jsonb` and whose value may be a JS array.
 * node-postgres encodes bare JS arrays as Postgres array literals (`{a,b}`),
 * which fails for jsonb columns — always pass JSON.stringify(val) for these.
 */
const JSONB_COLUMNS_BY_TABLE: Record<string, ReadonlySet<string>> = {
  products: new Set(['sizes', 'size_stock', 'size_prices', 'images', 'color_variants']),
  orders: new Set(['items', 'dispatch_details', 'refund_details', 'gst_breakdown', 'credit_note_breakdown', 'activity_log']),
  store_settings: new Set(['delivery_state_prices', 'social_links', 'youtube_shorts', 'home_banners', 'staff_permissions']),
  customer_users: new Set(['saved_addresses', 'bag_items']),
  shipment_tracking: new Set(['timeline']),
};

const SAFE_IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

function assertSafeIdent(ident: string, kind: string): string {
  const clean = String(ident || '').trim();
  if (!SAFE_IDENT_RE.test(clean)) {
    throw new Error(`Invalid SQL ${kind}: "${clean}"`);
  }
  return `"${clean}"`;
}

function assertAllowedTable(table: string): string {
  const clean = String(table || '').trim();
  if (!ALLOWED_TABLES.has(clean)) {
    throw new Error(`Table "${clean}" is not in the allowed PostgreSQL schema list.`);
  }
  return `"public"."${clean}"`;
}

function encodeColumnValue(table: string, col: string, value: unknown): unknown {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const jsonbSet = JSONB_COLUMNS_BY_TABLE[table];
  if (jsonbSet && jsonbSet.has(col)) {
    if (typeof value === 'string') {
      // Preserve already-serialized JSON strings, otherwise wrap safely
      try {
        JSON.parse(value);
        return value;
      } catch {
        return JSON.stringify(value);
      }
    }
    return JSON.stringify(value);
  }
  return value;
}

function normalizePgError(err: unknown): PgErrorShape {
  if (err && typeof err === 'object') {
    const rec = err as { code?: unknown; message?: unknown; detail?: unknown; hint?: unknown };
    return {
      code: typeof rec.code === 'string' ? rec.code : undefined,
      message: typeof rec.message === 'string' ? rec.message : 'PostgreSQL query failed',
      details: typeof rec.detail === 'string' ? rec.detail : undefined,
      hint: typeof rec.hint === 'string' ? rec.hint : undefined,
    };
  }
  return { message: err instanceof Error ? err.message : String(err || 'PostgreSQL query failed') };
}

function splitSelectColumns(colsRaw: string): string {
  const trimmed = String(colsRaw || '*').trim();
  if (!trimmed || trimmed === '*') return '*';
  const parts = trimmed
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return '*';
  return parts
    .map((part) => {
      if (part === '*') return '*';
      return assertSafeIdent(part, 'column');
    })
    .join(', ');
}

function unquotePostgrestToken(raw: string): string {
  const s = raw.trim();
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    return s.slice(1, -1).replace(/""/g, '"').replace(/\\"/g, '"');
  }
  return s;
}

function splitTopLevelCommas(expr: string): string[] {
  const out: string[] = [];
  let buf = '';
  let inQuotes = false;
  let parenDepth = 0;
  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i];
    if (ch === '"' && expr[i - 1] !== '\\') {
      inQuotes = !inQuotes;
      buf += ch;
      continue;
    }
    if (!inQuotes) {
      if (ch === '(') parenDepth += 1;
      else if (ch === ')' && parenDepth > 0) parenDepth -= 1;
      else if (ch === ',' && parenDepth === 0) {
        if (buf.trim()) out.push(buf.trim());
        buf = '';
        continue;
      }
    }
    buf += ch;
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

type WhereEntry = (params: unknown[]) => string;

function parseOrExpression(expr: string): WhereEntry {
  const branches = splitTopLevelCommas(expr);
  return (params: unknown[]) => {
    const clauses: string[] = [];
    for (const branch of branches) {
      const firstDot = branch.indexOf('.');
      if (firstDot <= 0) continue;
      const col = branch.slice(0, firstDot).trim();
      const rest = branch.slice(firstDot + 1);
      const secondDot = rest.indexOf('.');
      if (secondDot <= 0) continue;
      const op = rest.slice(0, secondDot).trim().toLowerCase();
      const rawVal = rest.slice(secondDot + 1);
      const ident = assertSafeIdent(col, 'column');

      if (op === 'eq') {
        const val = unquotePostgrestToken(rawVal);
        if (val === 'true') clauses.push(`${ident} = true`);
        else if (val === 'false') clauses.push(`${ident} = false`);
        else {
          params.push(val);
          clauses.push(`${ident} = $${params.length}`);
        }
      } else if (op === 'neq') {
        const val = unquotePostgrestToken(rawVal);
        params.push(val);
        clauses.push(`${ident} <> $${params.length}`);
      } else if (op === 'ilike') {
        const val = unquotePostgrestToken(rawVal).replace(/\*/g, '%');
        params.push(val);
        clauses.push(`${ident} ILIKE $${params.length}`);
      } else if (op === 'like') {
        const val = unquotePostgrestToken(rawVal).replace(/\*/g, '%');
        params.push(val);
        clauses.push(`${ident} LIKE $${params.length}`);
      } else if (op === 'is') {
        const v = rawVal.trim().toLowerCase();
        if (v === 'null') clauses.push(`${ident} IS NULL`);
        else if (v === 'not.null') clauses.push(`${ident} IS NOT NULL`);
        else if (v === 'true') clauses.push(`${ident} IS TRUE`);
        else if (v === 'false') clauses.push(`${ident} IS FALSE`);
      } else if (op === 'in') {
        const inner = rawVal.trim().replace(/^\(/, '').replace(/\)$/, '');
        const items = splitTopLevelCommas(inner).map(unquotePostgrestToken);
        if (items.length === 0) {
          clauses.push('FALSE');
        } else {
          params.push(items);
          clauses.push(`${ident} = ANY($${params.length}::text[])`);
        }
      }
    }
    if (clauses.length === 0) return 'TRUE';
    return `(${clauses.join(' OR ')})`;
  };
}

type OrderSpec = { col: string; ascending: boolean; nullsFirst?: boolean };
type Operation = 'select' | 'insert' | 'upsert' | 'update' | 'delete';

export class PgQueryBuilder<T = unknown> implements PromiseLike<PgQueryResult<T>> {
  private readonly tableName: string;
  private readonly poolGetter: () => Pool | null;
  private operation: Operation = 'select';
  private selectCols = '*';
  private countExact = false;
  private headOnly = false;
  private returningCols: string | null = null;
  private payload: Record<string, unknown> | Array<Record<string, unknown>> | null = null;
  private onConflictCols: string[] = [];
  private ignoreDuplicates = false;
  private readonly wheres: WhereEntry[] = [];
  private readonly orders: OrderSpec[] = [];
  private limitVal: number | null = null;
  private offsetVal: number | null = null;
  private expectMode: 'many' | 'single' | 'maybeSingle' = 'many';

  constructor(tableName: string, poolGetter: () => Pool | null) {
    this.tableName = tableName;
    this.poolGetter = poolGetter;
  }

  select(columns = '*', options?: { count?: 'exact'; head?: boolean }): this {
    if (this.operation === 'select') {
      this.selectCols = splitSelectColumns(columns);
    } else {
      this.returningCols = splitSelectColumns(columns);
    }
    if (options?.count === 'exact') this.countExact = true;
    if (options?.head) this.headOnly = true;
    return this;
  }

  insert(values: Record<string, any> | Array<Record<string, any>> | object | object[]): this {
    this.operation = 'insert';
    this.payload = values as Record<string, unknown> | Array<Record<string, unknown>>;
    return this;
  }

  upsert(
    values: Record<string, any> | Array<Record<string, any>> | object | object[],
    options?: { onConflict?: string; ignoreDuplicates?: boolean }
  ): this {
    this.operation = 'upsert';
    this.payload = values as Record<string, unknown> | Array<Record<string, unknown>>;
    if (options?.onConflict) {
      this.onConflictCols = options.onConflict
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
    this.ignoreDuplicates = Boolean(options?.ignoreDuplicates);
    return this;
  }

  update(values: Record<string, any> | object): this {
    this.operation = 'update';
    this.payload = values as Record<string, unknown>;
    return this;
  }

  delete(): this {
    this.operation = 'delete';
    return this;
  }

  eq(col: string, value: unknown): this {
    const ident = assertSafeIdent(col, 'column');
    this.wheres.push((params) => {
      if (value === null) return `${ident} IS NULL`;
      params.push(value);
      return `${ident} = $${params.length}`;
    });
    return this;
  }

  neq(col: string, value: unknown): this {
    const ident = assertSafeIdent(col, 'column');
    this.wheres.push((params) => {
      if (value === null) return `${ident} IS NOT NULL`;
      params.push(value);
      return `${ident} IS DISTINCT FROM $${params.length}`;
    });
    return this;
  }

  lte(col: string, value: unknown): this {
    const ident = assertSafeIdent(col, 'column');
    this.wheres.push((params) => {
      params.push(value);
      return `${ident} <= $${params.length}`;
    });
    return this;
  }

  lt(col: string, value: unknown): this {
    const ident = assertSafeIdent(col, 'column');
    this.wheres.push((params) => {
      params.push(value);
      return `${ident} < $${params.length}`;
    });
    return this;
  }

  gte(col: string, value: unknown): this {
    const ident = assertSafeIdent(col, 'column');
    this.wheres.push((params) => {
      params.push(value);
      return `${ident} >= $${params.length}`;
    });
    return this;
  }

  gt(col: string, value: unknown): this {
    const ident = assertSafeIdent(col, 'column');
    this.wheres.push((params) => {
      params.push(value);
      return `${ident} > $${params.length}`;
    });
    return this;
  }

  like(col: string, pattern: string): this {
    const ident = assertSafeIdent(col, 'column');
    this.wheres.push((params) => {
      params.push(String(pattern ?? ''));
      return `${ident} LIKE $${params.length}`;
    });
    return this;
  }

  ilike(col: string, pattern: string): this {
    const ident = assertSafeIdent(col, 'column');
    this.wheres.push((params) => {
      params.push(String(pattern ?? ''));
      return `${ident} ILIKE $${params.length}`;
    });
    return this;
  }

  in(col: string, values: unknown[]): this {
    const ident = assertSafeIdent(col, 'column');
    this.wheres.push((params) => {
      if (!Array.isArray(values) || values.length === 0) return 'FALSE';
      const placeholders = values.map((v) => {
        params.push(v);
        return `$${params.length}`;
      });
      return `${ident} IN (${placeholders.join(', ')})`;
    });
    return this;
  }

  match(obj: Record<string, unknown>): this {
    for (const [k, v] of Object.entries(obj || {})) {
      this.eq(k, v);
    }
    return this;
  }

  or(expr: string): this {
    if (String(expr || '').trim()) {
      this.wheres.push(parseOrExpression(expr));
    }
    return this;
  }

  order(col: string, options?: { ascending?: boolean; nullsFirst?: boolean }): this {
    assertSafeIdent(col, 'column');
    this.orders.push({
      col,
      ascending: options?.ascending !== false,
      nullsFirst: options?.nullsFirst,
    });
    return this;
  }

  limit(n: number): this {
    const parsed = Math.max(0, Math.floor(Number(n) || 0));
    this.limitVal = parsed;
    return this;
  }

  range(from: number, to: number): this {
    const start = Math.max(0, Math.floor(Number(from) || 0));
    const end = Math.max(start, Math.floor(Number(to) || start));
    this.offsetVal = start;
    this.limitVal = end - start + 1;
    return this;
  }

  single(): PgQueryBuilder<Record<string, any>> {
    this.expectMode = 'single';
    return this as unknown as PgQueryBuilder<Record<string, any>>;
  }

  maybeSingle(): PgQueryBuilder<Record<string, any>> {
    this.expectMode = 'maybeSingle';
    return this as unknown as PgQueryBuilder<Record<string, any>>;
  }

  private buildWhere(params: unknown[]): string {
    if (this.wheres.length === 0) return '';
    return ` WHERE ${this.wheres.map((fn) => fn(params)).join(' AND ')}`;
  }

  private buildOrderBy(): string {
    if (this.orders.length === 0) return '';
    const parts = this.orders.map((o) => {
      const ident = assertSafeIdent(o.col, 'column');
      const dir = o.ascending ? 'ASC' : 'DESC';
      const nulls =
        o.nullsFirst === true ? ' NULLS FIRST' : o.nullsFirst === false ? ' NULLS LAST' : '';
      return `${ident} ${dir}${nulls}`;
    });
    return ` ORDER BY ${parts.join(', ')}`;
  }

  private buildPagination(): string {
    const parts: string[] = [];
    if (this.limitVal !== null) parts.push(` LIMIT ${this.limitVal}`);
    if (this.offsetVal !== null) parts.push(` OFFSET ${this.offsetVal}`);
    return parts.join('');
  }

  async execute(): Promise<PgQueryResult<T>> {
    const pool = this.poolGetter();
    if (!pool) {
      return {
        data: null,
        error: { code: '57P03', message: getPgConnectionHint() },
        count: null,
      };
    }

    try {
      const qualifiedTable = assertAllowedTable(this.tableName);

      if (this.operation === 'select') {
        let totalCount: number | null = null;
        if (this.countExact || this.headOnly) {
          const countParams: unknown[] = [];
          const countWhere = this.buildWhere(countParams);
          const countRes = await pool.query(
            `SELECT COUNT(*)::int AS total FROM ${qualifiedTable}${countWhere}`,
            countParams
          );
          totalCount = Number((countRes.rows[0] as { total?: number } | undefined)?.total ?? 0);
          if (this.headOnly) {
            return { data: null, error: null, count: totalCount };
          }
        }

        const params: unknown[] = [];
        const sql =
          `SELECT ${this.selectCols} FROM ${qualifiedTable}` +
          this.buildWhere(params) +
          this.buildOrderBy() +
          this.buildPagination();
        const res = await pool.query(sql, params);
        return this.finalizeRows(res.rows as Array<Record<string, unknown>>, totalCount);
      }

      if (this.operation === 'insert' || this.operation === 'upsert') {
        const rows = Array.isArray(this.payload) ? this.payload : this.payload ? [this.payload] : [];
        if (rows.length === 0) {
          return { data: ([] as unknown) as T, error: null, count: 0 };
        }
        const colSet = new Set<string>();
        for (const row of rows) {
          for (const [k, v] of Object.entries(row)) {
            if (v !== undefined) colSet.add(k);
          }
        }
        const cols = Array.from(colSet);
        if (cols.length === 0) {
          return { data: null, error: { code: '22023', message: 'Cannot insert empty object' }, count: null };
        }
        const quotedCols = cols.map((c) => assertSafeIdent(c, 'column'));
        const params: unknown[] = [];
        const valueTuples = rows.map((row) => {
          const placeholders = cols.map((c) => {
            if (row[c] === undefined) return 'DEFAULT';
            params.push(encodeColumnValue(this.tableName, c, row[c]));
            return `$${params.length}`;
          });
          return `(${placeholders.join(', ')})`;
        });

        let sql = `INSERT INTO ${qualifiedTable} (${quotedCols.join(', ')}) VALUES ${valueTuples.join(', ')}`;
        if (this.operation === 'upsert') {
          const conflictCols =
            this.onConflictCols.length > 0 ? this.onConflictCols : ['id'];
          const quotedConflict = conflictCols.map((c) => assertSafeIdent(c, 'column')).join(', ');
          if (this.ignoreDuplicates) {
            sql += ` ON CONFLICT (${quotedConflict}) DO NOTHING`;
          } else {
            const updateCols = cols.filter((c) => !conflictCols.includes(c));
            if (updateCols.length > 0) {
              const sets = updateCols.map((c) => {
                const q = assertSafeIdent(c, 'column');
                return `${q} = EXCLUDED.${q}`;
              });
              sql += ` ON CONFLICT (${quotedConflict}) DO UPDATE SET ${sets.join(', ')}`;
            } else {
              sql += ` ON CONFLICT (${quotedConflict}) DO NOTHING`;
            }
          }
        }
        if (this.returningCols) {
          sql += ` RETURNING ${this.returningCols}`;
        }
        const res = await pool.query(sql, params);
        if (!this.returningCols) {
          return { data: null, error: null, count: res.rowCount ?? 0 };
        }
        return this.finalizeRows(res.rows as Array<Record<string, unknown>>, res.rowCount ?? 0);
      }

      if (this.operation === 'update') {
        const record = (this.payload && !Array.isArray(this.payload) ? this.payload : {}) as Record<string, unknown>;
        const entries = Object.entries(record).filter(([, v]) => v !== undefined);
        if (entries.length === 0) {
          return { data: null, error: null, count: 0 };
        }
        const params: unknown[] = [];
        const sets = entries.map(([col, val]) => {
          const ident = assertSafeIdent(col, 'column');
          params.push(encodeColumnValue(this.tableName, col, val));
          return `${ident} = $${params.length}`;
        });
        let sql = `UPDATE ${qualifiedTable} SET ${sets.join(', ')}${this.buildWhere(params)}`;
        if (this.returningCols) {
          sql += ` RETURNING ${this.returningCols}`;
        }
        const res = await pool.query(sql, params);
        if (!this.returningCols) {
          return { data: null, error: null, count: res.rowCount ?? 0 };
        }
        return this.finalizeRows(res.rows as Array<Record<string, unknown>>, res.rowCount ?? 0);
      }

      if (this.operation === 'delete') {
        const params: unknown[] = [];
        let sql = `DELETE FROM ${qualifiedTable}${this.buildWhere(params)}`;
        if (this.returningCols) {
          sql += ` RETURNING ${this.returningCols}`;
        }
        const res = await pool.query(sql, params);
        if (!this.returningCols) {
          return { data: null, error: null, count: res.rowCount ?? 0 };
        }
        return this.finalizeRows(res.rows as Array<Record<string, unknown>>, res.rowCount ?? 0);
      }

      return { data: null, error: { message: 'Unsupported query operation' }, count: null };
    } catch (err) {
      return { data: null, error: normalizePgError(err), count: null };
    }
  }

  private finalizeRows(
    rows: Array<Record<string, unknown>>,
    count: number | null
  ): PgQueryResult<T> {
    if (this.expectMode === 'single') {
      if (rows.length !== 1) {
        return {
          data: null,
          error: {
            code: 'PGRST116',
            message:
              rows.length === 0
                ? 'JSON object requested, multiple (or no) rows returned (0 rows)'
                : `Expected a single row, got ${rows.length} rows`,
          },
          count,
        };
      }
      return { data: rows[0] as T, error: null, count };
    }
    if (this.expectMode === 'maybeSingle') {
      return { data: (rows[0] ?? null) as T, error: null, count };
    }
    return { data: rows as T, error: null, count };
  }

  then<TResult1 = PgQueryResult<T>, TResult2 = never>(
    onfulfilled?: ((value: PgQueryResult<T>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }
}

export interface PgDbClient {
  from(table: string): PgQueryBuilder<Array<Record<string, any>>>;
  rpc(fnName: string, args?: Record<string, unknown>): Promise<PgQueryResult<any>>;
}

export function createPgDbClient(poolGetter: () => Pool | null = getPgPool): PgDbClient {
  return {
    from(table: string) {
      return new PgQueryBuilder<Array<Record<string, any>>>(table, poolGetter);
    },
    async rpc(fnName: string, args: Record<string, unknown> = {}) {
      const pool = poolGetter();
      if (!pool) {
        return {
          data: null,
          error: { code: '57P03', message: getPgConnectionHint() },
          count: null,
        };
      }

      if (fnName !== 'rebind_customer_account') {
        return {
          data: null,
          error: { code: '42883', message: `Unsupported database function: ${fnName}` },
          count: null,
        };
      }

      try {
        const hasPinParams =
          Object.prototype.hasOwnProperty.call(args, 'p_recovery_pin_hash') ||
          Object.prototype.hasOwnProperty.call(args, 'p_recovery_pin_salt');
        if (hasPinParams) {
          const res = await pool.query(
            `SELECT * FROM public.rebind_customer_account($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [
              String(args.p_google_sub ?? ''),
              String(args.p_google_email ?? ''),
              String(args.p_avatar_url ?? ''),
              String(args.p_whatsapp_number ?? ''),
              String(args.p_full_name ?? ''),
              String(args.p_upi_number ?? ''),
              Boolean(args.p_use_both_for_checkout),
              String(args.p_preferred_anchor_id ?? ''),
              String(args.p_recovery_pin_hash ?? ''),
              String(args.p_recovery_pin_salt ?? ''),
            ]
          );
          return { data: res.rows, error: null, count: res.rowCount ?? 0 };
        }
        const res = await pool.query(
          `SELECT * FROM public.rebind_customer_account($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            String(args.p_google_sub ?? ''),
            String(args.p_google_email ?? ''),
            String(args.p_avatar_url ?? ''),
            String(args.p_whatsapp_number ?? ''),
            String(args.p_full_name ?? ''),
            String(args.p_upi_number ?? ''),
            Boolean(args.p_use_both_for_checkout),
            String(args.p_preferred_anchor_id ?? ''),
          ]
        );
        return { data: res.rows, error: null, count: res.rowCount ?? 0 };
      } catch (err) {
        return { data: null, error: normalizePgError(err), count: null };
      }
    },
  };
}

export const pgDb: PgDbClient = createPgDbClient(getPgPool);
