import {
  allocateEqually,
  calculateCommission,
  commissionPayoutPosition,
  netSalesAmount,
  operatingProfit,
  packageContribution,
  splitPaymentOutstanding,
  vendorBillPosition,
  vendorCostTotal,
} from "../src/lib/travel/profit-engine.ts";

function assertEqual(label: string, actual: number, expected: number) {
  if (Math.abs(actual - expected) > 0.001) {
    throw new Error(`${label}: expected ${expected}, got ${actual}`);
  }
}

const caseACommission = calculateCommission(
  { commissionType: "percentage", commissionValue: 5, calculationBasis: "net_selling" },
  netSalesAmount(150000, 0),
);
const caseA = packageContribution({
  eligibleRevenue: 150000,
  directCosts: 115000,
  commission: caseACommission,
  costsComplete: true,
});
assertEqual("A commission", caseACommission, 7500);
assertEqual("A contribution before commission", caseA.grossContributionBeforeCommission, 35000);
assertEqual("A contribution after commission", caseA.contributionAfterCommission, 27500);

const caseBNet = netSalesAmount(150000, 10000);
const caseBPay = splitPaymentOutstanding(caseBNet, [50000, 20000]);
const caseBCommission = calculateCommission(
  { commissionType: "percentage", commissionValue: 5 },
  caseBNet,
);
const caseB = packageContribution({
  eligibleRevenue: caseBNet,
  directCosts: 115000,
  commission: caseBCommission,
  costsComplete: true,
});
assertEqual("B net invoice", caseBNet, 140000);
assertEqual("B paid", caseBPay.totalPaid, 70000);
assertEqual("B outstanding", caseBPay.outstanding, 70000);
assertEqual("B commission", caseBCommission, 7000);
assertEqual("B contribution", caseB.contributionAfterCommission, 18000);

const caseCContribution = packageContribution({
  eligibleRevenue: 3000000,
  directCosts: 2300000,
  commission: 150000,
  costsComplete: true,
});
assertEqual("C contribution", caseCContribution.contributionAfterCommission, 550000);
assertEqual("C operating profit", operatingProfit({
  contributionAfterCommission: caseCContribution.contributionAfterCommission,
  operatingExpenses: 200000,
}), 350000);

const caseD = vendorBillPosition(65000, 40000);
assertEqual("D payable", caseD.vendorPayable, 25000);
assertEqual("D cost unchanged", caseD.totalVendorCost, 65000);

const caseE = commissionPayoutPosition(7500, 5000);
assertEqual("E payable", caseE.commissionPayable, 2500);
assertEqual("E expense unchanged", caseE.commissionExpense, 7500);

const shares = allocateEqually(40000, 20);
assertEqual("F per passenger", shares[0], 2000);
assertEqual("F allocated total", shares.reduce((sum, value) => sum + value, 0), 40000);

assertEqual("direct client commission", calculateCommission({ commissionType: "fixed", commissionValue: 0 }, 150000), 0);
assertEqual("fixed commission", calculateCommission({ commissionType: "fixed", commissionValue: 2500 }, 150000), 2500);

const included = vendorCostTotal({ baseCost: 10000, additionalFee: 500, feeIncludedInCost: true });
const excluded = vendorCostTotal({ baseCost: 10000, additionalFee: 500, feeIncludedInCost: false });
assertEqual("fee included bill", included.totalVendorBill, 10000);
assertEqual("fee excluded bill", excluded.totalVendorBill, 10500);

const missing = packageContribution({
  eligibleRevenue: 150000,
  directCosts: 0,
  commission: 7500,
  costsComplete: false,
});
if (missing.profitRecognized) throw new Error("missing costs must not recognize profit");

console.log("Financial acceptance cases A-F passed.");
