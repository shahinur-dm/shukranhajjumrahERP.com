import mongoose, { Schema, models, model } from "mongoose";

const UserSchema = new Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true, lowercase: true },
    passwordHash: { type: String, required: true },
    role: { type: String, required: true, lowercase: true, trim: true, default: "cashier" },
    phone: String,
    avatarUrl: String,
    isActive: { type: Boolean, default: true },
    /** Incremented on admin password reset to invalidate existing sessions. */
    sessionVersion: { type: Number, default: 0 },
    locale: { type: String, enum: ["bn", "en"], default: "bn" },
    locationIds: [{ type: Schema.Types.ObjectId, ref: "Location" }],
  },
  { timestamps: true },
);

const LocationSchema = new Schema(
  {
    name: { type: String, required: true },
    code: { type: String, required: true, unique: true },
    address: String,
    phone: String,
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

const BusinessSchema = new Schema(
  {
    name: { type: String, required: true },
    nameBn: String,
    address: String,
    addressBn: String,
    phone: String,
    email: String,
    website: String,
    bin: String,
    tin: String,
    mushak: String,
    logoUrl: String,
    faviconUrl: String,
    currency: { type: String, default: "BDT" },
    timezone: { type: String, default: "Asia/Dhaka" },
    fiscalYearStartMonth: { type: Number, default: 7 },
    invoicePrefix: { type: String, default: "INV" },
    purchasePrefix: { type: String, default: "PUR" },
    stockMethod: { type: String, enum: ["fifo", "lifo", "avg"], default: "fifo" },
    defaultLocale: { type: String, enum: ["bn", "en"], default: "bn" },
    payrollDeductionPercent: { type: Number, default: 0 },
    hrRules: {
      officeStartTime: { type: String, default: "09:00" },
      officeEndTime: { type: String, default: "18:00" },
      graceMinutes: { type: Number, default: 15 },
      latePenaltyRatio: { type: Number, default: 3 },
      deductAbsent: { type: Boolean, default: true },
      deductUnpaidLeave: { type: Boolean, default: true },
      payOvertime: { type: Boolean, default: true },
      overtimeMultiplier: { type: Number, default: 1.5 },
      workingDaysPerMonth: { type: Number, default: 26 },
    },
    requireGps: { type: Boolean, default: false },
    requireOtp: { type: Boolean, default: false },
    requirePhoto: { type: Boolean, default: false },
    expectedVisitsPerDay: { type: Number, default: 3.5 },
  },
  { timestamps: true },
);

const CategorySchema = new Schema(
  {
    name: { type: String, required: true },
    nameBn: String,
    parentId: { type: Schema.Types.ObjectId, ref: "Category" },
    kind: { type: String, enum: ["product", "expense"], default: "product" },
  },
  { timestamps: true },
);

const ProductSchema = new Schema(
  {
    name: { type: String, required: true },
    nameBn: String,
    sku: { type: String, required: true, unique: true },
    barcode: String,
    categoryId: { type: Schema.Types.ObjectId, ref: "Category" },
    brand: String,
    unit: { type: String, default: "Pcs" },
    unitBn: { type: String, default: "পিস" },
    purchasePrice: { type: Number, default: 0 },
    sellPrice: { type: Number, default: 0 },
    currency: {
      type: String,
      enum: ["BDT", "USD", "RMB"],
      default: "BDT",
    },
    taxPercent: { type: Number, default: 0 },
    alertQty: { type: Number, default: 10 },
    isActive: { type: Boolean, default: true },
    notForSale: { type: Boolean, default: false },
    imageUrl: String,
    hsCode: String,
    description: String,
    shippingCost: { type: Number, default: 0 },
    shippingCurrency: { type: String, enum: ["BDT", "USD", "RMB"], default: "BDT" },
    quantity: { type: Number, default: 0 },
    costPrice: { type: Number, default: 0 },
    buyingDate: Date,
    receivingDate: Date,
    supplierName: String,
    supplierAddress: String,
    supplierMobile: String,
    supplierWeChat: String,
    supplierWhatsApp: String,
    supplierLocation: String,
    /** Product warranty period in months (0 = none) */
    warrantyMonths: { type: Number, default: 0 },
    /** Serial / SL number */
    serialNo: String,
    /** Chart of accounts mapping */
    incomeAccountId: { type: Schema.Types.ObjectId, ref: "LedgerAccount" },
    expenseAccountId: { type: Schema.Types.ObjectId, ref: "LedgerAccount" },
    /** Per-product costing; empty = use business default */
    stockMethod: {
      type: String,
      enum: ["fifo", "lifo", "avg"],
    },
    supplierOffers: [
      {
        supplierId: { type: Schema.Types.ObjectId, ref: "Contact" },
        name: { type: String, required: true },
        nameBn: String,
        price: { type: Number, default: 0 },
      },
    ],
    stocks: [
      {
        locationId: { type: Schema.Types.ObjectId, ref: "Location" },
        qty: { type: Number, default: 0 },
        batchNo: String,
        expiryDate: Date,
      },
    ],
  },
  { timestamps: true },
);

ProductSchema.index({ name: "text", nameBn: "text", sku: "text", barcode: "text" });
ProductSchema.index({ categoryId: 1, isActive: 1 });
ProductSchema.index({ isActive: 1, name: 1 });

/**
 * Join table (many-to-many):
 * Product ← ProductSupplier → Contact(supplier)
 * Same supplierId can appear on many products.
 */
const ProductSupplierSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, ref: "Product", required: true, index: true },
    supplierId: { type: Schema.Types.ObjectId, ref: "Contact", required: true, index: true },
    price: { type: Number, default: 0, min: 0 },
    notes: String,
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true },
);

ProductSupplierSchema.index({ productId: 1, supplierId: 1 }, { unique: true });
ProductSupplierSchema.index({ supplierId: 1, isActive: 1 });
ProductSupplierSchema.index({ productId: 1, isActive: 1 });

const ContactSchema = new Schema(
  {
    type: { type: String, enum: ["customer", "supplier", "both", "employee"], required: true },
    name: { type: String, required: true },
    nameBn: String,
    mobile: { type: String, required: true },
    phone: String,
    email: String,
    address: String,
    addressBn: String,
    city: String,
    nid: { type: String, trim: true },
    bin: String,
    tin: String,
    creditLimit: { type: Number, default: 0 },
    openingBalance: { type: Number, default: 0 },
    balance: { type: Number, default: 0 },
    /** Monthly / payslip base for employees */
    basicSalary: { type: Number, default: 0 },
    houseRent: { type: Number, default: 0 },
    medical: { type: Number, default: 0 },
    conveyance: { type: Number, default: 0 },
    incentive: { type: Number, default: 0 },
    campaign: { type: Number, default: 0 },
    yearlyCollection: { type: Number, default: 0 },
    designation: String,
    department: String,
    cardNumber: { type: String, trim: true },
    joinDate: Date,
    workType: { type: String, enum: ["field", "office", "both"] },
    speciality: String,
    fatherName: String,
    motherName: String,
    dateOfBirth: Date,
    gender: { type: String, enum: ["male", "female", "other"] },
    bloodGroup: String,
    presentAddress: String,
    permanentAddress: String,
    emergencyName: String,
    emergencyPhone: String,
    bankName: String,
    bankAccount: String,
    bankRouting: String,
    nidFrontUrl: String,
    nidBackUrl: String,
    avatarUrl: String,
    mcpPriority: { type: String, enum: ["urgent", "high", "normal"], default: "normal" },
    nextFollowUpAt: Date,
    tags: [String],
    isCrmDemo: { type: Boolean, default: false },
    isHrDemo: { type: Boolean, default: false },
    certificates: [
      {
        title: { type: String, default: "Certificate" },
        url: { type: String, required: true },
        at: { type: Date, default: Date.now },
      },
    ],
    userId: { type: Schema.Types.ObjectId, ref: "User" },
    group: String,
    contactPerson: String,
    whatsapp: String,
    isActive: { type: Boolean, default: true },
    notes: String,
    location: String,
    supplierName: String,
    supplierContact: String,
    supplierEmail: String,
    supplierWhatsApp: String,
    supplierWeChat: String,
    supplierCurrencyName: String,
    lat: Number,
    lng: Number,
  },
  { timestamps: true },
);

ContactSchema.index({ name: "text", mobile: "text" });
ContactSchema.index({ type: 1, isActive: 1 });
ContactSchema.index({ mobile: 1 });
ContactSchema.index({ type: 1, name: 1 });
ContactSchema.index(
  { cardNumber: 1 },
  { unique: true, partialFilterExpression: { cardNumber: { $type: "string", $gt: "" } } },
);
ContactSchema.index(
  { nid: 1 },
  { unique: true, partialFilterExpression: { nid: { $type: "string", $gt: "" } } },
);
ContactSchema.index({ userId: 1 }, { unique: true, sparse: true });
ContactSchema.pre("validate", function () {
  if (typeof this.nid === "string") {
    const nid = this.nid.trim();
    this.nid = nid || undefined;
  }
  if (this.type === "employee" && !this.nid) {
    this.invalidate("nid", "NID is required for employees");
  }
});

const SaleItemSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, ref: "Product" },
    /** Sale-specific snapshot — does not rename Product Master */
    name: String,
    sku: String,
    unit: String,
    description: String,
    imageUrl: String,
    qty: { type: Number, required: true },
    bonusQty: { type: Number, default: 0 },
    unitPrice: { type: Number, required: true },
    discount: { type: Number, default: 0 },
    taxPercent: { type: Number, default: 0 },
    lineTotal: { type: Number, required: true },
  },
  { _id: false },
);

const PaymentSchema = new Schema(
  {
    method: {
      type: String,
      enum: ["cash", "card", "bkash", "nagad", "rocket", "cheque", "bank", "credit"],
      required: true,
    },
    amount: { type: Number, required: true },
    reference: String,
    note: String,
    paidAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const SaleSchema = new Schema(
  {
    invoiceNo: { type: String, unique: true, sparse: true },
    proposalNo: { type: String },
    quotationNo: { type: String },
    salesOrderNo: { type: String, unique: true, sparse: true },
    /** Master reference shared across proposal → quotation → SO → invoice → challan */
    referenceNo: { type: String },
    poNo: String,
    poDate: Date,
    subject: String,
    attention: String,
    documentBody: String,
    terms: String,
    status: {
      type: String,
      enum: ["draft", "proposal", "quotation", "final", "suspended", "returned", "voided"],
      default: "final",
    },
    locationId: { type: Schema.Types.ObjectId, ref: "Location" },
    customerId: { type: Schema.Types.ObjectId, ref: "Contact" },
    customerName: String,
    customerMobile: String,
    customerAddress: String,
    customerEmail: String,
    pfNo: String,
    challanNo: String,
    binNo: String,
    sourceQuotationId: { type: Schema.Types.ObjectId, ref: "Sale" },
    sourceProposalId: { type: Schema.Types.ObjectId, ref: "Sale" },
    items: [SaleItemSchema],
    subtotal: { type: Number, default: 0 },
    discount: { type: Number, default: 0 },
    tax: { type: Number, default: 0 },
    shipping: { type: Number, default: 0 },
    grandTotal: { type: Number, default: 0 },
    paidAmount: { type: Number, default: 0 },
    dueAmount: { type: Number, default: 0 },
    payments: [PaymentSchema],
    note: String,
    staffNote: String,
    soldBy: { type: Schema.Types.ObjectId, ref: "User" },
    soldByName: String,
    saleDate: { type: Date, default: Date.now },
    voidReason: String,
    voidedAt: Date,
    voidedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

SaleSchema.index({ saleDate: -1 });
SaleSchema.index({ customerId: 1, saleDate: -1 });
SaleSchema.index({ dueAmount: -1 });

const PurchaseSchema = new Schema(
  {
    referenceNo: { type: String, required: true, unique: true },
    status: {
      type: String,
      enum: ["draft", "ordered", "received", "returned"],
      default: "received",
    },
    locationId: { type: Schema.Types.ObjectId, ref: "Location" },
    purchaseType: { type: String, enum: ["local", "import"], default: "local" },
    supplierId: { type: Schema.Types.ObjectId, ref: "Contact" },
    supplierName: String,
    supplierWhatsapp: String,
    supplierWechat: String,
    supplierAddress: String,
    supplierMobile: String,
    supplierLocation: String,
    productName: String,
    productDescription: String,
    categoryId: { type: Schema.Types.ObjectId, ref: "Category" },
    brand: String,
    quantity: { type: Number, default: 0 },
    buyingPrice: { type: Number, default: 0 },
    shippingCurrency: { type: String, enum: ["BDT", "USD", "RMB"], default: "BDT" },
    costPrice: { type: Number, default: 0 },
    paymentMethod: String,
    paymentStatus: String,
    items: [
      {
        productId: { type: Schema.Types.ObjectId, ref: "Product" },
        name: String,
        sku: String,
        qty: Number,
        unitCost: Number,
        lineTotal: Number,
        batchNo: String,
        expiryDate: Date,
      },
    ],
    subtotal: { type: Number, default: 0 },
    discount: { type: Number, default: 0 },
    tax: { type: Number, default: 0 },
    shippingCost: { type: Number, default: 0 },
    otherCost: { type: Number, default: 0 },
    currency: { type: String, enum: ["BDT", "USD", "RMB"], default: "BDT" },
    grandTotal: { type: Number, default: 0 },
    paidAmount: { type: Number, default: 0 },
    dueAmount: { type: Number, default: 0 },
    payments: [PaymentSchema],
    note: String,
    receivingDate: Date,
    documentName: String,
    documentUrl: String,
    purchaseDate: { type: Date, default: Date.now },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

const ExpenseSchema = new Schema(
  {
    category: { type: String, required: true },
    title: { type: String, required: true },
    description: { type: String, default: "" },
    amount: { type: Number, required: true },
    locationId: { type: Schema.Types.ObjectId, ref: "Location" },
    paymentMethod: {
      type: String,
      enum: ["cash", "card", "bkash", "nagad", "rocket", "cheque", "bank"],
      default: "cash",
    },
    note: String,
    expenseDate: { type: Date, default: Date.now },
    /** Office/operating overhead vs a direct trip-related cost. */
    costClass: { type: String, enum: ["operating", "trip_direct"], default: "operating", index: true },
    paidAmount: { type: Number, default: 0, min: 0 },
    outstandingAmount: { type: Number, default: 0, min: 0 },
    paymentStatus: { type: String, enum: ["unpaid", "partial", "paid"], default: "paid" },
    referenceNo: { type: String, default: "" },
    accountName: { type: String, default: "" },
    packageRef: { type: String, default: "" },
    passengerRef: { type: String, default: "" },
    recurring: { type: String, enum: ["none", "daily", "weekly", "monthly", "yearly"], default: "none" },
    attachmentName: { type: String, default: "" },
    isDemoData: { type: Boolean, default: false, index: true },
    demoSeedTag: { type: String, default: "", index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

const StockTransferSchema = new Schema(
  {
    transferNo: { type: String, required: true, unique: true },
    fromLocationId: { type: Schema.Types.ObjectId, ref: "Location" },
    toLocationId: { type: Schema.Types.ObjectId, ref: "Location" },
    items: [
      {
        productId: { type: Schema.Types.ObjectId, ref: "Product" },
        name: String,
        qty: Number,
      },
    ],
    status: { type: String, enum: ["pending", "completed"], default: "completed" },
    note: String,
    transferDate: { type: Date, default: Date.now },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

const StockAdjustmentSchema = new Schema(
  {
    adjustmentNo: { type: String, required: true, unique: true },
    locationId: { type: Schema.Types.ObjectId, ref: "Location" },
    items: [
      {
        productId: { type: Schema.Types.ObjectId, ref: "Product" },
        name: String,
        qtyChange: Number,
        reason: String,
      },
    ],
    note: String,
    adjustmentDate: { type: Date, default: Date.now },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

const AccountSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    nickname: { type: String, default: "", trim: true },
    type: {
      type: String,
      enum: ["cash", "bank", "bkash", "nagad", "rocket", "other"],
      default: "cash",
    },
    accountNo: { type: String, default: "", trim: true },
    openingBalance: { type: Number, default: 0 },
    openingBalanceDate: { type: Date, default: null },
    balance: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
    isSystem: { type: Boolean, default: false },
    businessKey: { type: String, default: "shukran", index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);
AccountSchema.index(
  { businessKey: 1, type: 1, isSystem: 1 },
  { unique: true, partialFilterExpression: { type: "cash", isSystem: true } },
);

/** Movement history for payment accounts (cash drawers and bank accounts). */
const AccountLedgerEntrySchema = new Schema(
  {
    accountId: { type: Schema.Types.ObjectId, ref: "Account", required: true, index: true },
    accountName: { type: String, default: "" },
    direction: { type: String, enum: ["in", "out"], required: true },
    amount: { type: Number, required: true, min: 0 },
    balanceAfter: { type: Number, required: true },
    sourceType: {
      type: String,
      enum: [
        "opening_balance",
        "travel_invoice_payment",
        "travel_vendor_payment",
        "travel_agent_receipt",
        "travel_commission_payout",
        "travel_refund",
        "travel_payroll_payment",
        "travel_office_expense",
        "travel_commission_recovery",
        "travel_internal_transfer_out",
        "travel_internal_transfer_in",
        "air_ticket_payment",
        "air_ticket_vendor_payment",
        "air_ticket_refund",
        "payment_reversal",
      ],
      required: true,
    },
    sourceId: { type: Schema.Types.ObjectId, required: true, index: true },
    sourceNo: { type: String, default: "" },
    transactionRef: { type: String, default: "" },
    referenceType: { type: String, enum: ["opening", "invoice", "vendor_bill", "vendor", "receipt", "payout", "payroll", "expense", "refund", "transfer", "air_ticket"], required: true },
    referenceId: { type: Schema.Types.ObjectId },
    referenceNo: { type: String, default: "" },
    note: { type: String, default: "" },
    entryDate: { type: Date, default: Date.now, index: true },
    idempotencyKey: { type: String, unique: true, sparse: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    actorName: { type: String, default: "" },
  },
  { timestamps: true },
);
AccountLedgerEntrySchema.index({ accountId: 1, entryDate: 1, createdAt: 1, _id: 1 });
AccountLedgerEntrySchema.index({ sourceType: 1, sourceId: 1 }, { unique: true });

/** Chart of Accounts (GL) — separate from payment wallets */
const LedgerAccountSchema = new Schema(
  {
    code: { type: String, required: true },
    name: { type: String, required: true },
    nameBn: String,
    type: {
      type: String,
      enum: ["asset", "liability", "equity", "income", "expense"],
      required: true,
    },
    openingBalance: { type: Number, default: 0 },
    openingBalanceDate: { type: Date, default: null },
    balance: { type: Number, default: 0 },
    parentId: { type: Schema.Types.ObjectId, ref: "LedgerAccount", default: null, index: true },
    description: { type: String, default: "", trim: true },
    isSystem: { type: Boolean, default: false },
    allowPosting: { type: Boolean, default: true },
    protectedAccount: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);
LedgerAccountSchema.index({ code: 1 }, { unique: true });
LedgerAccountSchema.index({ type: 1, isActive: 1 });

const JournalLineSchema = new Schema(
  {
    accountId: { type: Schema.Types.ObjectId, ref: "LedgerAccount", required: true },
    accountName: String,
    debit: { type: Number, default: 0 },
    credit: { type: Number, default: 0 },
    memo: String,
  },
  { _id: false },
);

const JournalEntrySchema = new Schema(
  {
    entryNo: { type: String, required: true, unique: true },
    entryDate: { type: Date, default: Date.now },
    memo: String,
    status: { type: String, enum: ["draft", "posted"], default: "draft" },
    lines: { type: [JournalLineSchema], default: [] },
    totalDebit: { type: Number, default: 0 },
    totalCredit: { type: Number, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    postedAt: Date,
    /** Durable source identity for automated travel postings and idempotent retries. */
    sourceModule: { type: String, default: "" },
    sourceType: { type: String, default: "" },
    sourceId: { type: String, default: "" },
    sourceNo: { type: String, default: "" },
    action: { type: String, default: "" },
    postingKey: { type: String, default: null },
    meta: { type: Schema.Types.Mixed, default: {} },
    isReversal: { type: Boolean, default: false },
    reversalOf: { type: Schema.Types.ObjectId, ref: "JournalEntry", default: null },
    reversedBy: { type: Schema.Types.ObjectId, ref: "JournalEntry", default: null },
  },
  { timestamps: true },
);
JournalEntrySchema.index({ postingKey: 1 }, { unique: true, sparse: true });
JournalEntrySchema.index({ sourceModule: 1, sourceType: 1, sourceId: 1, action: 1 });

/** Cylinder / returnable packaging movement (not a financial sale) */
const CylinderMovementSchema = new Schema(
  {
    movementDate: { type: Date, default: Date.now },
    productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
    productName: String,
    partyType: {
      type: String,
      enum: ["customer", "supplier", "warehouse"],
      required: true,
    },
    partyId: { type: Schema.Types.ObjectId, refPath: "partyModel" },
    partyModel: { type: String, enum: ["Contact", "Location"] },
    partyName: { type: String, required: true },
    delivered: { type: Number, default: 0 },
    received: { type: Number, default: 0 },
    balance: { type: Number, default: 0 },
    note: String,
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);
CylinderMovementSchema.index({ partyType: 1, partyId: 1, productId: 1, movementDate: 1 });
CylinderMovementSchema.pre("validate", function () {
  this.partyModel = this.partyType === "warehouse" ? "Location" : "Contact";
});

const PayslipSchema = new Schema(
  {
    slipNo: { type: String, required: true, unique: true },
    employeeId: { type: Schema.Types.ObjectId, ref: "Contact", required: true },
    employeeName: String,
    periodKey: { type: String, required: true },
    periodLabel: String,
    periodFrom: Date,
    periodTo: Date,
    basicSalary: { type: Number, default: 0 },
    houseRent: { type: Number, default: 0 },
    medical: { type: Number, default: 0 },
    conveyance: { type: Number, default: 0 },
    overtime: { type: Number, default: 0 },
    bonus: { type: Number, default: 0 },
    incentive: { type: Number, default: 0 },
    campaign: { type: Number, default: 0 },
    yearlyCollection: { type: Number, default: 0 },
    otherAllowance: { type: Number, default: 0 },
    advanceDeduction: { type: Number, default: 0 },
    tax: { type: Number, default: 0 },
    otherDeduction: { type: Number, default: 0 },
    allowances: { type: Number, default: 0 },
    deductions: { type: Number, default: 0 },
    netPay: { type: Number, default: 0 },
    presentDays: { type: Number, default: 0 },
    absentDays: { type: Number, default: 0 },
    leaveDaysCount: { type: Number, default: 0 },
    lateCount: { type: Number, default: 0 },
    overtimeHours: { type: Number, default: 0 },
    attendanceDeduction: { type: Number, default: 0 },
    status: { type: String, enum: ["draft", "paid"], default: "draft" },
    paymentMethod: {
      type: String,
      enum: ["cash", "card", "bkash", "nagad", "rocket", "cheque", "bank"],
      default: "cash",
    },
    expenseId: { type: Schema.Types.ObjectId, ref: "Expense" },
    paidAt: Date,
    paidBy: { type: Schema.Types.ObjectId, ref: "User" },
    note: String,
    isHrDemo: { type: Boolean, default: false },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);
PayslipSchema.index({ employeeId: 1, periodKey: 1 }, { unique: true, sparse: true });
PayslipSchema.index({ periodKey: 1, status: 1 });

const EmployeeLeaveSchema = new Schema(
  {
    employeeId: { type: Schema.Types.ObjectId, ref: "Contact", required: true, index: true },
    employeeName: String,
    leaveType: {
      type: String,
      enum: ["casual", "sick", "annual", "unpaid", "maternity", "paternity"],
      default: "casual",
    },
    from: { type: Date, required: true },
    to: { type: Date, required: true },
    days: { type: Number, required: true, min: 0.5 },
    reason: String,
    status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending", index: true },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User" },
    decidedAt: Date,
    isHrDemo: { type: Boolean, default: false },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);
EmployeeLeaveSchema.index({ employeeId: 1, from: -1 });

const AttendanceSchema = new Schema(
  {
    employeeId: { type: Schema.Types.ObjectId, ref: "Contact", required: true },
    employeeName: String,
    dateKey: { type: String, required: true },
    punchIn: Date,
    punchOut: Date,
    minutes: { type: Number, default: 0 },
    lateMinutes: { type: Number, default: 0 },
    overtimeMinutes: { type: Number, default: 0 },
    isLeaveSynced: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ["present", "absent", "leave", "half_day", "holiday"],
      default: "present",
    },
    source: { type: String, enum: ["office", "field", "manual"], default: "office" },
    punchMethod: { type: String, enum: ["card", "web_click", "manual", "zkteco"], default: "manual" },
    cardNumber: String,
    note: String,
    isHrDemo: { type: Boolean, default: false },
  },
  { timestamps: true },
);
AttendanceSchema.index({ employeeId: 1, dateKey: 1 }, { unique: true });
AttendanceSchema.index({ dateKey: 1, status: 1 });

const EmployeeTaskSchema = new Schema(
  {
    employeeId: { type: Schema.Types.ObjectId, ref: "Contact", required: true, index: true },
    employeeName: String,
    title: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    category: { type: String, default: "General" },
    priority: { type: String, enum: ["urgent", "high", "normal", "low"], default: "normal" },
    status: {
      type: String,
      enum: ["pending", "in_progress", "completed", "cancelled"],
      default: "pending",
      index: true,
    },
    dueDate: Date,
    completedAt: Date,
    whatsappSentAt: Date,
    whatsappSentCount: { type: Number, default: 0 },
    assignedBy: { type: Schema.Types.ObjectId, ref: "User" },
    assignedByName: String,
    isHrDemo: { type: Boolean, default: false },
  },
  { timestamps: true },
);
EmployeeTaskSchema.index({ employeeId: 1, status: 1, createdAt: -1 });

const LEDGER_DOC_MODELS = {
  sale: "Sale",
  service: "ServiceJob",
  purchase: "Purchase",
} as const;

const PaymentLedgerSchema = new Schema(
  {
    docType: { type: String, enum: ["sale", "service", "purchase"], required: true, index: true },
    docModel: { type: String, enum: ["Sale", "ServiceJob", "Purchase"] },
    docId: { type: Schema.Types.ObjectId, required: true, refPath: "docModel", index: true },
    docNo: String,
    partyId: { type: Schema.Types.ObjectId, ref: "Contact" },
    partyName: String,
    method: {
      type: String,
      enum: ["cash", "card", "bkash", "nagad", "rocket", "cheque", "bank", "credit"],
      required: true,
    },
    amount: { type: Number, required: true, min: 0 },
    reference: String,
    note: String,
    paidAt: { type: Date, default: Date.now },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);
PaymentLedgerSchema.index({ docType: 1, docId: 1, paidAt: -1 });
PaymentLedgerSchema.index({ partyId: 1, paidAt: -1 });
PaymentLedgerSchema.pre("validate", function () {
  const key = String(this.docType || "") as keyof typeof LEDGER_DOC_MODELS;
  if (LEDGER_DOC_MODELS[key]) this.docModel = LEDGER_DOC_MODELS[key];
});

const LeadSchema = new Schema(
  {
    name: { type: String, required: true },
    mobile: String,
    whatsapp: String,
    email: String,
    source: String,
    lifeStage: { type: String, default: "new" },
    assignedTo: { type: Schema.Types.ObjectId, ref: "User" },
    notes: String,
    nextFollowUp: Date,
    status: { type: String, enum: ["open", "won", "lost"], default: "open" },
    company: String,
    product: String,
    ownerName: String,
    rating: { type: String, default: "warm" },
    avatarUrl: String,
    estimatedBudget: { type: Number, default: 0 },
    mcpScore: { type: Number, default: 60 },
    urgencyLevel: { type: String, enum: ["critical", "high", "normal"], default: "normal" },
    externalLeadId: { type: String, sparse: true, index: true },
    normalizedPhone: { type: String, index: true },
    whatsappMessageCount: { type: Number, default: 0 },
    lastInboundMessageAt: Date,
    waWelcomeSentAt: Date,
    isReturningCustomer: { type: Boolean, default: false },
    adReferral: {
      sourceType: String,
      sourceId: String,
      sourceUrl: String,
      headline: String,
      body: String,
      ctwaClid: String,
      adId: String,
      adName: String,
      campaignName: String,
    },
    sourceDetails: {
      channel: String,
      formId: String,
      formName: String,
      adId: String,
      adName: String,
      campaignName: String,
      pageUrl: String,
      waMessageId: String,
      waPhoneNumberId: String,
      waBusinessNumber: String,
      serviceIntent: String,
      isWhatsappAds: Boolean,
    },
    isCrmDemo: { type: Boolean, default: false },
    customerId: { type: Schema.Types.ObjectId, ref: "Contact" },
  },
  { timestamps: true },
);
LeadSchema.index({ customerId: 1 });
LeadSchema.index({ status: 1, nextFollowUp: 1 });

const CrmFollowUpSchema = new Schema(
  {
    leadId: { type: Schema.Types.ObjectId, ref: "Lead" },
    leadName: String,
    clientId: { type: Schema.Types.ObjectId, ref: "CrmClient" },
    clientName: String,
    houseId: { type: Schema.Types.ObjectId, ref: "Contact" },
    kind: { type: String, enum: ["lead", "client"], default: "lead" },
    scheduledAt: { type: Date, required: true },
    status: {
      type: String,
      enum: ["scheduled", "ongoing", "on_hold", "unreachable", "completed", "missed"],
      default: "scheduled",
    },
    priority: { type: String, enum: ["urgent", "high", "normal"], default: "normal" },
    channel: { type: String, enum: ["call", "whatsapp", "visit", "email", "meeting"], default: "call" },
    isCrmDemo: { type: Boolean, default: false },
    notes: String,
    conversations: [
      {
        at: { type: Date, default: Date.now },
        text: String,
        userName: String,
      },
    ],
  },
  { timestamps: true },
);
CrmFollowUpSchema.index({ leadId: 1, scheduledAt: -1 });
CrmFollowUpSchema.index({ clientId: 1, scheduledAt: -1 });
CrmFollowUpSchema.index({ scheduledAt: 1, status: 1 });
CrmFollowUpSchema.index({ houseId: 1, scheduledAt: -1 });
CrmFollowUpSchema.index({ kind: 1, scheduledAt: -1 });

const CrmClientSchema = new Schema(
  {
    name: { type: String, required: true },
    mobile: String,
    email: String,
    company: String,
    avatarUrl: String,
    leadId: { type: Schema.Types.ObjectId, ref: "Lead" },
    contactId: { type: Schema.Types.ObjectId, ref: "Contact" },
    notes: String,
    status: { type: String, default: "active" },
    isCrmDemo: { type: Boolean, default: false },
  },
  { timestamps: true },
);
CrmClientSchema.index({ leadId: 1 }, { unique: true, sparse: true });
CrmClientSchema.index({ contactId: 1 }, { unique: true, sparse: true });

const CrmDealSchema = new Schema(
  {
    title: { type: String, required: true },
    value: { type: Number, default: 0 },
    stage: { type: String, default: "prospect" },
    clientId: { type: Schema.Types.ObjectId, ref: "CrmClient" },
    clientName: String,
    leadId: { type: Schema.Types.ObjectId, ref: "Lead" },
    leadName: String,
    notes: String,
    isCrmDemo: { type: Boolean, default: false },
  },
  { timestamps: true },
);
CrmDealSchema.index({ clientId: 1, stage: 1 });
CrmDealSchema.index({ leadId: 1 });

const CrmCampaignSchema = new Schema(
  {
    name: { type: String, required: true },
    source: String,
    status: { type: String, default: "draft" },
    startsAt: Date,
    endsAt: Date,
    notes: String,
  },
  { timestamps: true },
);

const CrmIntegrationConfigSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, default: "default" },
    websiteEnabled: { type: Boolean, default: true },
    websiteSecret: { type: String, required: true },
    websiteDefaultRating: { type: String, enum: ["hot", "warm", "cold"], default: "warm" },
    websiteAutoFollowUpHours: { type: Number, default: 2 },
    websiteOwnerName: { type: String, default: "Sales Desk" },
    allowedOrigins: { type: String, default: "*" },

    facebookEnabled: { type: Boolean, default: true },
    fbVerifyToken: { type: String, required: true },
    fbAppSecret: { type: String, default: "" },
    fbPageAccessToken: { type: String, default: "" },
    fbDefaultRating: { type: String, enum: ["hot", "warm", "cold"], default: "hot" },
    fbAutoFollowUpHours: { type: Number, default: 1 },
    fbOwnerName: { type: String, default: "Shukran Admin" },

    whatsappEnabled: { type: Boolean, default: false },
    waWabaId: { type: String, default: "" },
    waPhoneNumberId: { type: String, default: "" },
    waBusinessNumber: { type: String, default: "" },
    waMetaAppId: { type: String, default: "" },
    waAppSecretEnc: { type: String, default: "" },
    waAccessTokenEnc: { type: String, default: "" },
    waVerifyToken: { type: String, default: "" },
    waDefaultRating: { type: String, enum: ["hot", "warm", "cold"], default: "hot" },
    waDefaultStatus: { type: String, default: "new" },
    waAutoFollowUpHours: { type: Number, default: 1 },
    waOwnerName: { type: String, default: "" },
    waOwnerId: { type: String, default: "" },
    waAutoAssignEnabled: { type: Boolean, default: true },
    waRoundRobinIndex: { type: Number, default: 0 },
    waAutoReplyEnabled: { type: Boolean, default: false },
    waWelcomeMessageBn: {
      type: String,
      default:
        "আসসালামু আলাইকুম! শুকরান হজ ও ওমরাহ এয়ার ইন্টারন্যাশনাল-এ যোগাযোগ করার জন্য ধন্যবাদ। আমাদের একজন প্রতিনিধি শীঘ্রই আপনার সাথে যোগাযোগ করবেন।",
    },
    waWelcomeMessageEn: {
      type: String,
      default:
        "Assalamu Alaikum! Thank you for contacting Shukran Air International. One of our travel advisors will assist you shortly.",
    },
    waBusinessHoursStart: { type: String, default: "09:00" },
    waBusinessHoursEnd: { type: String, default: "20:00" },
    waOutsideHoursMessage: {
      type: String,
      default:
        "Thank you for your message. Our office hours are 9:00 AM - 8:00 PM (BST). We have logged your inquiry and will contact you as soon as we open.",
    },
    waConnectionStatus: {
      type: String,
      enum: ["not_configured", "configured", "connected", "error"],
      default: "not_configured",
    },
    waVerifiedName: { type: String, default: "" },
    waLastSyncAt: Date,
    waLastError: { type: String, default: "" },
    waLastErrorAt: Date,

    autoScoreEnabled: { type: Boolean, default: true },
    autoScheduleFollowUp: { type: Boolean, default: true },
    autoCreateDeal: { type: Boolean, default: true },
    urgentScoreThreshold: { type: Number, default: 75 },
    updatedBy: String,
  },
  { timestamps: true },
);

const CrmWebhookLogSchema = new Schema(
  {
    channel: {
      type: String,
      enum: ["facebook", "website", "public_form", "whatsapp", "whatsapp_organic", "whatsapp_ads", "test"],
      required: true,
    },
    status: { type: String, enum: ["processed", "duplicate", "ignored", "error"], default: "processed" },
    externalLeadId: String,
    leadId: { type: Schema.Types.ObjectId, ref: "Lead" },
    leadName: String,
    mobile: String,
    sourceLabel: String,
    mcpScore: Number,
    summary: String,
    errorDetail: String,
    eventCount: { type: Number, default: 1 },
  },
  { timestamps: true },
);
CrmWebhookLogSchema.index({ createdAt: -1 });

const CrmWhatsAppMessageSchema = new Schema(
  {
    leadId: { type: Schema.Types.ObjectId, ref: "Lead", index: true },
    customerId: { type: Schema.Types.ObjectId, ref: "Contact", index: true },
    wamid: { type: String, unique: true, sparse: true },
    waPhone: { type: String, required: true, index: true },
    normalizedPhone: { type: String, index: true },
    waPhoneNumberId: String,
    waBusinessNumber: String,
    profileName: String,
    direction: { type: String, enum: ["inbound", "outbound"], default: "inbound" },
    messageType: { type: String, default: "text" },
    text: String,
    mediaId: String,
    mediaMimeType: String,
    mediaFileName: String,
    mediaCaption: String,
    mediaSha256: String,
    referral: {
      sourceType: String,
      sourceId: String,
      sourceUrl: String,
      headline: String,
      body: String,
      ctwaClid: String,
      adId: String,
      adName: String,
      campaignName: String,
    },
    deliveryStatus: { type: String, default: "received" },
    assignedEmployeeName: String,
    isAutoReply: { type: Boolean, default: false },
    serviceIntent: String,
    timestamp: { type: Date, default: Date.now },
  },
  { timestamps: true },
);
CrmWhatsAppMessageSchema.index({ leadId: 1, timestamp: -1 });
CrmWhatsAppMessageSchema.index({ normalizedPhone: 1, timestamp: -1 });

const RecipeSchema = new Schema(
  {
    finishedProductId: { type: Schema.Types.ObjectId, ref: "Product" },
    finishedProductName: String,
    outputQty: { type: Number, default: 1 },
    ingredients: [
      {
        productId: { type: Schema.Types.ObjectId, ref: "Product" },
        name: String,
        qty: Number,
      },
    ],
    wastePercent: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

const CounterSchema = new Schema({
  key: { type: String, required: true, unique: true },
  seq: { type: Number, default: 0 },
});

const RoleSchema = new Schema(
  { name: { type: String, required: true }, permissions: [String] },
  { timestamps: true },
);

const CommissionAgentSchema = new Schema(
  {
    name: { type: String, required: true },
    mobile: String,
    commissionPercent: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

const CustomerGroupSchema = new Schema(
  {
    name: { type: String, required: true },
    discountPercent: { type: Number, default: 0 },
  },
  { timestamps: true },
);

const BrandSchema = new Schema({ name: { type: String, required: true } }, { timestamps: true });
const UnitSchema = new Schema(
  { name: { type: String, required: true }, shortName: String },
  { timestamps: true },
);

const ReturnItemSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, ref: "Product" },
    name: String,
    sku: String,
    description: String,
    qty: Number,
    unitPrice: Number,
    discount: Number,
    lineTotal: Number,
  },
  { _id: false },
);

const SellReturnSchema = new Schema(
  {
    returnNo: { type: String, required: true, unique: true },
    saleId: { type: Schema.Types.ObjectId, ref: "Sale" },
    customerId: { type: Schema.Types.ObjectId, ref: "Contact" },
    customerName: String,
    customerMobile: String,
    customerAddress: String,
    customerEmail: String,
    attention: String,
    challanNo: String,
    referenceNo: String,
    invoiceNo: String,
    locationId: { type: Schema.Types.ObjectId, ref: "Location" },
    terms: String,
    documentBody: String,
    note: String,
    items: [ReturnItemSchema],
    discount: { type: Number, default: 0 },
    grandTotal: { type: Number, default: 0 },
    paidAmount: { type: Number, default: 0 },
    dueAmount: { type: Number, default: 0 },
    payments: [PaymentSchema],
    status: { type: String, default: "Returned" },
    returnDate: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

const PurchaseReturnSchema = new Schema(
  {
    returnNo: { type: String, required: true, unique: true },
    purchaseId: { type: Schema.Types.ObjectId, ref: "Purchase" },
    supplierName: String,
    items: [ReturnItemSchema],
    grandTotal: { type: Number, default: 0 },
    returnDate: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

const ShipmentSchema = new Schema(
  {
    shipmentNo: { type: String, required: true, unique: true },
    saleId: { type: Schema.Types.ObjectId, ref: "Sale", index: true },
    invoiceNo: String,
    customerName: String,
    status: {
      type: String,
      enum: ["pending", "shipped", "delivered", "cancelled"],
      default: "pending",
    },
    shippingAddress: String,
    shippedDate: Date,
    referenceNo: String,
    items: {
      type: [
        {
          productId: { type: Schema.Types.ObjectId, ref: "Product" },
          name: String,
          sku: String,
          description: String,
          imageUrl: String,
          qty: Number,
          unit: String,
        },
      ],
      default: [],
    },
  },
  { timestamps: true },
);

const DiscountSchema = new Schema(
  {
    name: { type: String, required: true },
    discountType: { type: String, enum: ["fixed", "percentage"], default: "percentage" },
    value: { type: Number, default: 0 },
    startsAt: Date,
    endsAt: Date,
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

const PurchaseRequisitionSchema = new Schema(
  {
    reqNo: { type: String, required: true, unique: true },
    locationId: { type: Schema.Types.ObjectId, ref: "Location" },
    locationName: String,
    status: { type: String, enum: ["pending", "approved", "ordered"], default: "pending" },
    items: [{ productName: String, qty: Number }],
  },
  { timestamps: true },
);

const ExpenseCategorySchema = new Schema(
  { name: { type: String, required: true }, kind: { type: String, default: "expense" } },
  { timestamps: true },
);

const NotificationTemplateSchema = new Schema(
  {
    name: { type: String, required: true },
    type: { type: String, enum: ["email", "sms"], default: "email" },
    subject: String,
    body: String,
  },
  { timestamps: true },
);

const ProjectSchema = new Schema(
  {
    name: { type: String, required: true },
    status: { type: String, enum: ["open", "completed", "on_hold"], default: "open" },
    description: String,
    dueDate: Date,
  },
  { timestamps: true },
);

const ProductionSchema = new Schema(
  {
    productionNo: { type: String, required: true, unique: true },
    recipeId: { type: Schema.Types.ObjectId, ref: "Recipe" },
    productName: String,
    qty: { type: Number, default: 1 },
    productionDate: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

const MachineSchema = new Schema(
  {
    customerId: { type: Schema.Types.ObjectId, ref: "Contact", required: true },
    brand: String,
    model: String,
    serialNo: { type: String, unique: true, sparse: true },
    machineType: String,
    purchaseDate: Date,
    warrantyExpiryDate: Date,
    nextServiceDue: Date,
    siteName: String,
    siteLocation: String,
    siteAddress: String,
    notes: String,
    lat: Number,
    lng: Number,
    commissionedAt: Date,
    complimentaryPeriodKey: String,
    complimentaryServiceJobId: { type: Schema.Types.ObjectId, ref: "ServiceJob" },
  },
  { timestamps: true },
);
MachineSchema.index({ customerId: 1, nextServiceDue: 1 });
MachineSchema.index({ complimentaryServiceJobId: 1 }, { sparse: true });
MachineSchema.index({ complimentaryPeriodKey: 1 });

const AmcContractSchema = new Schema(
  {
    contractNo: { type: String, required: true, unique: true },
    customerId: { type: Schema.Types.ObjectId, ref: "Contact", required: true },
    machineId: { type: Schema.Types.ObjectId, ref: "Machine" },
    assignedTechnicianId: { type: Schema.Types.ObjectId, ref: "Technician" },
    startDate: Date,
    endDate: Date,
    cycleDays: { type: Number, default: 90 },
    amount: { type: Number, default: 0 },
    advanceAmount: { type: Number, default: 0 },
    dueAmount: { type: Number, default: 0 },
    visitsIncluded: { type: Number, default: 4 },
    visitsUsed: { type: Number, default: 0 },
    status: { type: String, enum: ["active", "expired", "cancelled"], default: "active" },
    contractType: {
      type: String,
      enum: ["comprehensive", "non_comprehensive", "semi_comprehensive"],
      default: "non_comprehensive",
    },
    billingFrequency: {
      type: String,
      enum: ["monthly", "quarterly", "half_yearly", "yearly", "one_time"],
      default: "quarterly",
    },
    siteAddress: String,
    buildingType: {
      type: String,
      enum: ["residential", "commercial", "hospital", "industrial", "mixed"],
      default: "residential",
    },
    contactPerson: String,
    contactPhone: String,
    emergencyResponseHours: { type: Number, default: 2 },
    resolutionTargetHours: { type: Number, default: 6 },
    serviceWindow: { type: String, default: "24/7" },
    partsIncluded: {
      type: String,
      enum: ["included", "excluded", "partial"],
      default: "excluded",
    },
    consumablesIncluded: {
      type: String,
      enum: ["included", "excluded"],
      default: "included",
    },
    breakdownVisitsIncluded: { type: String, default: "unlimited" },
    paymentTerms: String,
    nextVisitDate: Date,
    visitTime: String,
    autoRenew: { type: Boolean, default: false },
    exclusions: String,
    terminationTerms: String,
    notes: String,
  },
  { timestamps: true },
);
AmcContractSchema.index({ customerId: 1, status: 1 });
AmcContractSchema.index({ machineId: 1, status: 1 });
AmcContractSchema.index({ assignedTechnicianId: 1 });
AmcContractSchema.index({ nextVisitDate: 1 });

const TechnicianSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User" },
    employeeId: { type: Schema.Types.ObjectId, ref: "Contact" },
    name: { type: String, required: true },
    mobile: String,
    speciality: String,
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);
TechnicianSchema.index({ employeeId: 1 }, { unique: true, sparse: true });
TechnicianSchema.index({ userId: 1 }, { unique: true, sparse: true });

const ServiceJobItemSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, ref: "Product" },
    name: String,
    code: String,
    qty: { type: Number, required: true },
    unit: { type: String, default: "pcs" },
    unitPrice: { type: Number, required: true },
    lineTotal: { type: Number, required: true },
  },
  { _id: false },
);

const ServiceLineSchema = new Schema(
  {
    name: { type: String, required: true },
    code: String,
    qty: { type: Number, required: true, default: 1 },
    unit: { type: String, default: "job" },
    unitPrice: { type: Number, required: true, default: 0 },
    lineTotal: { type: Number, required: true, default: 0 },
  },
  { _id: false },
);

const ServiceJobSchema = new Schema(
  {
    jobNo: { type: String, required: true, unique: true },
    customerId: { type: Schema.Types.ObjectId, ref: "Contact", required: true },
    machineId: { type: Schema.Types.ObjectId, ref: "Machine" },
    technicianId: { type: Schema.Types.ObjectId, ref: "Technician" },
    technicianIds: [{ type: Schema.Types.ObjectId, ref: "Technician" }],
    jobKind: {
      type: String,
      enum: ["complaint", "scheduled", "emergency", "installation", "general"],
      default: "general",
    },
    equipmentType: String,
    status: {
      type: String,
      enum: [
        "pending",
        "in_progress",
        "completed",
        "delivered",
        "cancelled",
        "reported",
        "assigned",
        "resolved",
        "closed",
      ],
      default: "pending",
    },
    fieldStatus: {
      type: String,
      enum: ["assigned", "en_route", "on_site", "working", "completed"],
    },
    priority: {
      type: String,
      enum: ["low", "medium", "high", "urgent"],
      default: "medium",
    },
    issueDescription: { type: String, required: true },
    reportedBy: String,
    reportedAt: { type: Date, default: Date.now },
    scheduledDate: Date,
    siteName: String,
    siteLocation: String,
    siteAddress: String,
    lat: Number,
    lng: Number,
    checkInLat: Number,
    checkInLng: Number,
    checkInAccuracyM: Number,
    otpHash: String,
    otpExpiresAt: Date,
    otpVerifiedAt: Date,
    photos: [
      {
        url: { type: String, required: true },
        kind: { type: String, enum: ["site", "selfie", "checklist"], default: "site" },
        at: { type: Date, default: Date.now },
        by: { type: Schema.Types.ObjectId, ref: "User" },
      },
    ],
    symptom: String,
    diagnosis: String,
    resolution: String,
    customerConfirmation: String,
    supervisorNote: String,
    travelNotes: String,
    nextAction: String,
    labourHours: { type: Number, default: 0 },
    checkedInAt: Date,
    checkedOutAt: Date,
    durationMinutes: { type: Number, default: 0 },
    billable: { type: Boolean, default: false },
    checklist: [
      {
        item: { type: String, required: true },
        done: { type: Boolean, default: false },
        note: String,
      },
    ],
    readings: [
      {
        key: String,
        label: String,
        value: String,
        unit: String,
      },
    ],
    statusHistory: [
      {
        status: String,
        fieldStatus: String,
        note: String,
        changedAt: { type: Date, default: Date.now },
        changedBy: { type: Schema.Types.ObjectId, ref: "User" },
      },
    ],
    visitCharge: { type: Number, default: 0 },
    complimentary: { type: Boolean, default: false },
    serviceLines: [ServiceLineSchema],
    serviceLinesTotal: { type: Number, default: 0 },
    serviceCharges: { type: Number, default: 0 },
    parts: [ServiceJobItemSchema],
    partsTotal: { type: Number, default: 0 },
    completedAt: Date,
    discount: { type: Number, default: 0 },
    tax: { type: Number, default: 0 },
    grandTotal: { type: Number, default: 0 },
    paidAmount: { type: Number, default: 0 },
    dueAmount: { type: Number, default: 0 },
    payments: [PaymentSchema], // Re-uses PaymentSchema
    receivedDate: { type: Date, default: Date.now },
    expectedDeliveryDate: Date,
    deliveredDate: Date,
    warrantyDays: { type: Number, default: 0 },
    notes: String,
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);
ServiceJobSchema.index({ technicianId: 1, scheduledDate: 1 });
ServiceJobSchema.index({ technicianIds: 1, scheduledDate: 1 });
ServiceJobSchema.index({ complimentary: 1, scheduledDate: 1 });
ServiceJobSchema.index({ machineId: 1, complimentary: 1 });
ServiceJobSchema.index({ customerId: 1, scheduledDate: -1 });
ServiceJobSchema.index({ checkedInAt: 1 });
ServiceJobSchema.index({ scheduledDate: 1, status: 1 });
ServiceJobSchema.index({ jobKind: 1, status: 1 });
ServiceJobSchema.index({ machineId: 1, reportedAt: -1 });
ServiceJobSchema.pre("validate", function () {
  const raw = [this.technicianId, ...(Array.isArray(this.technicianIds) ? this.technicianIds : [])];
  const ids = [...new Set(raw.map((v) => (v ? String(v) : "")).filter(Boolean))];
  if (ids.length) {
    this.technicianId = new mongoose.Types.ObjectId(ids[0]);
    this.technicianIds = ids.map((id) => new mongoose.Types.ObjectId(id));
  }
});

const ActivityLogSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    userName: { type: String, required: true },
    action: { type: String, required: true }, // e.g., "Created", "Updated", "Deleted"
    entityType: { type: String, required: true }, // e.g., "Sale", "Product", "ServiceJob"
    entityId: { type: String },
    details: { type: String }, // e.g., "Invoice #101 created"
  },
  { timestamps: true }
);

export const User = models.User || model("User", UserSchema);
export const Location = models.Location || model("Location", LocationSchema);
export const Business = models.Business || model("Business", BusinessSchema);
export const Category = models.Category || model("Category", CategorySchema);
export const Product = models.Product || model("Product", ProductSchema);
export const ProductSupplier =
  models.ProductSupplier || model("ProductSupplier", ProductSupplierSchema);
export const Contact = models.Contact || model("Contact", ContactSchema);
export const Sale = models.Sale || model("Sale", SaleSchema);
export const Purchase = models.Purchase || model("Purchase", PurchaseSchema);
export const Expense = models.Expense || model("Expense", ExpenseSchema);
export const StockTransfer =
  models.StockTransfer || model("StockTransfer", StockTransferSchema);
export const StockAdjustment =
  models.StockAdjustment || model("StockAdjustment", StockAdjustmentSchema);
export const Account = models.Account || model("Account", AccountSchema);
export const AccountLedgerEntry =
  models.AccountLedgerEntry || model("AccountLedgerEntry", AccountLedgerEntrySchema);
export const LedgerAccount =
  models.LedgerAccount || model("LedgerAccount", LedgerAccountSchema);
export const JournalEntry =
  models.JournalEntry || model("JournalEntry", JournalEntrySchema);
export const CylinderMovement =
  models.CylinderMovement || model("CylinderMovement", CylinderMovementSchema);
export const Payslip = models.Payslip || model("Payslip", PayslipSchema);
export const EmployeeLeave = models.EmployeeLeave || model("EmployeeLeave", EmployeeLeaveSchema);
export const Attendance = models.Attendance || model("Attendance", AttendanceSchema);
export const EmployeeTask = models.EmployeeTask || model("EmployeeTask", EmployeeTaskSchema);
export const PaymentLedger = models.PaymentLedger || model("PaymentLedger", PaymentLedgerSchema);
export const Lead = models.Lead || model("Lead", LeadSchema);
export const CrmFollowUp = models.CrmFollowUp || model("CrmFollowUp", CrmFollowUpSchema);
export const CrmClient = models.CrmClient || model("CrmClient", CrmClientSchema);
export const CrmDeal = models.CrmDeal || model("CrmDeal", CrmDealSchema);
export const CrmCampaign = models.CrmCampaign || model("CrmCampaign", CrmCampaignSchema);
export const CrmIntegrationConfig =
  models.CrmIntegrationConfig || model("CrmIntegrationConfig", CrmIntegrationConfigSchema);
export const CrmWebhookLog =
  models.CrmWebhookLog || model("CrmWebhookLog", CrmWebhookLogSchema);
export const CrmWhatsAppMessage =
  models.CrmWhatsAppMessage || model("CrmWhatsAppMessage", CrmWhatsAppMessageSchema);
export const Recipe = models.Recipe || model("Recipe", RecipeSchema);
export const Counter = models.Counter || model("Counter", CounterSchema);
export const Role = models.Role || model("Role", RoleSchema);
export const CommissionAgent = models.CommissionAgent || model("CommissionAgent", CommissionAgentSchema);
export const CustomerGroup = models.CustomerGroup || model("CustomerGroup", CustomerGroupSchema);
export const Brand = models.Brand || model("Brand", BrandSchema);
export const Unit = models.Unit || model("Unit", UnitSchema);
export const SellReturn = models.SellReturn || model("SellReturn", SellReturnSchema);
export const PurchaseReturn = models.PurchaseReturn || model("PurchaseReturn", PurchaseReturnSchema);
export const Shipment = models.Shipment || model("Shipment", ShipmentSchema);
export const Discount = models.Discount || model("Discount", DiscountSchema);
export const PurchaseRequisition =
  models.PurchaseRequisition || model("PurchaseRequisition", PurchaseRequisitionSchema);
export const ExpenseCategory =
  models.ExpenseCategory ||
  model("ExpenseCategory", ExpenseCategorySchema, "categories");
export const NotificationTemplate =
  models.NotificationTemplate || model("NotificationTemplate", NotificationTemplateSchema);
export const Project = models.Project || model("Project", ProjectSchema);
export const Production = models.Production || model("Production", ProductionSchema);

export const Machine = models.Machine || model("Machine", MachineSchema);
export const AmcContract = models.AmcContract || model("AmcContract", AmcContractSchema);
export const Technician = models.Technician || model("Technician", TechnicianSchema);
export const ServiceJob = models.ServiceJob || model("ServiceJob", ServiceJobSchema);
export const ActivityLog = models.ActivityLog || model("ActivityLog", ActivityLogSchema);

// Hot-reload: compiled models keep the first schema. Patch new sale/challan fields.
try {
  for (const field of ["company", "product", "ownerName", "rating"] as const) {
    if (!Lead.schema.path(field)) Lead.schema.add({ [field]: String });
  }
  if (!User.schema.path("avatarUrl")) {
    User.schema.add({ avatarUrl: String });
  }
  if (!Business.schema.path("faviconUrl")) {
    Business.schema.add({ faviconUrl: String });
  }
  const saleItems = Sale.schema.path("items") as mongoose.Schema.Types.DocumentArray | undefined;
  if (saleItems?.schema && !saleItems.schema.path("description")) {
    saleItems.schema.add({ description: String });
  }
  if (saleItems?.schema && !saleItems.schema.path("imageUrl")) {
    saleItems.schema.add({ imageUrl: String });
  }
  for (const field of [
    "proposalNo",
    "quotationNo",
    "referenceNo",
    "salesOrderNo",
    "poNo",
    "subject",
    "attention",
    "documentBody",
    "terms",
    "customerEmail",
    "pfNo",
    "challanNo",
    "binNo",
  ] as const) {
    if (!Sale.schema.path(field)) Sale.schema.add({ [field]: String });
  }
  const saleStatus = Sale.schema.path("status") as mongoose.SchemaType & {
    enumValues?: string[];
    validators?: { type?: string; enumValues?: unknown[] }[];
  };
  if (saleStatus) {
    if (Array.isArray(saleStatus.enumValues) && !saleStatus.enumValues.includes("proposal")) {
      saleStatus.enumValues.push("proposal");
    }
    if (Array.isArray(saleStatus.validators)) {
      for (const v of saleStatus.validators) {
        if (v.type === "enum" && Array.isArray(v.enumValues) && !v.enumValues.includes("proposal")) {
          v.enumValues.push("proposal");
        }
      }
    }
  }
  for (const field of [
    "customerMobile",
    "customerAddress",
    "customerEmail",
    "attention",
    "challanNo",
    "referenceNo",
    "invoiceNo",
    "terms",
    "documentBody",
    "note",
    "status",
  ] as const) {
    if (!SellReturn.schema.path(field)) SellReturn.schema.add({ [field]: String });
  }
  if (!Sale.schema.path("sourceQuotationId")) {
    Sale.schema.add({ sourceQuotationId: { type: Schema.Types.ObjectId, ref: "Sale" } });
  }
  if (!Sale.schema.path("sourceProposalId")) {
    Sale.schema.add({ sourceProposalId: { type: Schema.Types.ObjectId, ref: "Sale" } });
  }
  if (!Sale.schema.path("poDate")) Sale.schema.add({ poDate: Date });
  const invPath = Sale.schema.path("invoiceNo") as mongoose.SchemaType | undefined;
  if (invPath) {
    if (typeof invPath.required === "function") invPath.required(false);
    (invPath as { isRequired?: boolean }).isRequired = false;
    const validators = (invPath as { validators?: { type?: string }[] }).validators;
    if (Array.isArray(validators)) {
      (invPath as { validators: { type?: string }[] }).validators = validators.filter(
        (v) => v.type !== "required",
      );
    }
  }
  if (!Shipment.schema.path("invoiceNo")) {
    Shipment.schema.add({ invoiceNo: String });
  }
  if (!Shipment.schema.path("referenceNo")) {
    Shipment.schema.add({ referenceNo: String });
  }
  if (!Shipment.schema.path("items")) {
    Shipment.schema.add({
      items: {
        type: [
          {
            productId: { type: Schema.Types.ObjectId, ref: "Product" },
            name: String,
            sku: String,
            description: String,
            imageUrl: String,
            qty: Number,
            unit: String,
          },
        ],
        default: [],
      },
    });
  }
  const shipItems = Shipment.schema.path("items") as mongoose.Schema.Types.DocumentArray | undefined;
  if (shipItems?.schema && !shipItems.schema.path("description")) {
    shipItems.schema.add({ description: String });
  }
  if (shipItems?.schema && !shipItems.schema.path("imageUrl")) {
    shipItems.schema.add({ imageUrl: String });
  }
  for (const field of [
    "location",
    "supplierName",
    "supplierContact",
    "supplierEmail",
    "supplierWhatsApp",
    "supplierWeChat",
    "supplierCurrencyName",
  ] as const) {
    if (!Contact.schema.path(field)) Contact.schema.add({ [field]: String });
  }
  if (!Product.schema.path("shippingCost")) {
    Product.schema.add({
      shippingCost: { type: Number, default: 0 },
      shippingCurrency: { type: String, enum: ["BDT", "USD", "RMB"], default: "BDT" },
      quantity: { type: Number, default: 0 },
      costPrice: { type: Number, default: 0 },
      buyingDate: Date,
      receivingDate: Date,
      supplierName: String,
      supplierAddress: String,
      supplierMobile: String,
      supplierWeChat: String,
      supplierWhatsApp: String,
      supplierLocation: String,
    });
  }
  if (!Purchase.schema.path("productName")) {
    Purchase.schema.add({
      productName: String,
      productDescription: String,
      categoryId: { type: Schema.Types.ObjectId, ref: "Category" },
      brand: String,
      quantity: { type: Number, default: 0 },
      buyingPrice: { type: Number, default: 0 },
      shippingCurrency: { type: String, enum: ["BDT", "USD", "RMB"], default: "BDT" },
      costPrice: { type: Number, default: 0 },
      supplierAddress: String,
      supplierMobile: String,
      supplierLocation: String,
      paymentMethod: String,
      paymentStatus: String,
    });
  }
  if (!ServiceJob.schema.path("visitCharge")) {
    ServiceJob.schema.add({ visitCharge: { type: Number, default: 0 } });
  }
  if (!ServiceJob.schema.path("serviceLinesTotal")) {
    ServiceJob.schema.add({ serviceLinesTotal: { type: Number, default: 0 } });
  }
  if (!ServiceJob.schema.path("completedAt")) {
    ServiceJob.schema.add({ completedAt: Date });
  }
  if (!ServiceJob.schema.path("checkedInAt")) {
    ServiceJob.schema.add({
      checkedInAt: Date,
      checkedOutAt: Date,
      durationMinutes: { type: Number, default: 0 },
    });
  }
  if (!ServiceJob.schema.path("siteAddress")) {
    ServiceJob.schema.add({
      siteName: String,
      siteLocation: String,
      siteAddress: String,
    });
  }
  if (!Machine.schema.path("siteAddress")) {
    Machine.schema.add({
      siteName: String,
      siteLocation: String,
      siteAddress: String,
    });
  }
  if (!ServiceJob.schema.path("serviceLines")) {
    ServiceJob.schema.add({
      serviceLines: {
        type: [
          {
            name: String,
            code: String,
            qty: Number,
            unit: String,
            unitPrice: Number,
            lineTotal: Number,
          },
        ],
        default: [],
      },
    });
  }
  if (!Contact.schema.path("houseRent")) {
    Contact.schema.add({
      houseRent: { type: Number, default: 0 },
      medical: { type: Number, default: 0 },
      conveyance: { type: Number, default: 0 },
      designation: String,
      department: String,
      joinDate: Date,
    });
  }
  if (!Contact.schema.path("incentive")) {
    Contact.schema.add({
      incentive: { type: Number, default: 0 },
      campaign: { type: Number, default: 0 },
      yearlyCollection: { type: Number, default: 0 },
    });
  }
  if (!Payslip.schema.path("periodKey")) {
    Payslip.schema.add({
      periodKey: String,
      houseRent: { type: Number, default: 0 },
      medical: { type: Number, default: 0 },
      conveyance: { type: Number, default: 0 },
      overtime: { type: Number, default: 0 },
      bonus: { type: Number, default: 0 },
      otherAllowance: { type: Number, default: 0 },
      advanceDeduction: { type: Number, default: 0 },
      tax: { type: Number, default: 0 },
      otherDeduction: { type: Number, default: 0 },
    });
  }
  if (!Payslip.schema.path("incentive")) {
    Payslip.schema.add({
      incentive: { type: Number, default: 0 },
      campaign: { type: Number, default: 0 },
      yearlyCollection: { type: Number, default: 0 },
    });
  }
  if (!Business.schema.path("payrollDeductionPercent")) {
    Business.schema.add({ payrollDeductionPercent: { type: Number, default: 0 } });
  }
  if (!Payslip.schema.path("expenseId")) {
    Payslip.schema.add({
      paymentMethod: String,
      expenseId: { type: Schema.Types.ObjectId, ref: "Expense" },
      paidBy: { type: Schema.Types.ObjectId, ref: "User" },
    });
  }
  if (!Contact.schema.path("fatherName")) {
    Contact.schema.add({
      fatherName: String,
      motherName: String,
      dateOfBirth: Date,
      gender: String,
      bloodGroup: String,
      presentAddress: String,
      permanentAddress: String,
      emergencyName: String,
      emergencyPhone: String,
      bankName: String,
      bankAccount: String,
      bankRouting: String,
      userId: { type: Schema.Types.ObjectId, ref: "User" },
    });
  }
  if (!Contact.schema.path("contactPerson")) {
    Contact.schema.add({
      contactPerson: String,
      whatsapp: String,
    });
  }
  if (!Contact.schema.path("nidFrontUrl")) {
    Contact.schema.add({
      nidFrontUrl: String,
      nidBackUrl: String,
      certificates: [
        {
          title: { type: String, default: "Certificate" },
          url: { type: String, required: true },
          at: { type: Date, default: Date.now },
        },
      ],
    });
  }
  if (!Contact.schema.path("workType")) {
    Contact.schema.add({
      workType: { type: String, enum: ["field", "office", "both"] },
      speciality: String,
    });
  }
  if (!Technician.schema.path("employeeId")) {
    Technician.schema.add({ employeeId: { type: Schema.Types.ObjectId, ref: "Contact" } });
  }
  if (!ServiceJob.schema.path("technicianIds")) {
    ServiceJob.schema.add({ technicianIds: [{ type: Schema.Types.ObjectId, ref: "Technician" }] });
  }
  if (!ServiceJob.schema.path("complimentary")) {
    ServiceJob.schema.add({ complimentary: { type: Boolean, default: false } });
  }
  ServiceJob.schema.index({ jobKind: 1, status: 1 });
  ServiceJob.schema.index({ machineId: 1, reportedAt: -1 });
  if (!Machine.schema.path("commissionedAt")) {
    Machine.schema.add({
      commissionedAt: Date,
      complimentaryPeriodKey: String,
      complimentaryServiceJobId: { type: Schema.Types.ObjectId, ref: "ServiceJob" },
    });
  }
  if (!CrmFollowUp.schema.path("houseId")) {
    CrmFollowUp.schema.add({
      houseId: { type: Schema.Types.ObjectId, ref: "Contact" },
      kind: { type: String, enum: ["lead", "client"], default: "lead" },
    });
  }
  if (!Lead.schema.path("normalizedPhone")) {
    Lead.schema.add({
      normalizedPhone: { type: String, index: true },
      whatsappMessageCount: { type: Number, default: 0 },
      lastInboundMessageAt: Date,
      waWelcomeSentAt: Date,
      isReturningCustomer: { type: Boolean, default: false },
      adReferral: {
        sourceType: String,
        sourceId: String,
        sourceUrl: String,
        headline: String,
        body: String,
        ctwaClid: String,
        adId: String,
        adName: String,
        campaignName: String,
      },
    });
  }
  if (!CrmIntegrationConfig.schema.path("whatsappEnabled")) {
    CrmIntegrationConfig.schema.add({
      whatsappEnabled: { type: Boolean, default: false },
      waWabaId: { type: String, default: "" },
      waPhoneNumberId: { type: String, default: "" },
      waBusinessNumber: { type: String, default: "" },
      waMetaAppId: { type: String, default: "" },
      waAppSecretEnc: { type: String, default: "" },
      waAccessTokenEnc: { type: String, default: "" },
      waVerifyToken: { type: String, default: "" },
      waDefaultRating: { type: String, enum: ["hot", "warm", "cold"], default: "hot" },
      waDefaultStatus: { type: String, default: "new" },
      waAutoFollowUpHours: { type: Number, default: 1 },
      waOwnerName: { type: String, default: "" },
      waOwnerId: { type: String, default: "" },
      waAutoAssignEnabled: { type: Boolean, default: true },
      waRoundRobinIndex: { type: Number, default: 0 },
      waAutoReplyEnabled: { type: Boolean, default: false },
      waWelcomeMessageBn: { type: String, default: "" },
      waWelcomeMessageEn: { type: String, default: "" },
      waBusinessHoursStart: { type: String, default: "09:00" },
      waBusinessHoursEnd: { type: String, default: "20:00" },
      waOutsideHoursMessage: { type: String, default: "" },
      waConnectionStatus: {
        type: String,
        enum: ["not_configured", "configured", "connected", "error"],
        default: "not_configured",
      },
      waVerifiedName: { type: String, default: "" },
      waLastSyncAt: Date,
      waLastError: { type: String, default: "" },
      waLastErrorAt: Date,
    });
  }
  const logCh = CrmWebhookLog.schema.path("channel") as mongoose.SchemaType & {
    enumValues?: string[];
    validators?: { type?: string; enumValues?: unknown[] }[];
  };
  if (logCh) {
    for (const extra of ["whatsapp", "whatsapp_organic", "whatsapp_ads"]) {
      if (Array.isArray(logCh.enumValues) && !logCh.enumValues.includes(extra)) {
        logCh.enumValues.push(extra);
      }
      if (Array.isArray(logCh.validators)) {
        for (const v of logCh.validators) {
          if (v.type === "enum" && Array.isArray(v.enumValues) && !v.enumValues.includes(extra)) {
            v.enumValues.push(extra);
          }
        }
      }
    }
  }
  if (!PaymentLedger.schema.path("docModel")) {
    PaymentLedger.schema.add({
      docModel: { type: String, enum: ["Sale", "ServiceJob", "Purchase"] },
    });
  }
  if (!CrmClient.schema.path("contactId")) {
    CrmClient.schema.add({ contactId: { type: Schema.Types.ObjectId, ref: "Contact" } });
  }
  if (!AmcContract.schema.path("contractType")) {
    AmcContract.schema.add({
      assignedTechnicianId: { type: Schema.Types.ObjectId, ref: "Technician" },
      advanceAmount: { type: Number, default: 0 },
      dueAmount: { type: Number, default: 0 },
      contractType: {
        type: String,
        enum: ["comprehensive", "non_comprehensive", "semi_comprehensive"],
        default: "non_comprehensive",
      },
      billingFrequency: {
        type: String,
        enum: ["monthly", "quarterly", "half_yearly", "yearly", "one_time"],
        default: "quarterly",
      },
      siteAddress: String,
      buildingType: {
        type: String,
        enum: ["residential", "commercial", "hospital", "industrial", "mixed"],
        default: "residential",
      },
      contactPerson: String,
      contactPhone: String,
      emergencyResponseHours: { type: Number, default: 2 },
      serviceWindow: { type: String, default: "24/7" },
      paymentTerms: String,
      nextVisitDate: Date,
      visitTime: String,
    });
  }
  if (!AmcContract.schema.path("partsIncluded")) {
    AmcContract.schema.add({
      resolutionTargetHours: { type: Number, default: 6 },
      partsIncluded: {
        type: String,
        enum: ["included", "excluded", "partial"],
        default: "excluded",
      },
      consumablesIncluded: {
        type: String,
        enum: ["included", "excluded"],
        default: "included",
      },
      breakdownVisitsIncluded: { type: String, default: "unlimited" },
      autoRenew: { type: Boolean, default: false },
      exclusions: String,
      terminationTerms: String,
    });
  }
} catch (err) {
  console.error("[models] schema patch skipped", err);
}

export async function nextSeq(key: string, startAfter = 0) {
  if (startAfter > 0) {
    const exists = await Counter.findOne({ key });
    if (!exists) {
      try {
        await Counter.create({ key, seq: startAfter });
      } catch {
        /* concurrent insert */
      }
    }
  }
  const doc = await Counter.findOneAndUpdate(
    { key },
    { $inc: { seq: 1 } },
    { upsert: true, new: true },
  );
  return doc.seq as number;
}

export type { mongoose };
