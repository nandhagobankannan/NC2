# Neydhal Clothing — Migration Plan & Session Handoff

Save this document in Git so that if you move this repository to another Google AI Studio account (or a new session), you can pick up **exactly where you left off** without repeating completed work.

---

## 1. Confirmed Decisions (Do Not Change Without Asking)

- **Migration Sequence:** PostgreSQL backend first (**Phase 1 — DONE**), then convert the 22 standalone `.html` pages into **React 19 + TypeScript + Vite + React Router + Tailwind CSS 4** in phases (**Phases 2–4 — PENDING**).
- **Database Engine & OS:** **PostgreSQL 18 Community Edition** on **Ubuntu 26.04** (matches WSL `psql 18.7` for local testing and AWS EC2 target for production).
- **Database Outage Behavior:** **Fail loudly** (`503 DB_UNAVAILABLE`) when PostgreSQL is unconfigured or unreachable — never silently fall back to local `.data/` JSON files pretending saves worked.
- **Storage & External Services:** Keep **Cloudflare R2** (direct S3 SigV4 signing), **Razorpay**, **Google OAuth 2.0 Direct**, **PDFKit**, **Sharp**, **Web Push (VAPID)**, **ST Courier tracking**, and **SSE live updates** unchanged.
- **Hosting Model:** **AWS Ubuntu 26.04 + Nginx + PM2** in **single-process `fork` mode** (required because SSE client lists, caches, rate limits, and the 45-minute ST Courier refresh timer live in memory).
- **Visual Identity:** **Preserve the existing purple and gold boutique design** throughout the React conversion:
  - Surfaces: `#FAF7FC` (`ivory`), `#FDFBF7` (`ivory-warm`), `#F3ECF8` (`sand`), `#E2D6EC` (`stonewarm`), `#FAF4E8` (`champagne`)
  - Primary: `#431067` (`rosewood`), `#2F094B` (`rosewood-dark`), `#5D1B8C` (`rosewood-light`)
  - Accents: `#B8863B` (`gold`), `#E3C17D` (`gold-soft`), `#8F621E` (`gold-deep`)
  - Fonts: **Playfair Display** (headings) + **Inter** (UI, forms, `tabular-nums` prices)

---

## 2. Current Progress Snapshot

### Phase 1 — PostgreSQL 18 Backend, Migration Tracking & Security Hardening ✅ DONE
**Verified on WSL Ubuntu 26.04 / PostgreSQL 18.7 by user (`migration worked well`).**

Completed files & changes:
- **`db/schema.postgres.sql`** — Clean PostgreSQL 18 schema for all **20 application tables**, triggers (`set_updated_at()`), and canonical 10-param `rebind_customer_account(...)` function. All Supabase-only roles (`anon`, `authenticated`, `service_role`), RLS, and policies stripped; safe `neydhal_app` least-privilege grants added. Outdated `supabase/migrations/20261212_customer_account_rebinding.sql` intentionally excluded.
- **`db/migrations/20261224_0001_initial_schema.sql`** — Baseline versioned migration matching `db/schema.postgres.sql`.
- **`db/pgPool.ts`** — `pg.Pool` wrapper using `DATABASE_URL` / `DATABASE_SSL` / `PG_POOL_MAX`, with PostgREST-compatible type parsers (`OID 1700` `NUMERIC` → JS number, `OID 1082` `DATE` → `'YYYY-MM-DD'` string), `pingPg()`, and `closePgPool()`.
- **`db/pgQueryAdapter.ts`** — Strictly parameterized (`$1, $2, ...`) query builder matching the subset of Supabase query verbs used in `server.ts` (`select`, `insert`, `upsert`, `update`, `delete`, `eq`, `neq`, `lte`, `lt`, `gte`, `gt`, `like`, `ilike`, `in`, `match`, `or`, `order`, `limit`, `range`, `single`, `maybeSingle`, `rpc('rebind_customer_account')`). Enforces table/column allowlisting and JSON-stringifies all `jsonb` columns (including arrays).
- **`scripts/migrate.mjs`** — Checksum-tracked migration runner supporting `up`, `status`, and `baseline` using `DATABASE_MIGRATION_URL || DATABASE_URL`, storing applied files and SHA-256 checksums in `public.schema_migrations`.
- **`scripts/verify-db.mjs`** — Real PostgreSQL 18 smoke test (verifies all 20 tables, `schema_migrations`, `rebind_customer_account`, runs a rolled-back Admin product + Customer bag `INSERT → UPDATE → SELECT`, and prints row counts).
- **`server.ts`** — Replaced `@supabase/supabase-js` client with `pgDb` (`type SupabaseClient = PgDbClient` alias retained for helper compatibility), updated error diagnostics to PostgreSQL, added `GET /api/health`, added strict `503 DB_UNAVAILABLE` guard for write routes when `!isPgConfigured()`, added `buildCookieAttributes` (`SameSite=Lax` default in production HTTPS, override via `COOKIE_SAME_SITE`), added baseline browser security headers (`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, production HTTPS `HSTS`, production `Content-Security-Policy: frame-ancestors 'self'`), lowered global JSON body limit to `2mb` (with `28mb` scoped only to `/api/admin/products`, `/api/admin/categories`, `/api/admin/settings`, `/api/admin/notices`, `/api/admin/couriers`, `/api/admin/manual-invoices`), expanded Origin/`Sec-Fetch-Site` CSRF checks to `/api/store/*` write routes, pointed schema viewer route at `db/schema.postgres.sql`, fixed `dist/` path resolution for bundled server, and hooked `closePgPool()` into `shutdown()`.
- **`package.json`** — Added `build:server` (`esbuild` → `dist-server/server.mjs`), updated `build` (`vite build && npm run build:server`) and `start` (`NODE_ENV=production node dist-server/server.mjs`), and added `db:status`, `db:migrate`, `db:baseline`, `db:verify`.
- **`.env.example`** — Replaced Supabase vars with `DATABASE_URL=`, `DATABASE_MIGRATION_URL=`, `DATABASE_SSL=`, `PG_POOL_MAX=`, `COOKIE_SAME_SITE=`, plus `APP_URL=` and `GEMINI_API_KEY=`.
- **Deployment configs** — `deploy/nginx-neydhal.conf` (TLS, security headers, unbuffered SSE on `/api/(store|admin)/events`, legacy redirects) and `deploy/ecosystem.config.cjs` (PM2 single-fork config).
- **Documentation** — `docs/WINDOWS_WSL_POSTGRESQL_TESTING_GUIDE.md` updated for Ubuntu 26.04 / PostgreSQL 18.7.
- **Post-migration fix applied** — Added `referrerpolicy="no-referrer"` + `onerror` fallback on Google avatar `<img>` elements in `my-account.html` (`#acct-avatar-img`) and `customer-login.html` (`#rebind-preview-avatar`), fixing avatar blocking caused by `Referrer-Policy: strict-origin-when-cross-origin`.

---

## 3. Remaining Phases (Execute Next)

### Phase 2 — React 19 Shell & Core Storefront Pages ✅ DONE
Completed files & changes:
- **`storefront.html`** — React 19 SPA entry preserving SEO, OpenGraph, JSON-LD, Google Fonts (`Playfair Display` + `Inter`), FontAwesome, and PWA manifest.
- **`src/index.css`** — Extended Tailwind CSS 4 `@theme` with Neydhal purple & gold palette, typography tokens, `.no-scrollbar`, and `.nc-marquee-track` utilities.
- **`src/types/store.ts`** — Strongly typed interfaces matching `server.ts` PostgreSQL responses.
- **`src/lib/api.ts`** — Cookie-only `apiFetch` (`credentials: 'same-origin'`, `X-Requested-With: XMLHttpRequest` on mutations, no `sessionStorage` tokens), URL sanitizers, INR pricing/discount helpers, and legacy-compatible `localStorage` keys (`ananta_couture_bag_v1`, `ananta_couture_wishlist_v1`, `ananta_couture_pending_checkout_v1`).
- **Context providers (`src/context/`):** `ToastContext.tsx`, `StoreContext.tsx` (live `/api/store/bootstrap` + SSE `/api/store/events`), `AuthContext.tsx` (cookie-only `/api/customer/auth/status`), `BagWishlistContext.tsx` (guest localStorage + signed-in `/api/customer/bag` & `/api/customer/bag/merge`).
- **Shared components (`src/components/`):** `ErrorBoundary.tsx`, `NoticeMarquee.tsx`, `Header.tsx` (Google avatar with `referrerPolicy="no-referrer"` + monogram fallback), `NavDrawer.tsx`, `Footer.tsx`, `ProductCard.tsx`, `BagDrawer.tsx`, `NotificationsModal.tsx`, `MobileBottomNav.tsx`, `StoreLayout.tsx`.
- **10 Storefront pages (`src/pages/`):** `HomePage.tsx` (`/`), `CategoryPage.tsx` (`/category`), `CatalogPage.tsx` (`/products`, `/search`, `/offer-zone`, `/new-arrivals`, `/best-sellers`, `/banner`), `ShortsPage.tsx` (`/short`), `ProductDetailPage.tsx` (`/product` & `/product/:idOrSku` with gallery, color variants, size-stock/price, Add to Bag / Buy Now → `/place-order.html`, WhatsApp inquiry, Share, and live Reviews submission).
- **Routing coexistence:** `src/App.tsx`, `vite.config.ts` (added `storefront.html` build input while keeping legacy `.html` inputs intact), and `server.ts` (`HTML_PAGE_FILE_BY_PATH` + `resolveHtmlPageFile` serving `storefront.html` for all 10 clean routes and legacy `.html` storefront aliases, preserving `maybeInjectProductSocialMeta` on `/product`, `/product/:idOrSku`, and `/product.html`). Legacy Phase 3/4 `.html` pages remain untouched and working side by side.
- **Verified:** `compile_applet`, `lint_applet` (`tsc --noEmit`), `npm run build:server`, and HTTP checks confirming all 10 React routes + `/product/:idOrSku` serve the React shell (`200`) and Phase 3/4 `.html` pages still serve legacy HTML (`200`).
- **Local WSL verification to run after pulling:** Start against your PostgreSQL 18.7 database and test Home, Categories, Search, Offer Zone, Shorts, Product Detail (including Reviews), Bag sync, and Checkout handoff to `/place-order.html`.

---

## 3. Remaining Phases (Execute Next)

### Phase 3 — Checkout, Orders, Account & Login Portals ✅ DONE
All 10 customer, checkout, order, invoice, login, and policy pages converted to native React 19 routes in `src/App.tsx`:
- Checkout / Place Order (`/place-order` → `PlaceOrderPage.tsx`)
- Tax Invoice viewer (`/tax-invoice` → `TaxInvoicePage.tsx`)
- Wishlist (`/wishlist` → `WishlistPage.tsx`), My Orders (`/my-orders` → `MyOrdersPage.tsx`), My Account (`/my-account` → `MyAccountPage.tsx`)
- Login portals: Customer (`/customer-login` → `CustomerLoginPage.tsx`), Staff (`/staff-login` → `StaffLoginPage.tsx`, `/staff` → `StaffRedirectPage.tsx`), Admin (`/admin-login` → `AdminLoginPage.tsx`)
- Legal pages: Policies (`/policies` → `PoliciesPage.tsx`), Account Deletion (`/account-deletion` → `AccountDeletionPage.tsx`)

### Phase 4 — Modular Admin & Staff Console + HTML Cleanup ✅ DONE (Infra Cutover Pending)
- All **8 native React Admin Console tabs** live at `/admin` (`AdminPortalPage.tsx` + `src/pages/admin/*`): Staff Buckets (`AdminStaffBucketsTab`), Inventory (`AdminInventoryTab`), Offer Zone (`AdminOffersTab`), Order Analytics / Customers / GST / Invoice Vault (`AdminAnalyticsTab`), GST Invoice (`AdminManualInvoicesTab`), Settings (`AdminSettingsTab`), Notifications (`AdminNotificationsTab`), and Ledger (`AdminLedgerTab`).
- **All 22 legacy standalone `.html` files removed** from the repository root (`account-deletion.html`, `admin-login.html`, `admin.html`, `banner.html`, `best-sellers.html`, `category.html`, `customer-login.html`, `index.html`, `my-account.html`, `my-orders.html`, `new-arrivals.html`, `offer-zone.html`, `place-order.html`, `policies.html`, `product.html`, `products.html`, `search.html`, `short.html`, `staff-login.html`, `staff.html`, `tax-invoice.html`, `wishlist.html`). Only `storefront.html` remains as the single React 19 SPA entry point in `vite.config.ts` and `server.ts`. Legacy `.html` URL aliases remain routed to `storefront.html` / React Router for bookmark compatibility.
- Updated OAuth redirects, Web Push URLs, service worker (`public/admin-alert-sw.js`), and PWA manifests (`public/admin-manifest.webmanifest`, `public/manifest.webmanifest`) to use clean routes (`/admin`, `/`).
- **Completed cleanup:**
  - Removed dormant `@supabase/supabase-js` dependency, legacy Vercel files (`api/index.ts`, `vercel.json`), legacy `supabase/` directory, and unused `isVercel` / `VERCEL_*` code.
  - Renamed `supabaseConfigured` → `dbConfigured` and `supabaseWarning` → `dbWarning` across server and client in lockstep, and renamed `/api/admin/supabase/schema.sql` → `/api/admin/db/schema.sql`.
- **Still pending after AWS Ubuntu cutover:**
  - Phase out remaining `sessionStorage` bearer tokens in favor of strict `HttpOnly; SameSite=Lax` cookies.
  - Tighten `Content-Security-Policy`.

### Deferred Infrastructure Cutover (On Your AWS Ubuntu 26.04 Server)
- Provision EC2 (Ubuntu 26.04), install PostgreSQL 18 (or connect Neon PostgreSQL with `DATABASE_URL` + `DATABASE_SSL=true`), Node.js 22 LTS, PM2, Nginx, Certbot.
- Keep ports `3000` and `5432` closed publicly (allow only `22` restricted to your IP, `80`, `443`).
- Copy `deploy/nginx-neydhal.conf` & `deploy/ecosystem.config.cjs`, create `/var/www/neydhal/.env` (`chmod 600`), run `npm run db:migrate`, `npm run db:verify`, and `pm2 save`.
- Schedule daily account-deletion purge cron (`/api/cron/purge-deleted-accounts`) and nightly encrypted `pg_dump` backup off-box to a private Cloudflare R2 bucket.

---

## 4. Known Small Follow-Ups to Remember
- When connecting to Neon PostgreSQL, set `DATABASE_SSL=true` in `.env` alongside `DATABASE_URL` (`db/pgPool.ts` explicitly sets `ssl: false` otherwise).
- Legacy Firebase Google Sheets export (`src/admin-google-sheets.ts`, `firebase-applet-config.json`, and `firebase` dependency) has been removed.
- Always run `npm run db:status` and `npm run db:verify` after any schema change, and never edit an already-applied `.sql` file in `db/migrations/`.

---

## 5. Copy-Paste Prompt for a New Google AI Studio Account

After importing this GitHub repo into the new AI Studio account, paste this as your first message:

> Read `docs/MIGRATION_PLAN_AND_HANDOFF.md` carefully. Phase 1 (PostgreSQL 18 backend, `db/pgPool.ts`, `db/pgQueryAdapter.ts`, `scripts/migrate.mjs`, `scripts/verify-db.mjs`, security hardening, and deployment configs) and Phase 2 (React 19 shell + all 10 storefront pages routed via `storefront.html`, keeping Phase 3/4 legacy `.html` pages intact) are already complete. Do NOT redo Phases 1–2 or re-introduce Supabase/Vercel. Let's continue from **Phase 3: Checkout, Orders, Account & Login Portals**, preserving our purple (`#431067`) and gold (`#B8863B` / `#E3C17D`) visual design, `Playfair Display` + `Inter` fonts, cookie-only auth (no `sessionStorage` bearer tokens), `X-Requested-With: XMLHttpRequest` on mutations, and `referrerPolicy="no-referrer"` on Google avatars.
