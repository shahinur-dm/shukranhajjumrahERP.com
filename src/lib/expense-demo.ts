import { Expense } from "@/models";

export const EXPENSE_DEMO_TAG = "expenses_demo";

export async function seedExpenseDemoData(actorId: string) {
  const existing = await Expense.countDocuments({ demoSeedTag: EXPENSE_DEMO_TAG });
  if (existing > 0) {
    return { alreadySeeded: true, expenses: existing };
  }

  const now = new Date();
  const relDate = (daysDelta: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysDelta, 12, 0, 0, 0);

  const items = [
    {
      category: "Office Rent",
      title: "Purana Paltan Corporate Office Rent (Monthly)",
      amount: 65000,
      paidAmount: 65000,
      outstandingAmount: 0,
      paymentStatus: "paid" as const,
      paymentMethod: "bank" as const,
      costClass: "operating" as const,
      recurring: "monthly" as const,
      referenceNo: "RENT-2026-12",
      expenseDate: relDate(-10),
      note: "Shukran Air & Separa HQ rent settled via IBBL transfer",
    },
    {
      category: "Electricity & Utilities",
      title: "DESCO Electricity & High-Speed Fiber Internet Bill",
      amount: 14800,
      paidAmount: 14800,
      outstandingAmount: 0,
      paymentStatus: "paid" as const,
      paymentMethod: "bkash" as const,
      costClass: "operating" as const,
      recurring: "monthly" as const,
      referenceNo: "UTIL-8841",
      expenseDate: relDate(-7),
      note: "Electricity + dual ISP fiber + GDS workstation power backup",
    },
    {
      category: "Marketing & Ads",
      title: "Facebook & Google Umrah Package Campaign",
      amount: 22500,
      paidAmount: 22500,
      outstandingAmount: 0,
      paymentStatus: "paid" as const,
      paymentMethod: "card" as const,
      costClass: "operating" as const,
      recurring: "monthly" as const,
      referenceNo: "FB-ADS-129",
      expenseDate: relDate(-4),
      note: "Lead generation ads for Ramadan Umrah & Saudi Work Visa",
    },
    {
      category: "Transportation",
      title: "Airport Pilgrim Protocol Vehicle Fuel & Toll",
      amount: 9500,
      paidAmount: 9500,
      outstandingAmount: 0,
      paymentStatus: "paid" as const,
      paymentMethod: "cash" as const,
      costClass: "trip_direct" as const,
      recurring: "none" as const,
      referenceNo: "TRP-204",
      packageRef: "Umrah Batch Dec-26",
      expenseDate: relDate(-2),
      note: "HSIA Hajj Terminal escort & luggage van",
    },
    {
      category: "Daily Expense",
      title: "Client Hospitality, Refreshments & Passport Couriers",
      amount: 4200,
      paidAmount: 4200,
      outstandingAmount: 0,
      paymentStatus: "paid" as const,
      paymentMethod: "cash" as const,
      costClass: "operating" as const,
      recurring: "weekly" as const,
      referenceNo: "DAY-309",
      expenseDate: relDate(-1),
      note: "Tea/snacks for pilgrim briefing + Sundarban courier",
    },
    {
      category: "IT & Software",
      title: "Sabre / Amadeus GDS Terminal & Cloud Hosting",
      amount: 18500,
      paidAmount: 10000,
      outstandingAmount: 8500,
      paymentStatus: "partial" as const,
      paymentMethod: "bank" as const,
      costClass: "operating" as const,
      recurring: "monthly" as const,
      referenceNo: "GDS-441",
      expenseDate: relDate(0),
      note: "Partial settlement — ৳8,500 due at month close",
    },
    {
      category: "Office Supplies",
      title: "Passport Jackets, Lanyards & Umrah Guide Printing",
      amount: 16000,
      paidAmount: 0,
      outstandingAmount: 16000,
      paymentStatus: "unpaid" as const,
      paymentMethod: "bank" as const,
      costClass: "trip_direct" as const,
      recurring: "none" as const,
      referenceNo: "PRT-902",
      packageRef: "Umrah Kit Stock",
      expenseDate: relDate(0),
      note: "Pending vendor bill for branded pilgrim kits",
    },
  ];

  await Expense.insertMany(
    items.map((item) => ({
      ...item,
      isDemoData: true,
      demoSeedTag: EXPENSE_DEMO_TAG,
      createdBy: actorId,
    })),
  );

  return { alreadySeeded: false, expenses: items.length };
}

export async function clearExpenseDemoData() {
  const res = await Expense.deleteMany({
    $or: [{ demoSeedTag: EXPENSE_DEMO_TAG }, { isDemoData: true }],
  });
  return { deletedCount: res.deletedCount || 0 };
}
