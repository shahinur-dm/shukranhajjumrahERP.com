# Shukran Hajj Umrah ERP — Accounting Production Readiness (Staging Evidence)

> **Historical snapshot.** This document reflects the turn-30 staging-only state. See [accounting-delivery-report-turn34.md](./accounting-delivery-report-turn34.md) for the later expanded implementation, production deployment and current remaining approvals.

**Prepared:** 2026-12-22 (Asia/Dhaka)  
**Code baseline:** `b3ccece` (preceded by `207af43`)  
**Database tested:** `shukranhajj_p1_staging` only  
**Production status:** **Not activated. No production database writes, deployment, push, migration or credential use was performed.**

---

## 1. Scope Preserved

- **Sales & CRM:** no UI, API, schema or business-logic changes were retained. The previous Sales-field/UI/void modifications were reverted in `207af43`. The accounting bridge now lives entirely under `/api/travel/sales-bridge/...` and reads Sales documents read-only.
- **HR & Payroll:** no HR/Payroll UI/API/business logic was modified. Payroll accounting is a read-only adapter that reads paid payslips after approval/payment.
- **Branding, navigation, language and theme:** preserved. New screens are accounting-side Travel pages.
- **Historical records:** not deleted or overwritten. All corrections are reversible journals and audited records.
- **Production:** not touched.

---

## 2. Implemented Workflows (Staging)

### 2.1 Isolated Sales Accounting Bridge (`207af43`)
- Confirmed unpaid, partially paid and fully paid Sales orders can be linked to one Travel Invoice and service record.
- The link is stored in `sales_travel_links`, not on the Sales schema.
- Existing Sales payments are carried forward through a configurable `salesPaymentClearing` account with an explicit approval reference; **no new Cash/Bank receipt is posted** and no Sales payment is posted twice.
- Repeated/concurrent requests are serialized and idempotent; one invoice/link per order.
- Cancellation/adjustment of the Travel side is handled through refunds, credit notes and commission recovery.

### 2.2 Mobile Banking and Split Payments
- Payment methods: Cash, Bank, bKash, Nagad, Rocket.
- A single receipt can contain multiple payment lines (e.g. Bank 50,000 + Cash 20,000) with one balanced journal and one movement per selected wallet.
- Agent receipts, vendor payments, customer refunds, commission payouts, repayments and office/payroll payouts support the same account selection.
- Payment account management now creates and displays bank and mobile-banking accounts.

### 2.3 Multi-Passenger / Shared Invoices
- New page: `/travel/shared-invoices`.
- Parent invoice totals are always derived from passenger shares and validated before and after each payment/refund/void.
- Supports per-passenger rates, discounts, line items, manual payment allocation, automatic FIFO allocation, passenger-wise refunds, individual outstanding balances and allocation history.
- Shared invoices show passenger shares and payment/refund allocation history on the invoice detail page.
- Duplicate allocations, allocation total mismatch and share overpayment are rejected atomically.
- Shared-invoice credit notes are currently blocked until a passenger-wise allocation policy is approved; this preserves parent/share balance integrity.

### 2.4 Completion and Revenue Recognition (`complete`)
- New authorized completion confirmation workflow on invoice detail (`/api/travel/invoices/[id]/completion`).
- Recognition policy is configurable in the mapping record (`recognition.mode`: `invoice_issue` default, or `completion`).
- Under `completion` mode, net service revenue is deferred at invoice issue and released on approved completion; under the default mode, the existing invoice-issue policy remains unchanged.
- **Staging policy was restored to `invoice_issue` after QA. Production activation requires approval.**
- Completion records feed management-report eligibility, including Hajj; the separate management rule based on full settlement is unchanged.

### 2.5 Paid Commission Recovery
- Paid/partially paid commission is never silently reversed.
- Invoice refund/credit adjustment creates a `TravelCommissionRecovery` case; the cash payout remains intact, the remaining payable is cleared and the paid amount becomes a recoverable agent receivable.
- Authorized recovery receipts clear the recoverable balance; partial recovery and idempotent retry are supported.
- Agent and invoice links, audit records, journal keys and payout history are retained.

### 2.6 HR / Payroll and Office Expense Accounting Adapters
- Read-only accounting adapter for paid payslips and approved Expense / TravelExpense records.
- Payroll: gross salary accrual, salary payable, net salary settlement, withheld tax, other deductions and employee advance recovery.
- Office expense: operating costs and trip-direct costs post to configurable accounts; payroll-linked Expense records are skipped to prevent double counting.
- Idempotency is enforced per payslip/expense source; duplicates do not post twice.
- New page: `/travel/accounting-controls` provides period locks, payroll/office posting and commission recovery controls.

### 2.7 Period Locking
- New accounting period lock model and API.
- Locked months reject new journals and wallet movements atomically; unlocking restores posting.
- Staging test period `2031-03` was locked, tested and reopened.

### 2.8 Financial Reports
- New page: `/travel/financial-reports` and API `/api/travel/financial-reports`.
- Trial Balance, Balance Sheet, Profit & Loss, Cash Flow, Cash Book, Bank Books, AR/AP aging, Agent/Passenger/Vendor ledgers, Service-wise Profit, Hajj/Umrah package profit, Monthly/Yearly summaries and General Ledger.
- Date filters (Asia/Dhaka) and agent/vendor/passenger/service filters; Print and CSV export.
- GL-derived statements use posted journals plus approved opening balances; AR/AP and ledgers use source documents. Wallet-vs-GL and opening-balance controls are shown explicitly.

### 2.9 Legacy Reconciliation Preview (Dry Run)
- Read-only preview generated at:
  - [`accounting-legacy-reconciliation-preview.md`](./accounting-legacy-reconciliation-preview.md)
  - `accounting-legacy-reconciliation-preview.json`
- Covers original records, current accounting impact, discrepancy, proposed options, required approval, before/after balances, rollback and dry-run validation.
- **No migration or write was performed.**

---

## 3. Final Verification Evidence (Staging)

| Test | Result | Evidence |
|---|---:|---|
| Production build | Pass | `tools/build-turn30-final.out` |
| TypeScript (`tsc --noEmit`) | Pass | Final typecheck run |
| Accounting regression | **35/35** | `tools/qa-turn30-final-regression.out` |
| Sales bridge (unpaid/partial/full + carry-forward) | **7/7** | `tools/qa-turn30-final-sales-bridge.out` |
| Split cash/bank + mobile banking | **10/10** | `tools/qa-turn30-final-mobile-payments.out` |
| Multi-passenger/shared invoices | **11/11** | `tools/qa-turn30-final-shared-invoices.out` |
| HR/payroll + office expense adapters | **10/10** | `tools/qa-turn30-final-hr-office.out` |
| Completion recognition + period lock | **6/6** | `tools/qa-turn30-final-recognition-lock.out` |
| Paid commission recovery | **6/6** | `tools/qa-turn30-final-commission-recovery.out` |
| New UI smoke (shared invoices, reports, controls, methods) | **8/8** | `tools/qa-turn30-final-ui.out` |
| Existing Phase 1 accounting UI regression | **10/10** | `tools/qa-turn30-final-phase1-ui.out` |
| Trial balance journal control | 0 unbalanced journals; period debits = credits | `tools/qa-turn30-final-report-recon-current.out` |
| Sales/CRM & HR API smoke | Sales order creation and HR payslip creation/payment succeeded using their unchanged APIs | Sales bridge QA and HR/office QA |

> The new UI smoke includes the existing Sales/HR APIs only through their unchanged endpoints; no Sales/HR UI change was made.

---

## 4. Current Staging Reconciliation Control (Not Production)

The staging ledger contains legacy openings and QA fixtures. The reporting page intentionally exposes the unresolved differences rather than plugging them:

| Control | Current staging result |
|---|---|
| Opening trial balance | Debit 2,300,000 · Credit 0 · Difference 2,300,000 (unbalanced) |
| Balance sheet | Unbalanced because the opening balances are not fully offset in equity; requires opening migration approval |
| Wallet total | 11,307,500 |
| Journal-derived GL cash/bank/mobile total | 6,866,000 |
| Wallet vs journal-derived GL difference | 4,441,500 |
| Cached `LedgerAccount.balance` cash/bank/mobile total | 8,786,000 |
| Wallet vs cached GL difference | 2,521,500 |
| Cached-vs-journalised GL difference | 1,920,000 |
| Unbalanced posted journals | 0 |

These are exactly the items captured in the legacy reconciliation preview. The report page labels them as controls; it does not silently adjust them.

---

## 5. Production Chart of Accounts / Mapping Readiness

Staging mapping includes these roles:

`receivable`, `advances`, `payable`, `revenue`, `ticketRevenue`, `discount`, `taxPayable`, `directCost`, `commissionExpense`, `commissionPayable`, `commissionRecoveryReceivable`, `openingEquity`, `salesPaymentClearing`, `salaryExpense`, `salaryPayable`, `employeeAdvances`, `otherDeductionsPayable`, `officeExpense`, `deferredRevenue`.

Staging account mapping includes Cash in Hand, Bank Accounts, Mobile Banking, Accounts Receivable, Sales Payment Clearing, Employee Advances, Commission Recovery Receivable, Accounts Payable, Customer & Agent Advances, Deferred Revenue, Commission Payable, Tax Payable, Salary Payable, Other Deductions Payable, Opening Equity, Hajj & Umrah Revenue, Air Ticket Revenue, Sales Discounts, Direct Airline & Makkah Costs, Commission Expense, Salary & Payroll Expense and Office & Operating Expenses.

**Before production activation, the client must approve the production CoA and role mapping.** The production mapping must not be set to `enabled: true` until approved.

The current framework uses shared travel revenue/direct-cost ledgers with service attribution in journal metadata. Separate service-income ledgers (Hajj, Umrah, Visa, Medical, Other) and separate cost-category ledgers (airline, hotel, transportation, medical) remain a **configuration/business-policy choice**; the report already attributes service profit by purpose from journal metadata.

---

## 6. Environment Variable Checklist

| Variable | Requirement |
|---|---|
| `MONGODB_URI` | Production/selected environment URI; must point to the intended database. Never commit it. |
| `AUTH_SECRET` | Long random secret; must differ from staging. |
| `NODE_ENV` | `production` in deployment. |
| Deployment platform vars | Any platform-specific build/runtime variables already present in the production profile. |
| Secrets | Use the production secret store/CI variables; do not paste credentials into chat, repo or migration scripts. |

The staging run used no production credentials. The repository `README` documents `MONGODB_URI` and `AUTH_SECRET`; confirm the full production environment list with the hosting operator.

---

## 7. Backup and Rollback Plan

### Before any production migration
1. Obtain written change approval and a maintenance window.
2. Take a verified Atlas snapshot or `mongodump` backup of the production database.
3. Archive a copy outside the primary region/account and verify restore into an isolated test database.
4. Record the backup timestamp, collection counts and the pre-migration reconciliation snapshot.
5. Freeze financial writes (lock the period or place the application in maintenance mode).

### Rollback
- **Application rollback:** redeploy the previous application build; keep the mapping disabled until approved.
- **Data rollback:** if approved migration writes are found to be incorrect, restore the verified backup in coordination with the DBA/Atlas operator.
- **Journal-level rollback:** do not delete posted journals. Reverse the migrated journals using their posting keys and the authorized reversal endpoints; revalidate trial balance and wallet-vs-GL controls.
- **Subledger restoration:** restore affected invoice, AgentLedger, VendorBill, commission/recovery and legacy field values from the backup; preserve audit logs.

---

## 8. Deployment Checklist (Not Yet Executed)

- [ ] Written production activation approval.
- [ ] Production CoA and mapping approved and loaded in disabled/dry-run state first.
- [ ] Production backup verified and restore tested.
- [ ] Production legacy scan repeated (staging QA artifacts may not exist in production).
- [ ] Sales and HR module owner sign-off: interfaces unchanged.
- [ ] Production environment variables/secrets configured.
- [ ] Build, TypeScript and regression tests rerun on the release candidate.
- [ ] Current financial period and any prior periods reviewed for lock policy.
- [ ] Maintenance window/financial write freeze scheduled.
- [ ] Deployment and migration operator identified; rollback owner identified.
- [ ] Notifications and audit-log retention configured.

---

## 9. Post-Deployment Verification Checklist

- [ ] Trial Balance balances; opening balances reconcile to the approved opening migration.
- [ ] Balance Sheet balances after approved opening equity corrections.
- [ ] Wallet vs journal-derived GL difference is zero or explained by an approved reconciliation entry.
- [ ] AR/AP aging totals reconcile to source documents.
- [ ] Invoice/passenger/agent/vendor subledgers reconcile to control accounts.
- [ ] Cash Book, Bank Book and Mobile Banking GL balances match wallet ledgers.
- [ ] Every posted journal is balanced; no duplicate idempotency keys.
- [ ] No duplicate invoices/receipts after repeated/concurrent requests.
- [ ] Sales & CRM smoke and HR & Payroll smoke pass unchanged.
- [ ] Period lock prevents new postings into locked months and reopening works.
- [ ] Reports export/print correctly in English/branding.
- [ ] Audit logs capture completion, refunds, credit notes, commission recovery, payroll/office posting and period locks.
- [ ] Production recognition policy is the explicitly approved one; if `completion`, test one approved invoice and one completion record.

---

## 10. Outstanding Business Decisions Required Before Activation

1. **Legacy opening balances / balance sheet** — approve opening equity and account treatment to eliminate the staging opening trial-balance difference of BDT 2,300,000.
2. **Wallet vs GL reconciliation** — approve the per-account bank/cash reconciliation and correction basis (wallet vs journal-derived GL; cached-vs-journal difference must also be corrected or revalidated).
3. **Agent opening balances (BDT 444,000; 7 agents)** — classify each as agent owes or advance held.
4. **BDT 5,000 “managemnt” discount on SHU-INV-1008** — confirm authorization and whether to backfill the legacy invoice/receipt or reverse/collect it.
5. **BDT 990 orphan direct entries (10 entries, QA Purposes)** — validate or approve reversal; production must be rescanned independently.
6. **Legacy Medical Fee (BDT 51,999; 6 tasks)** — approve customer charge, vendor cost or pass-through.
7. **Recognition policy** — approve `invoice_issue` or `completion` mode; if completion, approve the deferred-revenue policy and completion workflow.
8. **Sales historical payment policy** — approve carrying existing Sales payments through the clearing account without new cash receipts.
9. **Payroll/office accounting policy** — approve gross salary accrual, employee advance recovery and office/trip expense classifications.
10. **Paid commission recovery policy** — approve the recovery-receivable treatment and whether offset against future payouts is also permitted.
11. **Shared-invoice credit notes** — approve a passenger-wise credit-note allocation model before enabling them (currently blocked to protect share balances).
12. **CoA granularity** — decide whether separate Hajj, Umrah, Visa, Medical, other income and airline/hotel/transportation/medical cost ledgers are required in production.
13. **Production activation** — explicit written approval, backup, window and operator.

---

## 11. Explicit Non-Claims

- The system is **not claimed 100% production-ready** because the controls above are still unbalanced and key business decisions are pending.
- No production migration, deployment, push or production data change has been executed.
- Staging contains QA-generated records and legacy artifacts; production figures must be independently scanned and approved.
