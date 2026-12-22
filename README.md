# Shukran Hajj Umrah ERP

Enterprise ERP for Hajj & Umrah travel operations, passport/passenger processing, smart invoicing, vendor payables, P&L accounting, Sales & CRM, and HR & Payroll.

- **Production URL:** https://shukranhajjumrah-erp-combd.vercel.app/
- **Repository:** https://github.com/shahinur-dm/shukranhajjumrahERP.com

---

## Today's Release Highlights (2026-12-08)

### 1. Bank & Cash Accounts + Payment Ledger Integration
- **Unified Account Source of Truth:** Added `Bank & Cash Accounts` management inside **Vendor Pay & P&L** (`/travel/finance`) backed by `Account` and `AccountLedgerEntry`, shared with **Smart Invoices → Pay** (`/travel/invoices`) and **Pay Vendor** dropdowns via `/api/travel/payment-accounts` and `/api/travel/bank-accounts`.
- **System Cash & Masked Bank Accounts:** Enforced one system-managed `Cash in Hand` account per business alongside user-created bank accounts (masked account numbers across dropdowns, tables, and ledgers).
- **Opening Balance Cutover:** Supported dated opening balances (`opening_balance` ledger entry) for both bank accounts and `Cash in Hand` without double-counting posted payments or inferring accounts from historical free-text bank names.
- **Transactional Integrity:** Invoice receipts (`Bank`/`Cash`) and vendor payouts (`Bank`/`Cash`) post atomically inside MongoDB transactions with integer-paisa ledger balance recomputation, unique idempotency protection, concurrent overpay rejection, and account deactivation that preserves historical ledgers.
- **Role-Based Access & Ledger View:** Per-account ledger modal with running balance and permission-gated source document links, plus role-gated **Manage Bank Accounts** access.

### 2. Passenger by Country Stage Filter
- Extended the single-select **All Passport Validity** dropdown in **Passenger by Country** (`/travel/passengers/by-country`) with **Medical**, **TTC**, **Finger**, **Clearance**, and **Ticket** filters (`taskStage`).
- Matches passengers with at least one open (`pending` or `in_progress`) task in the selected stage independently of service type, combined with search and country filters before pagination, while leaving **Pending Work** (`/travel/pending-work`) untouched.

### 3. Passport OCR Engine & Production Build Fixes
- Integrated local `PaddleOCR` extraction (`a7e0d66`) to improve readable passenger names, issue dates, and addresses in passenger registration.
- Resolved `sharp` TypeScript typing for Vercel production builds (`9636a7f`).

### 4. MongoDB Atlas & Vercel Production Deployment
- Configured production and preview `MONGODB_URI` on Vercel to connect to the `shukranhajj` Atlas database and added supporting indexes on `accounts` and `accountledgerentries`.
- Verified live production authentication, Bank & Cash accounts API, and Country Stage Filter endpoints.

---

## Tech Stack

- **Framework:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS
- **Database:** MongoDB (Atlas in production / in-memory replica set via `mongodb-memory-server` for local isolated verification)
- **Documents & OCR:** PaddleOCR, Sharp, jsPDF, ExcelJS

---

## Local Setup

```bash
npm install
# Configure .env.local with MONGODB_URI and AUTH_SECRET
npm run dev
```

Open `http://localhost:3000`.

### Environment Variables

```env
MONGODB_URI=mongodb+srv://<USER>:<PASSWORD>@<CLUSTER>/<DB_NAME>
AUTH_SECRET=<random-secret>
NEXT_PUBLIC_APP_NAME=Shukran Hajj Umrah ERP
NEXT_PUBLIC_DEFAULT_LOCALE=en
```

> **Security:** Never commit `.env.local` or database credentials to Git. Set secrets via Vercel Environment Variables for deployments.

---

## Verification Scripts

Run against a running local Next.js server (`ERP_BASE_URL=http://localhost:3198`):

```bash
node scripts/seed-shukran-demo.mjs
node scripts/verify-bank-cash-and-country-filter.mjs
node scripts/verify-travel-erp.mjs
node scripts/verify-master-features.mjs
node scripts/verify-full-erp-release.mjs
```

---

## Deployment (Vercel)

```bash
git push origin main
vercel --prod --yes
```
