# ACCOUNTING FINANCIAL APPROVAL PACKAGE

Project: Shukran Hajj Umrah ERP  
Database audited: production `shukranhajj` (recalculated 2026-12-22)  
Status: **APPROVAL PENDING — no production financial corrections, mappings or accounting activation have been applied**

This package records the actual production findings, the root causes, the proposed treatments and the exact decisions required before production accounting can be activated. Technical authorization to deploy the application is not approval of these financial treatments.

## 0. Critical data-provenance finding

The production database currently contains demo/QA-seeded records, not a verified live accounting ledger:

| Collection | Total records | Demo-marked records |
|---|---:|---:|
| Travel invoices | 357 | 350 |
| Travel payments | 510 | 500 |
| Vendor bills | 301 | 300 |
| Expenses | 100 | 100 |
| Payslips | 81 | 60 |

Records carry notes/descriptions such as `[DEMO]`, `[SHUKRAN-DEMO]` and `QA Purposes`. The legacy amounts and source-data gaps in this package originate from these demo records. Before real production accounting can be activated, management must decide either to:

- provision/confirm a real production dataset and migrate genuine opening balances; or
- explicitly approve accounting activation on this dataset for demonstration/UAT/training only, with that limitation recorded.

This is a mandatory source-data decision. No demo record has been deleted or overwritten.

---

## 1. Actual production position (recalculated)

| Control | Actual production value |
|---|---:|
| Ledger accounts | 4 |
| `TravelAccountingConfig` | Absent / accounting disabled |
| Journal entries | 0 |
| Opening trial balance | Debit 2,300,000; credit 0; difference **2,300,000** |
| Wallet closing balances | **6,912,000** |
| Wallet source openings | **4,220,000** |
| GL opening balances (ledger fields) | 2,300,000 (500,000 + 1,800,000) |
| GL cached balances | 4,220,000 (650,000 + 3,570,000) |
| Wallet vs mapped GL | 6,912,000 if mapping remains absent; **4,612,000** if wallets are mapped to the current 2,300,000 openings |
| Wallet vs cached GL | **2,692,000** |
| Cached vs journal-derived GL | **1,920,000** |
| Balance sheet | Assets 2,300,000; liabilities 0; equity 0; imbalance **2,300,000** |
| Customer invoices | 357 non-void; total 72,647,500; paid 43,553,749; outstanding 29,093,751 |
| Customer payments | 510; total 43,553,749 |
| Vendor bills | 301; total cost 21,456,475; paid 16,761,665; outstanding 4,694,810 |
| Vendor payments | 204; total 16,761,665 |
| Travel receipts/refunds/credit notes/commissions | 0 / 0 / 0 / 0 |
| Inventory of legacy issues | Agent openings 444,000; discount 5,000; orphans 990; medical fees 51,999 |

The historical report's 4,441,500 wallet/GL difference was a staging figure. It is not the current production difference; the production discrepancy must be recalculated as above.

## 2. Root causes

### 2.1 Opening trial balance / balance sheet (2,300,000)

- Production has only two asset opening accounts: 1001 Cash 500,000 and 1002 Bank 1,800,000. There is no credit-side opening equity, liability, capital or retained-earnings record.
- The ledger cached balances were seeded from wallet source openings total 4,220,000. They do not equal the openingBalance fields (2,300,000); cached-vs-journal difference is 1,920,000.
- Therefore the opening trial balance and balance sheet cannot balance until the source opening balances and their counterpart are approved.

### 2.2 Wallet vs GL

- No accounting configuration or wallet-to-ledger mappings exist in production.
- No journals exist for 510 customer payments, 204 vendor payments, 357 invoices, 301 vendor bills, office expenses or payroll.
- The wallet accounts and payment source records do not currently agree even after the opening date (2026-12-05):

| Post-opening source activity | Source records | Amount | Wallet ledger coverage | Missing wallet coverage |
|---|---:|---:|---:|---:|
| Customer payments | 51 | 5,858,004 | 10 entries / 2,724,000 | **3,134,004** |
| Vendor payments | 22 | 1,113,380 | 4 entries / 32,000 | **1,081,380** |
| Post-opening expenses | 2 | 8,800 | 0 | **8,800** (if paid from travel wallets) |

- Pre-opening customer payments total 37,695,745 and pre-opening vendor payments total 15,648,285. After those two travel-wallet flows the implied net is 22,047,460, versus recorded opening cash/bank of 4,220,000. Office expenses and payroll were not included in this calculation because they are not recorded in the travel wallet ledger.
- This 17,827,460 unexplained opening difference cannot be resolved from the current database without cash/bank statements, capital records, owner drawings or other source evidence. Treating it as opening equity without evidence would be an unsupported balancing entry and is not proposed.

## 3. Required source data before activation

The following must be supplied/confirmed by authorized management/accounting:

0. Confirm whether the production database (containing majorities of `[DEMO]` and `QA Purposes` records) is to be treated as real accounting data, replaced with a verified live dataset, or explicitly approved for UAT/training only.
1. Verified cash count, bank statements and mobile-banking statements as of an approved cut-over date.
2. Opening accounts receivable and payable aging by customer/agent/vendor as of that date, and confirmation of whether the stored subledger balances are complete.
3. Customer and agent advances, vendor advances, commission payable, salary payable, employee advances and other liabilities as of that date.
4. Owner capital, retained earnings, owner drawings and any other equity movements not represented in the travel wallet records.
5. Whether the recorded wallet opening balances (Cash 650,000; DBBL 1,120,000; Islami Bank 2,450,000) are approved authoritative openings.
6. Whether the missing post-opening wallet movements (customer receipts 3,134,004; vendor payments 1,081,380; expenses 8,800) should be rebuilt from source payment records or replaced with verified bank/cash balances.
7. The approved cut-over date and whether pre-opening invoices/payments are to be represented by opening AR/AP or reconstructed transaction-by-transaction.

## 4. Proposed cut-over option (recommended only if the data in section 3 is confirmed)

### Option A — Approved cut-over + post-opening backfill

1. Create the complete COA and approved mapping.
2. Set opening balances as of the approved cut-over date from verified source records (illustrative at 2026-12-05 using currently stored subledger data):

   - Debit Cash 650,000 / Bank 3,570,000 (recorded wallet openings)
   - Debit Accounts Receivable 29,071,751 (pre-opening invoice outstanding)
   - Debit Agent opening receivables 444,000 **only if management approves the agent classification**
   - Credit Accounts Payable 4,686,510 (pre-opening vendor bill outstanding)
   - Credit Opening Equity for the residual

   The residual must be supported by management-approved capital/retained-earnings evidence. The system must not silently plug it.

3. Rebuild/repair missing post-opening wallet movements from approved source records or replace the wallet balances with approved statements.
4. Backfill post-opening invoices, collections, vendor bills, vendor payments, expenses, payroll and other approved source transactions.
5. Use the approved revenue-recognition policy per service.

### Option B — Full historical reconstruction

Replay all 357 invoices, 510 payments, 301 vendor bills, 204 vendor payments, 878 agent ledger entries, 100 expenses and 81 payslips into GL, with approved wallet/upstream opening and capital records. This requires the same source evidence in section 3 and a business-approved treatment for missing wallet movements.

**Neither option is applied.** Production remains inactive and no journals have been written.

## 5. Proposed Chart of Accounts and mapping

### 5.1 Existing template

- Existing production accounts preserved: 1001 Cash in Hand, 1002 Bank Accounts, 4001 Hajj & Umrah Revenue, 5001 Direct Airline & Makkah Costs.
- Template accounts missing in production: **39**.
- The current 41-account template does not include all accounts required by the master prompt. The following additional accounts are recommended for approval:

| Code | Name | Type | Purpose |
|---|---|---|---|
| 1004 | Payment Clearing | asset | Card/online/mobile receipts held in clearing |
| 1230 | Sales Payment Clearing | asset | Sales Bridge historical payment clearing |
| 2300 | Tax Payable | liability | VAT/tax collected but not remitted |
| 4080 | Discounts & Allowances | income (contra-revenue) | Separately recorded customer discounts |

If approved, production would have 4 existing accounts + 39 template accounts + 4 additional accounts = **47 ledger accounts**.

### 5.2 Proposed mapping — existing roles

| Role | Proposed account |
|---|---|
| receivable | 1200 Customer Receivables |
| advances | 2100 Customer Advances |
| payable | 2000 Vendor Payables |
| revenue | 4001 Hajj & Umrah Revenue |
| ticketRevenue | 4040 Ticketing Income |
| discount | 4080 Discounts & Allowances |
| taxPayable | 2300 Tax Payable |
| directCost | 5001 Direct Airline & Makkah Costs |
| commissionExpense | 5060 Agent Commission |
| commissionPayable | 2200 Commission Payables |
| commissionRecoveryReceivable | 1500 Commission Recovery Receivables |
| openingEquity | 3000 Opening Equity |
| salesPaymentClearing | 1230 Sales Payment Clearing |
| salaryExpense | 5200 Employee Salary |
| salaryPayable | 2400 Salary Payables |
| employeeAdvances | 1400 Employee Advances |
| otherDeductionsPayable | 2600 Other Payables |
| officeExpense | 5340 Administrative Expenses |
| deferredRevenue | 2150 Deferred Revenue |

Wallet mapping proposal:

- Cash in Hand wallet → ledger 1001
- Dutch-Bangla Bank wallet → ledger 1002
- Islami Bank wallet (inactive) → ledger 1002 or exclude after approval

Service-specific revenue/cost roles remain a follow-up implementation after the above baseline mapping is activated. The 4020/4030/4040/4050/4060/4070/4090 and 5010–5070 accounts are created so that service-specific mapping can be enabled without another COA change.

## 6. Legacy approvals

| Item | Proposed treatment | Approval requirement |
|---|---|---|
| Agent openings 444,000 (7 agents) | Agent receivable (agent owes) for each positive balance, with per-agent confirmation | Management approval of each agent's classification and evidence |
| SHU-INV-1008 discount 5,000 | Confirm management authorization (recorded as applied by Monjurul Azom Anik on 2026-12-14, reason "managemnt"); backfill the invoice at gross revenue 185,000 and discount 5,000 | Confirm authorization; no separate fabricated discount entry |
| Orphan entries 990 (10) | These reference missing invoices and are annotated "QA Purposes". Recommend approved reversal of the agent-ledger entries and no GL posting, preserving audit history | Management approval to reverse as test/QA artifacts |
| Medical fees 51,999 (6 tasks) | Requires passenger-level evidence: medical service revenue if billed to customer, vendor direct cost if supplier-invoiced, or pass-through if collected/applied | Source invoices/vendor bills and classification approval |

The 444,000 agent opening and 990 orphan difference together explain the agent-ledger vs invoice subledger difference:
- Agent ledger bills 72,653,490 less payments 43,553,749 less adjustments 5,000 = 29,094,741.
- Invoice outstanding is 29,093,751.
- Difference: **990** (orphan entries).
- Agent opening balances 444,000 are additional and have not yet been included in the GL control accounts.

## 7. Proposed policy configuration

| Policy | Proposal | Impact |
|---|---|---|
| Recognition: Hajj | invoice_issue | Immediate recognition as currently invoiced |
| Recognition: Umrah | invoice_issue | Immediate recognition as currently invoiced |
| Recognition: Visa | invoice_issue | Immediate recognition |
| Recognition: Flight Ticketing | invoice_issue | Immediate recognition |
| Recognition: Medical | invoice_issue | Immediate recognition |
| Recognition: Visit Visa | invoice_issue | Immediate recognition |
| Recognition: Other | invoice_issue | Immediate recognition |
| Customer advances / deferred revenue | retain current supported behavior; only defer if a service is explicitly switched to completion and approved | Completion mode requires approval and completion evidence |
| Future commission offset | keep disabled initially; paid-commission recovery continues through the existing recovery receivable workflow | No commissions currently exist in production |
| Shared credit tax adjustment | no tax adjustment initially; production invoices have zero tax and no credit notes exist | Revisit when tax is configured |

Per-service completion recognition must not be activated without the required approval and service-completion evidence. The settings interface may be implemented, but policy activation remains controlled.

## 8. Consolidated approval request

One consolidated approval is requested for the following recommended set:

**A.** Approve the production COA proposal: 39 missing template accounts + 4 requested additional accounts, preserving all 4 existing accounts.  
**B.** Approve the baseline role and wallet mapping in section 5.  
**C.** Approve Option A cut-over (or Option B full historical reconstruction) and provide/approve the source-data package in section 3.  
**D.** Approve the legacy treatments in section 6, including agent classifications, discount authorization, orphan reversal and medical fee classification.  
**E.** Approve the policy defaults in section 7 (all services invoice_issue initially).  

After written approval, the system will:
1. create the COA and wallets/mappings;
2. import/record approved opening balances;
3. apply approved source-data and legacy corrections;
4. run reconciliation and full regression/UI tests;
5. enable production accounting only after the controls show zero unresolved mandatory differences or an explicitly approved exception;
6. deploy and verify the production site.

## 9. Current safety position

- Production backup: verified 82 collections / 6,766 objects; full restore test passed with 0 mismatches.
- No production journals, ledger account openings, invoice/payment updates, legacy corrections, mappings or activation have been applied.
- Production code deployment remains live at the existing release; application code is unchanged by this audit.
- The activation gate is deliberately held until the approvals and source data above are recorded.
