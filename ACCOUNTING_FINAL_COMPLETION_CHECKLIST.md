# ACCOUNTING FINAL COMPLETION CHECKLIST

Project: Shukran Hajj Umrah ERP  
Started: 2026-12-22  
Owner: Accounting Systems / Engineering  
Production DB: `shukranhajj`  
Production URL: `https://shukranhajjumrah-erp-combd.vercel.app`

Status legend: `NOT STARTED` | `IN PROGRESS` | `IMPLEMENTED` | `TESTED` | `VERIFIED` | `BLOCKED — FINANCIAL APPROVAL` | `BLOCKED — SOURCE DATA REQUIRED`

## A. Production audit — recalculated from actual current database

| Item | Actual production finding | Status |
|---|---|---|
| Ledger accounts | 4 (`1001` Cash 500,000; `1002` Bank 1,800,000; `4001` Revenue 0; `5001` Direct cost 0) | VERIFIED |
| Accounting mapping | `TravelAccountingConfig` absent; accounting disabled | VERIFIED |
| Journal entries | 0; no historical GL journals | VERIFIED |
| Wallets | Cash 2,054,000; DBBL 2,407,500; Islami Bank 2,450,500 (inactive); total 6,912,000 | VERIFIED |
| Wallet openings | Total 4,220,000 (650,000 + 1,120,000 + 2,450,000) | VERIFIED |
| Ledger cached balances | 650,000 + 3,570,000 = 4,220,000; not equal to `openingBalance` fields | VERIFIED |
| Opening trial balance | Debit 2,300,000; credit 0; imbalance 2,300,000 | VERIFIED |
| Wallet vs journal-derived GL | Mapping absent: report difference 6,912,000. If wallets are mapped to 1001/1002, GL opening 2,300,000 vs wallet 6,912,000 = 4,612,000. Wallet vs cached ledger balance = 2,692,000. | VERIFIED |
| Balance sheet | Assets 2,300,000; liabilities 0; equity 0; imbalance 2,300,000 | VERIFIED |
| Customer invoices | 357 non-void; total 72,647,500; paid 43,553,749; outstanding 29,093,751 | VERIFIED |
| Travel payments | 510 records | VERIFIED |
| Vendor bills | 301; AP subledger total 4,694,810 | VERIFIED |
| Vendor payments | 204 records | VERIFIED |
| Travel receipts / refunds / credit notes / commissions | 0 / 0 / 0 / 0 | VERIFIED |
| Agent ledger entries | 878 | VERIFIED |
| Medical unlinked fees | 6 tasks; 51,999 | VERIFIED |
| Production legacy agent openings | 7 agents; 444,000 | VERIFIED |

### Root causes identified

1. The production GL seed contains only two asset opening accounts (`1001` = 500,000; `1002` = 1,800,000) and no offsetting equity/liability opening accounts, causing the 2,300,000 opening imbalance and balance-sheet imbalance.
2. Production has no accounting configuration or wallet-to-ledger mappings, so the report shows the entire wallet balance as unmatched against GL.
3. Wallet source openings total 4,220,000, while ledger `openingBalance` fields total 2,300,000 and ledger cached balances total 4,220,000. The difference is 1,920,000 between cached and journal-derived GL.
4. No historical journals exist for 357 invoices, 510 payments, 301 vendor bills, 204 vendor payments, 878 agent ledger movements, office expenses or payroll; accounting has never been activated in production.
5. The 7 agent openings, 5,000 discount, 990 orphan entries and 51,999 medical fees are pre-existing production records (the legacy preview matches production exactly); they require classification/approval before posting.
6. Post-opening source/wallet coverage mismatch (after the 2026-12-05 wallet-opening date): 51 customer payments totaling 5,858,004 have only 10 wallet entries totaling 2,724,000, leaving 3,134,004 unrecorded in wallets; 22 vendor payments totaling 1,113,380 have only 4 wallet entries totaling 32,000, leaving 1,081,380 unrecorded. Two post-opening expenses (8,800) also have no wallet entries.
7. Pre-opening travel wallet flows imply 22,047,460 net (customer payments 37,695,745 less vendor payments 15,648,285), but recorded wallet openings total only 4,220,000. The 17,827,460 gap has no cash/bank/capital/drawings evidence in the production database.
8. The 41-account template itself lacks Tax Payable, Sales Payment Clearing, Payment Clearing and Discounts & Allowances accounts required by the master prompt. The approval package recommends four additional accounts, bringing the proposed production ledger count to 47 (4 existing + 39 template missing + 4 new).
9. **Critically, the production database is predominantly demo/QA-seeded:** 350/357 travel invoices, 500/510 payments, 300/301 vendor bills, 100/100 expenses and 60/81 payslips are demo-marked (`[DEMO]`, `[SHUKRAN-DEMO]`, `QA Purposes`). The historical balances and gaps originate from this demo data. Management must confirm data provenance before any real production activation.

## B. Chart of Accounts and mapping

| Requirement | Status | Evidence / blocker |
|---|---|---|
| Default 41-account COA structure | VERIFIED | Template exists; 28 missing accounts created in staging |
| Production 39 missing accounts | BLOCKED — FINANCIAL APPROVAL | Read-only dry-run: 41 template entries, 4 existing, 2 matched, 39 missing; no production write |
| Idempotent COA setup | IMPLEMENTED | `tools/setup-chart-of-accounts.mjs`, guarded for staging |
| Production mapping / activation | BLOCKED — FINANCIAL APPROVAL | No `TravelAccountingConfig`; must be approved and applied |
| Service-specific revenue/cost role mapping | IN PROGRESS | Per-service recognition settings implemented; service-specific revenue/cost GL role routing still pending |
| Protected system accounts and hierarchy validation | TESTED | Chart of Accounts QA 14/14 |
| Per-service revenue recognition configuration | TESTED | `/travel/accounting-settings`; API GET/PUT; per-service Hajj completion vs Umrah invoice-issue smoke passed; legacy global completion regression 6/6 passed |

## C. Reconciliation and financial statements

| Requirement | Current actual | Target | Status |
|---|---:|---:|---|
| Opening trial balance imbalance | 2,300,000 | 0 | BLOCKED — FINANCIAL APPROVAL |
| Wallet vs journal-derived GL | 6,912,000 (no mapping); 4,612,000 if mapped to current openings | 0 | BLOCKED — FINANCIAL APPROVAL |
| Wallet vs cached ledger balance | 2,692,000 | 0 | BLOCKED — FINANCIAL APPROVAL |
| Balance sheet imbalance | 2,300,000 | 0 | BLOCKED — FINANCIAL APPROVAL |
| Unbalanced journals | 0 | 0 | VERIFIED |
| Historical transaction backfill | 0 journals for 357/510/301/204/878 source records | Complete or approved opening cut-over | NOT STARTED |
| Reports | Financial report APIs exist | All required reports | IN PROGRESS |
| Accounting Readiness Center | IMPLEMENTED / TESTED | `/travel/accounting-readiness`; live readiness, blockers, policy gaps, consolidated package UI |
| Consolidated Financial Approval Package | IMPLEMENTED / TESTED | Package generation + item decision APIs; maker-checker tested on staging; approval never posts journals |

## D. Legacy items

| Item | Production amount | Root cause / evidence | Proposed treatment | Status |
|---|---:|---|---|---|
| Agent openings (7) | 444,000 | No `openingBalanceType`; positive floats; system default semantics is agent owes | Agent receivable, subject to per-agent verification | BLOCKED — FINANCIAL APPROVAL |
| SHU-INV-1008 discount | 5,000 | Applied 2026-12-14 by "Monjurul Azom Anik", reason "managemnt"; invoice paid 180,000; no GL journals | Backfill invoice/collection with discount; confirm authorization | BLOCKED — FINANCIAL APPROVAL |
| Orphan direct entries (10) | 990 | Entries reference missing invoices; notes literally say "QA Purposes"; no journals | Approved reversal or evidence-based reconstruction | BLOCKED — FINANCIAL APPROVAL |
| Legacy medical fees (6) | 51,999 | Unlinked medical tasks; notes include "[DEMO]"; vendor IDs exist for some | Recommended vendor direct cost / pass-through or customer revenue based on evidence | BLOCKED — FINANCIAL APPROVAL |

## E. Policies and features

| Feature | Status |
|---|---|
| Per-service revenue recognition (Hajj, Umrah, Visa, Ticket, Medical, Visit Visa, other) | TESTED / per-service UI and API implemented |
| Customer advances and deferred revenue | TESTED (existing completion mode) |
| Commission accrual, payable, recovery, paid recovery | TESTED |
| Future commission offset | BLOCKED — POLICY APPROVAL / NOT IMPLEMENTED |
| Shared credit tax policy | BLOCKED — POLICY APPROVAL / NOT IMPLEMENTED |
| Manual journal approval workflow | NOT STARTED |
| Receipt/payment/contra vouchers | Generic journal + customer/supplier payment pages exist; approval controls pending |
| Cash book / bank book / mobile ledger | Existing reports/APIs; verify completeness |
| Opening balance file upload UI | NOT STARTED |
| Financial approval workflows (manual journals, refunds, discounts) | PARTIAL |
| Accounting Settings & Policy Management UI | IMPLEMENTED / TESTED |

## F. Security and controls

| Control | Status |
|---|---|
| Maker-checker: opening balances, legacy, reconciliation snapshots, cost estimates | TESTED |
| Maker-checker: manual journals, refunds, discounts | NOT STARTED |
| Period lock integration for manual journals | NOT STARTED |
| Journal idempotency / duplicate prevention | PARTIAL |
| Atomic posting and revert authorization | PARTIAL |
| Audit logs | TESTED (existing) |
| Protected system accounts | TESTED |
| API authorization | EXISTING + verify |

## G. Testing and deployment

| Item | Status |
|---|---|
| TypeScript | VERIFIED |
| Targeted lint | VERIFIED |
| Build | VERIFIED |
| Accounting regression 35/35 | VERIFIED |
| Per-service recognition smoke (Hajj completion / Umrah invoice issue) | VERIFIED |
| Global completion recognition + period lock | VERIFIED 6/6 |
| Readiness API/UI and approval maker-checker | VERIFIED (staging) |
| Accounting Settings UI/API | VERIFIED (staging) |
| Sales bridge, payments, shared invoices, HR, recognition, commission tests | VERIFIED from previous implementation |
| Production backup 82 collections / 6,766 objects; restore 0 mismatches | VERIFIED |
| Production COA dry-run | VERIFIED |
| Production deployment (code) | VERIFIED |
| Production accounting activation | BLOCKED — FINANCIAL APPROVAL |
| Final production E2E after activation | NOT STARTED |

## H. Approval gate

Consolidated package document: `docs/ACCOUNTING_FINANCIAL_APPROVAL_PACKAGE.md`.

Production accounting activation MUST NOT proceed until authorized users approve, in writing, the consolidated approval package containing:

- confirmation that the production dataset is genuine or explicit UAT/training-only approval for the demo-seeded dataset;

- the 39 missing COA accounts and mapping;
- the wallet account mapping and opening balance treatment;
- the treatment of the 2,300,000 opening difference;
- the wallet/GL reconciliation approach and historical backfill vs cut-over;
- all four legacy item classes;
- per-service recognition modes, commission offset and shared-credit tax policies.

Technical authorization to develop/deploy is not financial approval for these accounting treatments.

## I. Continuation instructions

1. Finish the Accounting Settings/Policy Management UI and per-service recognition mapping.
2. Implement manual journal approval, idempotency and period-lock controls.
3. Implement the Accounting Readiness Center and Consolidated Financial Approval Package, backed by live production checks and explicit approval records.
4. Prepare exact production migration scripts (COA/backfill/opening) with dry-run and rollback; do not apply before approvals.
5. After written approvals are recorded, execute approved production migrations, activate mappings, run post-activation reconciliation and tests.
6. Commit, push, deploy to Vercel production, and re-run live production verification.
