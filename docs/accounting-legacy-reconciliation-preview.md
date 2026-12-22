# Shukran Hajj ERP — Legacy Reconciliation Preview (Dry Run)

Generated: 2026-12-22T11:14:19.408Z
Database: **shukranhajj_p1_staging** (staging only). **No writes performed. Production untouched.**

> This preview is designed for explicit business approval. It does not classify unmatched balances, write off balances, or post journals. Migration scripts remain dry-run only until approved.

## Summary
- legacyAgentOpeningTotal: BDT 444,000.00
- legacyAgentCount: BDT 7.00
- legacyInvoiceDiscount: BDT 5,000.00
- orphanDirectEntryTotal: BDT 990.00
- orphanDirectEntryCount: BDT 10.00
- walletTotal: BDT 12,395,500.00
- glCashTotal: BDT 7,954,000.00
- glCashCachedTotal: BDT 9,874,000.00
- walletGlDifference: BDT 4,441,500.00
- cachedWalletGlDifference: BDT 2,521,500.00
- cachedVsDerivedGlDifference: BDT 1,920,000.00
- medicalFeeTotal: BDT 51,999.00
- medicalTaskCount: BDT 6.00

## Legacy agent opening balances — BDT 444,000

- **Discrepancy:** 7 active legacy agents carry opening balances totaling BDT 444,000.00 with no openingBalanceType / openingBalanceDate. The classification (agent owes vs advance held) is unapproved.
- **Required approval:** Per-agent classification and support (agent owes vs advance held).
- **Current accounting impact:** agentLedgerOpeningEntries: BDT 0.00; glEffect: "No GL journal or mapping exists for these opening balances; the current ledger subledger is not reconciled to the GL opening position."

**Original records:**
```json
[
  {
    "id": "6b1d9a8eba0bdfb0c56abe0e",
    "agentCode": "AGT-0102",
    "name": "Shahinur Akter",
    "openingBalance": 59000,
    "openingBalanceType": null,
    "openingBalanceDate": null,
    "openingBalanceRef": ""
  },
  {
    "id": "6b1defea529bf7d95ecf12b3",
    "agentCode": "AGT-0103",
    "name": "Shariful Chandina",
    "openingBalance": 10000,
    "openingBalanceType": null,
    "openingBalanceDate": null,
    "openingBalanceRef": ""
  },
  {
    "id": "6b13c5812187f532213efa58",
    "agentCode": "AGT-D-001",
    "name": "Dhaka Gulshan Hajj Associates",
    "openingBalance": 25000,
    "openingBalanceType": null,
    "openingBalanceDate": null,
    "openingBalanceRef": ""
  },
  {
    "id": "6b13c5812187f532213efa59",
    "agentCode": "AGT-D-002",
    "name": "Paltan Baitullah Travels",
    "openingBalance": 50000,
    "openingBalanceType": null,
    "openingBalanceDate": null,
    "openingBalanceRef": ""
  },
  {
    "id": "6b13c5812187f532213efa5a",
    "agentCode": "AGT-D-003",
    "name": "Uttara Safa Marwa Overseas",
    "openingBalance": 75000,
    "openingBalanceType": null,
    "openingBalanceDate": null,
    "openingBalanceRef": ""
  },
  {
    "id": "6b13c5812187f532213efa5b",
    "agentCode": "AGT-D-004",
    "name": "Mirpur Al-Harmain Agency",
    "openingBalance": 100000,
    "openingBalanceType": null,
    "openingBalanceDate": null,
    "openingBalanceRef": ""
  },
  {
    "id": "6b13c5812187f532213efa5c",
    "agentCode": "AGT-D-005",
    "name": "Chattogram Agrabad Umrah Desk",
    "openingBalance": 125000,
    "openingBalanceType": null,
    "openingBalanceDate": null,
    "openingBalanceRef": ""
  }
]
```
**Proposed correction options (dry-run, not posted):**
- **Option A:** Agent owes (receivable): Dr AR / Cr Opening Balance Equity
  - Required approval: business approves that each listed agent owes the opening balance; obtain supporting statements
  - Before/after: {"account1200":{"before":3476000,"after":3920000},"account3000":{"before":2800,"after":-441200},"account2100":{"before":-9800,"after":-9800}}
  - Dry-run validation: {"debit":444000,"credit":444000,"balanced":true}
- **Option B:** Advance held (liability): Dr Opening Balance Equity / Cr Customer & Agent Advances
  - Required approval: business approves that each listed opening balance is an advance held on behalf of the agent
  - Before/after: {"account1200":{"before":3476000,"after":3476000},"account3000":{"before":2800,"after":446800},"account2100":{"before":-9800,"after":-453800}}
  - Dry-run validation: {"debit":444000,"credit":444000,"balanced":true}

**Rollback:** No changes have been made. If an approved migration is later executed, reverse the migration journal(s) by postingKey and restore the prior AgentLedger opening records from backup; do not delete history.

## Legacy BDT 5,000 'managemnt' discount — SHU-INV-1008 / AGT-D-002

- **Discrepancy:** The invoice carries a BDT 5,000 discount with reason 'managemnt' applied by a named user. It has no GL journal because the legacy invoice/receipt was never backfilled into the accounting mapping. Approval intent and full legacy invoice/receipt treatment are not documented.
- **Required approval:** Written confirmation whether 'managemnt' was an authorized discount; Finance approval for any legacy backfill/wallet treatment.
- **Current accounting impact:** journalsForInvoice: BDT 0.00; agentLedgerNet: BDT 0.00; glEffect: "No GL journals exist for this legacy invoice/receipt; the BDT 5,000 discount is visible only in the invoice and AgentLedger adjustment."

**Original records:**
```json
{
  "invoiceId": "6b20141fca6ad4dcfef22efc",
  "invoiceNo": "SHU-INV-1008",
  "passengerId": "6b1d415626567990199141f8",
  "agentId": "6b13c5812187f532213efa59",
  "subtotal": 185000,
  "discount": 5000,
  "totalAmount": 180000,
  "paidAmount": 180000,
  "outstandingAmount": 0,
  "status": "paid",
  "discountHistory": [
    {
      "type": "fixed",
      "value": 5000,
      "amount": 5000,
      "reason": "managemnt",
      "appliedBy": "6b1fe229e34af64df89aa4e5",
      "appliedByName": "Monjurul Azom Anik",
      "appliedAt": "2026-12-14T00:00:00.000Z"
    }
  ],
  "notes": "Auto-generated for Umrah group UMR-2027-RAHMAT-01 (Rahmat Ramadan Umrah Batch 01)",
  "ledgerEntries": [
    {
      "type": "bill",
      "debit": 185000,
      "credit": 0,
      "referenceNo": "SHU-INV-1008"
    },
    {
      "type": "payment",
      "debit": 0,
      "credit": 180000,
      "referenceNo": "SHU-RCP-0023"
    },
    {
      "type": "adjustment",
      "debit": 0,
      "credit": 5000,
      "referenceNo": "SHU-RCP-0023"
    }
  ]
}
```
**Proposed correction options (dry-run, not posted):**
- **Option A_BACKFILL:** Approve the BDT 5,000 'managemnt' adjustment as an authorized historical discount and include it in the legacy invoice/receipt backfill
  - Required approval: management approves the historical discount, and Finance approves the legacy invoice/receipt backfill and wallet mapping
  - Before/after: {"revenue4001":{"before":-5856000,"after":-6041000},"discount4900":{"before":145000,"after":150000},"receivable1200":{"before":3476000,"after":3476000}}
  - Dry-run validation: {"debit":365000,"credit":365000,"balanced":true}
- **Option B_REVERSE:** Reverse the unapproved BDT 5,000 discount in the AgentLedger (restore 5,000 due) and collect/recover from the agent; no GL discount is recognized.
  - Required approval: management confirms the discount was not authorized and authorizes collection
  - Before/after: {"invoiceOutstanding":{"before":0,"after":5000},"agentLedgerNet":{"before":0,"after":5000}}
  - Dry-run validation: {"debit":0,"credit":0,"balanced":true}

**Rollback:** Dry-run only; no writes. If later executed, reverse the backfill journals by their posting keys and restore the invoice/AgentLedger records from a pre-migration backup. Never delete the discountHistory audit.

## Legacy BDT 990 orphan direct entries

- **Discrepancy:** 10 direct-passenger bill entries totaling BDT 990.00 reference invoices that no longer exist. They are audit-test artifacts in the current staging data; production must be scanned separately before any correction.
- **Required approval:** Validation of each orphan entry; no arbitrary write-off.
- **Current accounting impact:** agentLedgerDirectReceivable: BDT 990.00; glEffect: "No GL journal impact was found; these entries exist only in the AgentLedger as bill debits pointing to missing invoices."

**Original records:**
```json
[
  {
    "id": "6b22d40ae5f351a68bab4be8",
    "invoiceId": "6b22d40ae5f351a68bab4be7",
    "referenceNo": "SHU-INV-1013",
    "passengerId": "6b1fe34ea590471515f981c2",
    "entryType": "bill",
    "debit": 100,
    "credit": 0,
    "note": "QA Purposes 4604714 invoice for MOHAMMAD SHARIFUL ISLAM",
    "entryDate": "2026-12-16T18:10:18.181Z"
  },
  {
    "id": "6b22d40de5f351a68bab4c2f",
    "invoiceId": "6b22d40de5f351a68bab4c2e",
    "referenceNo": "SHU-INV-1014",
    "passengerId": "6b1fe34ea590471515f981c2",
    "entryType": "bill",
    "debit": 100,
    "credit": 0,
    "note": "QA Purposes 4604714 Updated invoice for MOHAMMAD SHARIFUL ISLAM",
    "entryDate": "2026-12-16T18:10:21.135Z"
  },
  {
    "id": "6b22d436e5f351a68bab4c87",
    "invoiceId": "6b22d436e5f351a68bab4c86",
    "referenceNo": "SHU-INV-1015",
    "passengerId": "6b1fe34ea590471515f981c2",
    "entryType": "bill",
    "debit": 100,
    "credit": 0,
    "note": "QA Purposes 4650062 invoice for MOHAMMAD SHARIFUL ISLAM",
    "entryDate": "2026-12-16T18:11:02.225Z"
  },
  {
    "id": "6b22d439e5f351a68bab4cce",
    "invoiceId": "6b22d439e5f351a68bab4ccd",
    "referenceNo": "SHU-INV-1016",
    "passengerId": "6b1fe34ea590471515f981c2",
    "entryType": "bill",
    "debit": 100,
    "credit": 0,
    "note": "QA Purposes 4650062 Updated invoice for MOHAMMAD SHARIFUL ISLAM",
    "entryDate": "2026-12-16T18:11:05.035Z"
  },
  {
    "id": "6b22d5c2e5f351a68bab4d52",
    "invoiceId": "6b22d5c2e5f351a68bab4d51",
    "referenceNo": "SHU-INV-1017",
    "passengerId": "6b1fe34ea590471515f981c2",
    "entryType": "bill",
    "debit": 100,
    "credit": 0,
    "note": "QA Purposes 5045965 invoice for MOHAMMAD SHARIFUL ISLAM",
    "entryDate": "2026-12-16T18:17:38.646Z"
  },
  {
    "id": "6b22d5c5e5f351a68bab4d99",
    "invoiceId": "6b22d5c5e5f351a68bab4d98",
    "referenceNo": "SHU-INV-1018",
    "passengerId": "6b1fe34ea590471515f981c2",
    "entryType": "bill",
    "debit": 100,
    "credit": 0,
    "note": "QA Purposes 5045965 Updated invoice for MOHAMMAD SHARIFUL ISLAM",
    "entryDate": "2026-12-16T18:17:41.755Z"
  },
  {
    "id": "6b22d982e5f351a68bab4fea",
    "invoiceId": "6b22d982e5f351a68bab4fe9",
    "referenceNo": "SHU-INV-1019",
    "passengerId": "6b1fe34ea590471515f981c2",
    "entryType": "bill",
    "debit": 100,
    "credit": 0,
    "note": "QA Purposes 6003860 invoice for MOHAMMAD SHARIFUL ISLAM",
    "entryDate": "2026-12-16T18:33:38.073Z"
  },
  {
    "id": "6b22d984e5f351a68bab5031",
    "invoiceId": "6b22d984e5f351a68bab5030",
    "referenceNo": "SHU-INV-1020",
    "passengerId": "6b1fe34ea590471515f981c2",
    "entryType": "bill",
    "debit": 95,
    "credit": 0,
    "note": "QA Purposes 6003860 Updated invoice for MOHAMMAD SHARIFUL ISLAM",
    "entryDate": "2026-12-16T18:33:40.835Z"
  },
  {
    "id": "6b22de9696e496112d8d1b6f",
    "invoiceId": "6b22de9696e496112d8d1b6e",
    "referenceNo": "SHU-INV-1021",
    "passengerId": "6b1fe34ea590471515f981c2",
    "entryType": "bill",
    "debit": 100,
    "credit": 0,
    "note": "QA Purposes 7305836 invoice for MOHAMMAD SHARIFUL ISLAM",
    "entryDate": "2026-12-16T18:55:18.145Z"
  },
  {
    "id": "6b22de9996e496112d8d1bb6",
    "invoiceId": "6b22de9996e496112d8d1bb5",
    "referenceNo": "SHU-INV-1022",
    "passengerId": "6b1fe34ea590471515f981c2",
    "entryType": "bill",
    "debit": 95,
    "credit": 0,
    "note": "QA Purposes 7305836 Updated invoice for MOHAMMAD SHARIFUL ISLAM",
    "entryDate": "2026-12-16T18:55:21.222Z"
  }
]
```
**Proposed correction options (dry-run, not posted):**
- **Option A_VALIDATE:** Validate the ten referenced services; if genuine, restore/reconstruct the linked invoices and post the corresponding revenue/receivable in GL.
  - Required approval: business validates each service and supplies invoice data
  - Before/after: {"agentLedgerDirectReceivable":{"before":990,"after":990},"note":"No automatic correction proposed without evidence."}
  - Dry-run validation: {"debit":0,"credit":0,"balanced":true}
- **Option B_REVERSE:** If invalid/QA artifacts, reverse the ten bill entries with explicit approval; do not delete them. No GL posting is needed because no GL journals exist.
  - Required approval: Finance/management approval to reverse the orphan subledger entries
  - Before/after: {"agentLedgerDirectReceivable":{"before":990,"after":0}}
  - Dry-run validation: {"debit":0,"credit":990,"balanced":false}

**Rollback:** Dry-run only. If an approved reversal is executed, un-reverse the original AgentLedger entries (or post an approved restore) from backup; do not delete original entries.

## Wallet balances versus General Ledger cash/bank/mobile accounts

- **Discrepancy:** Wallets total BDT 12,395,500.00 while journal-derived GL cash/bank/mobile accounts total BDT 7,954,000.00; difference BDT 4,441,500.00. The cached LedgerAccount.balance fields total BDT 9,874,000.00 (wallet difference BDT 2,521,500.00); cached-vs-journal difference is BDT 1,920,000.00. Opening balances alone differ by BDT 1,920,000.00; a residual remains that requires ledger-by-ledger bank/cash reconciliation.
- **Required approval:** Per-account bank/cash reconciliation and explicit correction approval. No plug figure is proposed in this dry-run.
- **Current accounting impact:** walletTotal: BDT 12,395,500.00; glCashTotal: BDT 7,954,000.00; glCashCachedTotal: BDT 9,874,000.00; difference: BDT 4,441,500.00; cachedDifference: BDT 2,521,500.00; cachedVsDerivedDifference: BDT 1,920,000.00; walletOpeningTotal: BDT 4,220,000.00; glOpeningTotal: BDT 2,300,000.00; openingDifference: BDT 1,920,000.00; residualAfterOpeningDifference: BDT 2,521,500.00

**Original records:**
```json
{
  "wallets": [
    {
      "id": "6b13c57e2187f532213efa20",
      "name": "Dutch-Bangla Bank PLC",
      "type": "bank",
      "isActive": true,
      "balance": 2880500,
      "openingBalance": 1120000
    },
    {
      "id": "6b13c57e2187f532213efa1f",
      "name": "Islami Bank Bangladesh PLC",
      "type": "bank",
      "isActive": false,
      "balance": 2450500,
      "openingBalance": 2450000
    },
    {
      "id": "6b2956b68ddb8a2001e0cfc0",
      "name": "bKash - Main",
      "type": "bkash",
      "isActive": true,
      "balance": 515000,
      "openingBalance": 0
    },
    {
      "id": "6b13c57e2187f532213efa1e",
      "name": "Cash in Hand",
      "type": "cash",
      "isActive": true,
      "balance": 6549500,
      "openingBalance": 650000
    }
  ],
  "glCashAccounts": [
    {
      "code": "1001",
      "name": "Cash in Hand",
      "cachedBalance": 5316000,
      "openingBalance": 500000
    },
    {
      "code": "1002",
      "name": "Bank Accounts",
      "cachedBalance": 4043000,
      "openingBalance": 1800000
    },
    {
      "code": "1003",
      "name": "Mobile Banking",
      "cachedBalance": 515000,
      "openingBalance": 0
    }
  ]
}
```
**Proposed correction options (dry-run, not posted):**
- **Option A_GL_TO_WALLET:** After independent bank/cash statement reconciliation confirms wallets are correct, post the approved differences to the mapped journal-derived GL cash/bank accounts against Opening Balance Equity (exact per-account amounts must be agreed; cached balances also require correction/revalidation).
  - Required approval: Bank/cash reconciliations and Finance approval; the precise accounts and amounts must be agreed first
  - Before/after: {"walletTotal":{"before":12395500,"after":12395500},"journalDerivedGlCashTotal":{"before":7954000,"after":12395500},"cachedGlCashTotal":{"before":9874000,"after":12395500},"difference":{"before":4441500,"after":0}}
  - Dry-run validation: {"debit":4441500,"credit":4441500,"balanced":true}
- **Option B_CORRECT_WALLET:** If GL is correct, correct the wallet ledger via approved opening-balance adjustments or reversal of erroneous receipts (never silent overwrite of history).
  - Required approval: Finance approval after matching each wallet to statements
  - Before/after: {"walletTotal":{"before":12395500,"after":7954000},"glCashTotal":{"before":7954000,"after":7954000},"difference":{"before":4441500,"after":0}}
  - Dry-run validation: {"debit":0,"credit":0,"balanced":true}

**Rollback:** Dry-run only. If a later approved correction is posted, reverse the correction journal(s) and restore account opening balances from backup; preserve both wallet and GL audit trails.

## Legacy Medical Fee classification — BDT 51,999

- **Discrepancy:** Six legacy medical tasks carry BDT 51,999.00 with no linked service invoice or vendor bill. It is undecided whether this is a customer charge, a vendor cost, or both pass-through.
- **Required approval:** Confirm Medical Fee classification and whether amounts are already included in packages; preserve all legacy tasks.
- **Current accounting impact:** glEffect: "No GL medical income or vendor cost is posted for these six legacy tasks. They are excluded from passenger serviceSummary customer charges and vendor costs."; medicalFeeTotal: BDT 51,999.00; taskCount: BDT 6.00

**Original records:**
```json
[
  {
    "taskId": "6b13c5812187f532213f0005",
    "passengerId": "6b13c5812187f532213efb6b",
    "passengerName": "Amena Sarkar",
    "paxCode": "PAX-D-0233",
    "status": "completed",
    "medicalFee": 9000,
    "vendorName": "Dhaka GAMCA Medical Center (Demo)",
    "serviceInvoiceId": null
  },
  {
    "taskId": "6b1d415826567990199141f9",
    "passengerId": "6b1d415626567990199141f8",
    "passengerName": "MUHAMMAD RAFIQUL ALAM",
    "paxCode": "PAX-0504",
    "status": "completed",
    "medicalFee": 8500,
    "vendorName": "Banani Diagnostic & Fit Desk (Demo)",
    "serviceInvoiceId": null
  },
  {
    "taskId": "6b1df030529bf7d95ecf12b8",
    "passengerId": "6b1df02f529bf7d95ecf12b7",
    "passengerName": "SUNDAR BARAL MAGAR",
    "paxCode": "PAX-0505",
    "status": "in_progress",
    "medicalFee": 8500,
    "vendorName": "sahed medical",
    "serviceInvoiceId": null
  },
  {
    "taskId": "6b1fe350a590471515f981c4",
    "passengerId": "6b1fe34ea590471515f981c2",
    "passengerName": "MOHAMMAD SHARIFUL ISLAM",
    "paxCode": "PAX-0506",
    "status": "completed",
    "medicalFee": 8999,
    "vendorName": "",
    "serviceInvoiceId": null
  },
  {
    "taskId": "6b26b10919de8a9577d7e5d5",
    "passengerId": "6b26b10819de8a9577d7e5d4",
    "passengerName": "DEMO 1",
    "paxCode": "PAX-0517",
    "status": "completed",
    "medicalFee": 8000,
    "vendorName": "",
    "serviceInvoiceId": null
  },
  {
    "taskId": "6b28e7310b0c80af1d0e8203",
    "passengerId": "6b28e7300b0c80af1d0e8202",
    "passengerName": "SAMPLE THREE Surname",
    "paxCode": "PAX-0519",
    "status": "completed",
    "medicalFee": 9000,
    "vendorName": "Dhaka GAMCA Medical Center (Demo)",
    "serviceInvoiceId": null
  }
]
```
**Proposed correction options (dry-run, not posted):**
- **Option A_CUSTOMER_CHARGE:** Classify as customer charge: Dr Accounts Receivable / Cr Service Revenue
  - Required approval: business confirms the fees are billable to customers and are not already included in package prices
  - Before/after: {"receivable1200":{"before":3476000,"after":3527999},"revenue4001":{"before":-5856000,"after":-5907999}}
  - Dry-run validation: {"debit":51999,"credit":51999,"balanced":true}
- **Option B_VENDOR_COST:** Classify as vendor/direct cost: Dr Direct Cost / Cr Vendor Payable
  - Required approval: business confirms vendor invoices/costs are payable and not already recorded elsewhere
  - Before/after: {"directCost5001":{"before":3748000,"after":3799999},"payable2000":{"before":-3655000,"after":-3706999}}
  - Dry-run validation: {"debit":51999,"credit":51999,"balanced":true}
- **Option C_PASSTHROUGH:** Bill customers and recognize both customer charge and vendor cost as a pass-through; requires both approvals.
  - Required approval: approval of both customer charge and vendor cost treatments
  - Before/after: {"note":"Net profit is unchanged by the pass-through, but AR and AP both increase by BDT 51,999."}
  - Dry-run validation: {"debit":103998,"credit":103998,"balanced":true}

**Rollback:** Dry-run only. If an approved classification is posted, reverse its journal by postingKey and restore task classification fields from backup; never delete the legacy medicalFee values.

## Production activation gate

- Do not execute any proposed migration, change production mapping, or push/deploy without written approvals and a production backup.
- Before activation, rescan production for each item; staging QA artifacts (such as QA Purposes task orphans) may not exist in production.
- Approve the Chart of Accounts mapping and recognition policy separately.
- After each approved correction, verify every journal is balanced, rerun Trial Balance/Balance Sheet/Cash Flow and wallet-vs-GL reconciliation, and retain the pre-migration backup for rollback.
