# Neydhal Clothing — Complete Start-to-Finish WSL Ubuntu (PostgreSQL 18.7) Setup & Testing Guide

This guide matches the **exact Phase 1 codebase now in your repository**. Everything needed for PostgreSQL 18 (`db/schema.postgres.sql`, `db/migrations/20261224_0001_initial_schema.sql`, `scripts/migrate.mjs`, `scripts/verify-db.mjs`, `db/pgPool.ts`, `db/pgQueryAdapter.ts`, `/api/health`, and `deploy/*`) is **already built** — you do **not** need to manually edit `supabase/schema.sql` or copy-paste scripts anymore.

Target environment confirmed from your machine:
- **OS:** Ubuntu 26.04 on Windows WSL 2
- **Database:** `psql (PostgreSQL) 18.7 (Ubuntu 18.7-0ubuntu0.26.04.1)`
- **Backend:** Node.js 22 + Express 4 + `pg` (`node-postgres`, strictly parameterized SQL, fail-loud `503` if DB is unreachable)
- **Storage:** Cloudflare R2 (unchanged)

---

## Step 1: Start & Configure PostgreSQL 18.7 in WSL Ubuntu

Open your **Ubuntu (WSL)** terminal from the Windows Start menu.

### 1.1 Check WSL version (optional, from Windows PowerShell)
```powershell
wsl -l -v
```
Confirm your Ubuntu distro shows **VERSION 2**.

### 1.2 Start PostgreSQL & confirm version
Inside **Ubuntu (WSL)**:
```bash
sudo service postgresql start
sudo service postgresql status
psql --version
# Expected: psql (PostgreSQL) 18.7 (Ubuntu 18.7-0ubuntu0.26.04.1)
```

> **Tip (auto-start after Windows reboot):** To avoid running `sudo service postgresql start` every time you restart Windows, edit `/etc/wsl.conf`:
> ```bash
> sudo tee /etc/wsl.conf >/dev/null <<'EOF'
> [boot]
> systemd=true
> EOF
> ```
> Then run `wsl --shutdown` in PowerShell and reopen Ubuntu.

### 1.3 Create the database, app role (`neydhal_app`), and set `postgres` password
Choose two strong passwords (avoid `@`, `#`, `/`, `?`, or `%` so you don't need URL-encoding in `.env`):
- One for **`postgres`** (used only by `npm run db:migrate` to create/alter tables).
- One for **`neydhal_app`** (least-privilege runtime user used by the website).

Run:
```bash
sudo -u postgres psql
```
Inside the `psql` prompt, run (replace both `CHANGE_ME_...` values):
```sql
ALTER USER postgres WITH PASSWORD 'CHANGE_ME_ADMIN_PASS';
CREATE ROLE neydhal_app WITH LOGIN PASSWORD 'CHANGE_ME_APP_PASS';
CREATE DATABASE neydhal OWNER postgres;

\c neydhal
GRANT USAGE ON SCHEMA public TO neydhal_app;
\q
```

### 1.4 Verify `scram-sha-256` authentication on `127.0.0.1`
```bash
sudo grep -nE "127\.0\.0\.1|::1" /etc/postgresql/18/main/pg_hba.conf
```
Both `127.0.0.1/32` and `::1/128` should use **`scram-sha-256`** (default on PostgreSQL 18 / Ubuntu 26.04). If you ever edit that file, reload with:
```bash
sudo service postgresql reload
```

Confirm both roles can log in over TCP:
```bash
psql "postgresql://postgres:CHANGE_ME_ADMIN_PASS@127.0.0.1:5432/neydhal" -c "SELECT current_database(), current_user;"
psql "postgresql://neydhal_app:CHANGE_ME_APP_PASS@127.0.0.1:5432/neydhal" -c "SELECT current_database(), current_user;"
```

### 1.5 Optional: Inspect tables visually from Windows (DBeaver or pgAdmin 4)
Install **DBeaver Community** or **pgAdmin 4** on Windows and connect with:
- **Host:** `127.0.0.1`
- **Port:** `5432`
- **Database:** `neydhal`
- **Username:** `neydhal_app` (or `postgres` for owner view)
- **Password:** your chosen password

*(If `127.0.0.1` doesn't reach WSL from Windows, run `hostname -I` inside WSL and use that IP, or enable `networkingMode=mirrored` in `C:\Users\<YourUser>\.wslconfig`.)*

---

## Step 2: Set Up the Project Inside WSL

Keep the project inside your **Linux home folder** (`~/projects/NC2`), **not** `/mnt/c/...` (running Node.js from NTFS is slow and breaks `chmod 600` on `.env`).

### 2.1 Install Node.js 22 LTS & base tools
```bash
sudo apt update
sudo apt install -y curl git build-essential ca-certificates
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v   # Should show v22.x
npm -v
```

### 2.2 Clone (or pull latest) repository
```bash
mkdir -p ~/projects
cd ~/projects
git clone <YOUR_GITHUB_REPO_URL> NC2
cd NC2
```
*(If already cloned: `cd ~/projects/NC2 && git pull`.)*

### 2.3 Install dependencies
```bash
npm install
```

*(Tip: Install the **WSL** extension in VS Code on Windows, then run `code .` inside `~/projects/NC2` to edit Linux files natively from Windows.)*

---

## Step 3: Create Your Local `.env` File

The repository includes an updated `.env.example` with the new PostgreSQL 18 variables.

```bash
cp .env.example .env
chmod 600 .env
```

Generate a fresh 64-character `SESSION_SECRET`:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Edit `.env` (`nano .env` or `code .env`) and fill in:
```env
NODE_ENV=development
PORT=3000
APP_URL=http://localhost:3000
COOKIE_SAME_SITE=lax

# PostgreSQL 18 — app runtime (least privilege) & migrations (table owner)
DATABASE_URL=postgresql://neydhal_app:CHANGE_ME_APP_PASS@127.0.0.1:5432/neydhal
DATABASE_MIGRATION_URL=postgresql://postgres:CHANGE_ME_ADMIN_PASS@127.0.0.1:5432/neydhal
DATABASE_SSL=false
PG_POOL_MAX=10

# Auth & Cron (use fresh local secrets for testing)
SESSION_SECRET=PASTE_THE_GENERATED_64_HEX_STRING
ADMIN_RESET_PASSCODE=CHANGE_ME_LOCAL_RESET_CODE
CRON_SECRET=CHANGE_ME_LOCAL_CRON_SECRET

# Cloudflare R2 (optional for DB testing; required to display/upload live product photos)
R2_ACCOUNT_ID=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_BUCKET_NAME=
R2_INVOICES_BUCKET_NAME=
R2_PUBLIC_BASE_URL=

# Razorpay TEST keys only for local checkout testing (never live keys!)
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=

# Optional for Google OAuth / Push tests
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
VAPID_SUBJECT=mailto:support@neydhalclothing.in
```

> **Note:** Supabase variables (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`) are **completely removed** from `.env.example` and `server.ts`. Your app will only talk to PostgreSQL 18.

---

## Step 4: Create All 20 Tables & Load Data

You can start with **Path A** (fresh database, fastest proof) or go straight to **Path B** (import your real Supabase data).

### 4.1 Run the migration tracker to create all tables & functions
This applies `db/migrations/20261224_0001_initial_schema.sql` (already cleaned of all Supabase roles, policies, and RLS, and already patched with least-privilege grants for `neydhal_app`):

```bash
npm run db:migrate
npm run db:status
```

Expected output:
```text
Applying 20261224_0001_initial_schema.sql...
[OK] 20261224_0001_initial_schema.sql
Applied 1 migration(s).
[APPLIED]  20261224_0001_initial_schema.sql (...)
```

Confirm all tables exist in `psql`:
```bash
psql "postgresql://neydhal_app:CHANGE_ME_APP_PASS@127.0.0.1:5432/neydhal" -c "\dt public.*"
```
You should see all **20 application tables** plus **`schema_migrations`** (21 tables total):
`admin_notifications`, `admin_push_subscriptions`, `admin_users`, `categories`, `couriers`, `customer_notifications`, `customer_push_subscriptions`, `customer_sessions`, `customer_users`, `gst_categories`, `invoice_archives`, `manual_gst_invoices`, `notices`, `orders`, `product_images`, `product_reviews`, `products`, `schema_migrations`, `shipment_tracking`, `store_settings`, `staff_users`.

### 4.2 Run the built-in smoke test (`npm run db:verify`)
```bash
npm run db:verify
```
This connects as **`neydhal_app`**, verifies all 20 tables + `schema_migrations` + `rebind_customer_account`, runs a real **Admin product `INSERT → UPDATE → SELECT`** and **Customer `INSERT → bag_items UPDATE → SELECT`** (checking `NUMERIC` and `JSONB` array round-trips), rolls back the test transaction cleanly so zero test rows stay behind, and prints current row counts.

Expected final line:
```text
[PASS] PostgreSQL 18 smoke test completed successfully.
```

---

### Path B (Optional): Copy Your Real Data from Supabase into WSL PostgreSQL 18.7

Only run this **after** Step 4.1 (`npm run db:migrate`) has created the tables.

1. In **Supabase Dashboard → Connect / Project Settings → Database**, copy the **Direct connection** or **Session pooler** URI (port **`5432`**, not transaction pooler `6543`).
2. Save it temporarily in your WSL shell and dump **data only**:
   ```bash
   mkdir -p ~/backups
   read -s -p "Paste SUPABASE_DB_URL: " SUPABASE_DB_URL && echo
   export SUPABASE_DB_URL

   pg_dump "$SUPABASE_DB_URL" \
     --schema=public \
     --data-only \
     --no-owner \
     --no-privileges \
     --disable-triggers \
     --file=~/backups/supabase_data.sql

   unset SUPABASE_DB_URL
   ls -lh ~/backups/supabase_data.sql
   ```
   *(PostgreSQL 18.7 `pg_dump` exports older Supabase servers like PG 15/16/17 cleanly, and includes `\restrict` / `\unrestrict` directives — always restore with `psql` 18.)*

3. **Do NOT import** `supabase/migrations/20261212_customer_account_rebinding.sql` — it is outdated and conflicts with the canonical schema already applied in Step 4.1.

4. Clear the default seed rows inserted by the initial migration, then import your Supabase data:
   ```bash
   sudo -u postgres psql -d neydhal -v ON_ERROR_STOP=1 <<'SQL'
   TRUNCATE TABLE
     public.product_images,
     public.product_reviews,
     public.shipment_tracking,
     public.customer_push_subscriptions,
     public.customer_notifications,
     public.admin_push_subscriptions,
     public.admin_notifications,
     public.customer_sessions,
     public.manual_gst_invoices,
     public.invoice_archives,
     public.orders,
     public.products,
     public.categories,
     public.gst_categories,
     public.notices,
     public.couriers,
     public.store_settings,
     public.admin_users,
     public.staff_users,
     public.customer_users
   RESTART IDENTITY CASCADE;
   SQL

   sudo -u postgres psql -d neydhal -v ON_ERROR_STOP=1 -f ~/backups/supabase_data.sql
   sudo -u postgres psql -d neydhal -c "ANALYZE;"
   ```

5. Re-run the smoke test to verify row counts match Supabase:
   ```bash
   npm run db:verify
   ```
   *(Delete `~/backups/supabase_data.sql` once verified since it contains customer data and password hashes.)*

---

## Step 5: Start the Website & Prove Real Admin / Customer Updates

### 5.1 Start the server
Inside `~/projects/NC2`:
```bash
npm run dev
```

### 5.2 Verify the live health endpoint
In a second WSL terminal (or your Windows browser):
```bash
curl -s http://localhost:3000/api/health
```
Expected when PostgreSQL 18.7 is running:
```json
{"ok":true,"database":"postgresql","version":"PostgreSQL 18.7 ..."}
```

### 5.3 Test fail-loud protection (optional proof)
Run `sudo service postgresql stop`, then check `http://localhost:3000/api/health` — it immediately returns **`503 Service Unavailable`** and writes fail loudly instead of faking saves to local JSON files. Start PostgreSQL again with `sudo service postgresql start`.

### 5.4 Test real Admin & Customer updates in PostgreSQL
Open your **Windows browser**:
- **Admin portal:** `http://localhost:3000/admin-login.html`
- **Storefront:** `http://localhost:3000`

Do these quick checks:
1. **Admin write test:** Sign in (or create the first admin account on a fresh DB), add or edit a product's price/stock, then verify in WSL:
   ```bash
   psql "postgresql://neydhal_app:CHANGE_ME_APP_PASS@127.0.0.1:5432/neydhal" \
     -c "SELECT id, sku, title, price, stock_quantity, updated_at FROM public.products ORDER BY updated_at DESC LIMIT 5;"
   ```
   Restart the server (`Ctrl+C`, then `npm run dev`) and confirm the change is still there.
2. **Admin account check:**
   ```bash
   psql "postgresql://neydhal_app:CHANGE_ME_APP_PASS@127.0.0.1:5432/neydhal" \
     -c "SELECT id, username, is_permanent, created_at FROM public.admin_users;"
   ```
3. **Customer write test:** Sign up or update a customer bag / profile on the storefront, then verify:
   ```bash
   psql "postgresql://neydhal_app:CHANGE_ME_APP_PASS@127.0.0.1:5432/neydhal" \
     -c "SELECT id, full_name, whatsapp_number, jsonb_array_length(bag_items) AS bag_count, updated_at FROM public.customer_users ORDER BY updated_at DESC LIMIT 5;"
   ```
4. **Orders / Manual GST invoice check:** Save a test order or manual GST invoice and confirm `invoice_date` stays exact `YYYY-MM-DD` (no timezone shift).

### 5.5 Test the production build locally
Before moving to AWS, confirm the production bundle (`vite build && esbuild`) runs cleanly:
```bash
npm run build
NODE_ENV=production APP_URL=http://localhost:3000 node dist-server/server.mjs
```
*(Note: When testing HTTP on `localhost`, leave `NODE_ENV=development` or set `COOKIE_SAME_SITE=lax` so cookies work cleanly without HTTPS. On AWS HTTPS, `NODE_ENV=production` uses `HttpOnly; Secure; SameSite=Lax`.)*

---

## Step 6: Tracking Future Migrations (WSL → Git → AWS Ubuntu 26.04)

Whenever you change your database schema later:
1. Create a **new** SQL file inside `db/migrations/`, e.g.:
   `db/migrations/20261226_1000_add_coupon_codes.sql`
2. **Never edit** a migration file that has already been applied — `scripts/migrate.mjs` compares SHA-256 checksums and blocks modified files.
3. Run and verify locally in WSL:
   ```bash
   npm run db:migrate
   npm run db:status
   npm run db:verify
   ```
4. Commit the new `.sql` file to Git alongside your code changes.
5. On **AWS Ubuntu 26.04** (with PostgreSQL 18 installed so dumps and versions match WSL):
   ```bash
   git pull
   npm install
   npm run build
   npm run db:migrate
   pm2 startOrReload deploy/ecosystem.config.cjs --env production
   pm2 save
   ```
   Copy `deploy/nginx-neydhal.conf` to `/etc/nginx/sites-available/neydhal`, set up Certbot TLS, keep ports `3000` and `5432` closed publicly (allow only `22` from your IP, `80`, and `443`), and add a nightly `pg_dump` backup cron job off-box to a private R2 bucket.

---

## Step 7: Common WSL / PostgreSQL 18 Troubleshooting

| Symptom | Cause | Fix |
| :--- | :--- | :--- |
| `/api/health` returns `503` with `DATABASE_URL is not set` | Missing `.env` or wrong folder | Confirm `.env` is in `~/projects/NC2/.env` and restart `npm run dev` |
| `ECONNREFUSED 127.0.0.1:5432` | PostgreSQL stopped after Windows reboot | Run `sudo service postgresql start` |
| `password authentication failed for user "neydhal_app"` | Wrong password or non-`scram-sha-256` rule | Reset via `sudo -u postgres psql -c "ALTER USER neydhal_app WITH PASSWORD '...';"` and check `/etc/postgresql/18/main/pg_hba.conf` |
| `permission denied for schema public` / `for table` in `db:migrate` | Migration ran as `neydhal_app` instead of `postgres` | Set `DATABASE_MIGRATION_URL` in `.env` to the `postgres` owner URI |
| `Checksum mismatch on already-applied migration` | An applied `.sql` file in `db/migrations/` was edited | Revert that file and put new changes in a new timestamped `.sql` migration |
| `invalid command \restrict` during restore | Dump from PG 18.7 restored with older `psql` | Always restore with `psql` 18 (match PG 18 on AWS Ubuntu 26.04) |
| `403 Invalid cross-site request origin` on local `curl` / browser | `APP_URL` in `.env` doesn't match browser URL | Keep `APP_URL=http://localhost:3000` when opening `http://localhost:3000` |
| `npm run dev` feels slow | Repo is under `/mnt/c/...` | Move repo to `~/projects/NC2` inside WSL |
| Google OAuth redirect mismatch locally | Local URI missing in Google Cloud Console | Add `http://localhost:3000/auth/callback` for testing |
