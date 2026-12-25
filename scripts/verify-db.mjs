import crypto from 'crypto';
import dotenv from 'dotenv';
import pg from 'pg';

dotenv.config();

const { Pool, types } = pg;

types.setTypeParser(1700, (val) => (val === null ? null : parseFloat(val)));
types.setTypeParser(1082, (val) => val);

const DATABASE_URL = String(process.env.DATABASE_URL || '').trim();
if (!DATABASE_URL) {
  console.error('Missing DATABASE_URL in .env');
  process.exit(1);
}

const EXPECTED_TABLES = [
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
];

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' || process.env.DATABASE_SSL === 'require'
    ? { rejectUnauthorized: true }
    : false,
});

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function run() {
  const client = await pool.connect();
  const suffix = crypto.randomBytes(4).toString('hex');
  const testProdId = `__verify_prod_${suffix}`;
  const testSku = `VERIFY-${suffix.toUpperCase()}`;
  const testCustId = `__verify_cust_${suffix}`;
  const testPhone = `999${Math.floor(1000000 + Math.random() * 8999999)}`.slice(0, 10);

  try {
    // 1. Check PostgreSQL version & connection
    const meta = await client.query('SELECT version() AS ver, current_database() AS db, current_user AS usr');
    console.log(`[OK] Connected to ${meta.rows[0].db} as ${meta.rows[0].usr}`);
    console.log(`     ${meta.rows[0].ver}`);

    // 2. Verify all 20 required tables exist
    const tblRes = await client.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
    );
    const present = new Set(tblRes.rows.map((r) => r.table_name));
    const missing = EXPECTED_TABLES.filter((t) => !present.has(t));
    assert(missing.length === 0, `Missing required tables: ${missing.join(', ')}. Run: npm run db:migrate`);
    console.log(`[OK] All ${EXPECTED_TABLES.length} application tables exist.`);

    // 3. Check migration ledger
    if (present.has('schema_migrations')) {
      const migRes = await client.query('SELECT count(*)::int AS cnt FROM public.schema_migrations');
      console.log(`[OK] schema_migrations ledger present (${migRes.rows[0].cnt} recorded migration(s)).`);
    } else {
      console.log('[WARN] schema_migrations table not found yet. Run: npm run db:status');
    }

    // 4. Verify canonical rebind_customer_account function exists
    const fnRes = await client.query(
      `SELECT pg_get_function_identity_arguments(p.oid) AS args
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname = 'rebind_customer_account'`
    );
    assert(fnRes.rows.length > 0, 'Missing public.rebind_customer_account function.');
    console.log(`[OK] public.rebind_customer_account(${fnRes.rows[0].args})`);

    // 5. Real round-trip write test (simulating Admin product edit + Customer bag update)
    //    Runs inside an explicit transaction and rolls back cleanly at the end.
    await client.query('BEGIN');

    // Admin product INSERT -> UPDATE -> SELECT
    const insProd = await client.query(
      `INSERT INTO public.products
        (id, sku, title, category, subcategory, fabric, price, stock_quantity, sizes, size_stock, size_prices, images, color_variants, image_url)
       VALUES
        ($1, $2, $3, 'Sarees', 'Silk', 'Kanjivaram', 2499.50, 3, $4::jsonb, $5::jsonb, $6::jsonb, $7::jsonb, $8::jsonb, '')
       RETURNING id, price, stock_quantity, images`,
      [
        testProdId,
        testSku,
        'Smoke Test Saree',
        JSON.stringify(['Standard']),
        JSON.stringify({ Standard: 3 }),
        JSON.stringify({}),
        JSON.stringify(['https://example.com/a.jpg']),
        JSON.stringify([]),
      ]
    );
    assert(typeof insProd.rows[0].price === 'number', `Expected NUMERIC price as JS number, got ${typeof insProd.rows[0].price}`);
    assert(Array.isArray(insProd.rows[0].images) && insProd.rows[0].images.length === 1, 'Expected JSONB images array round-trip');

    const updProd = await client.query(
      `UPDATE public.products SET price = 2799.00, stock_quantity = 5 WHERE id = $1 RETURNING price, stock_quantity`,
      [testProdId]
    );
    assert(updProd.rows[0].price === 2799 && updProd.rows[0].stock_quantity === 5, 'Admin product UPDATE did not reflect');
    console.log('[OK] Admin product INSERT -> UPDATE -> SELECT verified (NUMERIC & JSONB array OK).');

    // Customer INSERT -> bag_items UPDATE -> SELECT
    await client.query(
      `INSERT INTO public.customer_users (id, whatsapp_number, full_name, bag_items, saved_addresses)
       VALUES ($1, $2, 'Smoke Test Customer', $3::jsonb, $4::jsonb)`,
      [testCustId, testPhone, JSON.stringify([]), JSON.stringify([])]
    );
    const updCust = await client.query(
      `UPDATE public.customer_users SET bag_items = $2::jsonb WHERE id = $1 RETURNING bag_items`,
      [testCustId, JSON.stringify([{ productId: testProdId, qty: 2, size: 'Standard' }])]
    );
    assert(
      Array.isArray(updCust.rows[0].bag_items) && updCust.rows[0].bag_items[0]?.qty === 2,
      'Customer bag_items UPDATE did not reflect'
    );
    console.log('[OK] Customer INSERT -> bag_items UPDATE -> SELECT verified.');

    // Roll back so zero test rows ever remain in your database
    await client.query('ROLLBACK');
    console.log('[OK] Transaction rolled back — zero smoke-test rows left behind.');

    // 6. Print current row counts across key tables
    const countRes = await client.query(`
      SELECT 'products' AS tbl, count(*)::int AS cnt FROM public.products
      UNION ALL SELECT 'categories', count(*)::int FROM public.categories
      UNION ALL SELECT 'orders', count(*)::int FROM public.orders
      UNION ALL SELECT 'customer_users', count(*)::int FROM public.customer_users
      UNION ALL SELECT 'admin_users', count(*)::int FROM public.admin_users
      UNION ALL SELECT 'staff_users', count(*)::int FROM public.staff_users
      UNION ALL SELECT 'store_settings', count(*)::int FROM public.store_settings
      UNION ALL SELECT 'manual_gst_invoices', count(*)::int FROM public.manual_gst_invoices
      UNION ALL SELECT 'invoice_archives', count(*)::int FROM public.invoice_archives
      ORDER BY tbl
    `);
    console.log('\nCurrent row counts:');
    for (const r of countRes.rows) {
      console.log(`  - ${r.tbl.padEnd(22)} ${r.cnt}`);
    }
    console.log('\n[PASS] PostgreSQL 18 smoke test completed successfully.');
  } finally {
    await client.query('ROLLBACK').catch(() => {});
    client.release();
    await pool.end();
  }
}

run().catch((err) => {
  console.error('\n[FAIL] PostgreSQL verification failed:', err.message || err);
  process.exit(1);
});
