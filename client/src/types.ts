export type BillItem = {
  id?: string;
  productName: string;
  mobileCatalogId?: string | null;
  stockItemId?: string | null;
  /** Sent by admins on New Bill: the phone's repairing cost. */
  repairCost?: number | null;
  platform?: "IOS" | "ANDROID" | "ACCESSORY" | null;
  color?: string | null;
  storage?: string | null;
  ram?: string | null;
  condition?: "NEW" | "USED" | null;
  quantity: number;
  rate: number;
  gstPercent: number;
  amount?: number;
  imei1?: string | null;
  imei2?: string | null;
  serialNumber?: string | null;
  warrantyMonths?: number | null;
  /** "BOX,CHARGER" — handed to the buyer with this phone. */
  includedAccessories?: string | null;
};

export type DuePayment = {
  id: string;
  amount: number;
  method: string;
  kind: string;
  paidAt: string;
  note?: string | null;
};

export type BillExchangeItem = {
  model: string;
  platform: "IOS" | "ANDROID";
  color: string;
  storage: string;
  ram?: string | null;
  imei1: string;
  value: number;
  notes?: string | null;
  stockItemId?: string | null;
  stockStatus?: string | null;
  soldBillId?: string | null;
  soldInvoiceNumber?: string | null;
  accessories?: ExchangeAccessory[];
  /** Photos of the phone taken at exchange. */
  photoIds?: string[];
};

export type ExchangeAccessoryKey = "BOX" | "CHARGER" | "CABLE" | "BILL";

export type ExchangeAccessory = {
  key: ExchangeAccessoryKey;
  status: "GIVEN" | "PENDING";
  receivedAt?: string | null;
};

export type PendingAccessoryBill = {
  billId: string;
  invoiceNumber: string;
  billDate: string;
  customerName: string;
  customerPhone: string;
  pendingCount: number;
  phones: Array<{
    itemIndex: number;
    model: string;
    platform: "IOS" | "ANDROID";
    color: string;
    storage: string;
    ram?: string | null;
    imei1: string;
    pending: ExchangeAccessoryKey[];
  }>;
};

export type PendingAccessoriesSummary = {
  billCount: number;
  itemCount: number;
  bills: PendingAccessoryBill[];
};

export type BillPurchaseHistoryItem = {
  billItemId: string;
  productName: string;
  platform?: string | null;
  imei?: string | null;
  serialNumber?: string | null;
  supplier: {
    id: string;
    name: string;
    phone?: string | null;
    isExchange?: boolean;
  } | null;
  purchaseDate: string;
  /** Purchase price + repairing cost. */
  costPrice: number;
  stockItemId?: string;
  /** NEW | USED: repairing cost is only for second-hand phones. */
  condition?: string;
  purchasePrice?: number;
  repairCost?: number;
  repairNote?: string | null;
  /** "Given as replacement" / "Replaced · sent back to supplier" … */
  label?: string;
};

export type Bill = {
  id: string;
  invoiceNumber: string;
  billDate: string;
  customerName: string;
  customerPhone: string;
  customerAddress?: string | null;
  notes?: string | null;
  withGst?: boolean;
  subtotal: number;
  gstAmount: number;
  grandTotal: number;
  payableAmount: number;
  companyDiscount?: number;
  cashAmount: number;
  /** Who has this bill's cash. */
  cashHolder?: string | null;
  onlineAmount: number;
  cardAmount?: number;
  financeAmount: number;
  financeCompanyId?: string | null;
  financeCompanyName?: string | null;
  financeAmount2?: number;
  financeCompanyId2?: string | null;
  financeCompanyName2?: string | null;
  financeReceived: boolean;
  financeReceivedAt?: string | null;
  financeReceived2?: boolean;
  financeReceivedAt2?: string | null;
  isExchange: boolean;
  exchangeModel?: string | null;
  exchangePlatform?: "IOS" | "ANDROID" | string | null;
  exchangeColor?: string | null;
  exchangeStorage?: string | null;
  exchangeRam?: string | null;
  exchangeImei1?: string | null;
  exchangeImei2?: string | null;
  exchangeSerial?: string | null;
  exchangeValue?: number | null;
  exchangeCashReturn?: number;
  exchangeNotes?: string | null;
  exchangeMobileCatalogId?: string | null;
  exchangeItems?: BillExchangeItem[];
  /** Purchase provenance for stock-linked line items (bill detail only). */
  purchaseHistory?: BillPurchaseHistoryItem[];
  /** Products on this bill sent back to the supplier (replaced / returned). */
  productReturns?: BillProductReturn[];
  dueAmount: number;
  dueDate?: string | null;
  dueSettled: boolean;
  /** Admin-only due, hidden from staff on the dues page. */
  duePrivate?: boolean;
  dueSettledMethod?: string | null;
  dueSettledAt?: string | null;
  isPartialPaid?: boolean;
  createdByUserId?: string | null;
  createdByName?: string | null;
  createdByRole?: "ADMIN" | "STAFF" | string | null;
  items: BillItem[];
  duePayments?: DuePayment[];
  createdAt: string;
  updatedAt: string;
};

export type BonusBrand = "VIVO" | "OPPO" | "APPLE" | "OTHERS";
export type ProfitBonusEntry = {
  id: string;
  brand: BonusBrand;
  amount: number;
  note: string | null;
  createdByName: string | null;
  entryDate: string;
};

export type AnalyticsSummary = {
  profitBonuses?: ProfitBonusEntry[];
  period: "today" | "yesterday" | "week" | "month" | "all" | "custom";
  periodLabel: string;
  from: string | null;
  to: string | null;
  summary: {
    sales: number;
    payable: number;
    cash: number;
    online: number;
    card: number;
    finance: number;
    due: number;
    /** Dues paid in the period; already counted in cash / online / card. */
    dueReceived: { total: number; cash: number; online: number; card: number };
    bills: number;
    collected: number;
    mixTotal: number;
    cost: number;
    profit: number;
    /** Brand bonus already counted inside `profit`. */
    bonusProfit?: number;
    accessoriesRevenue?: number;
    accessoriesSold?: number;
    shares: {
      cash: number;
      online: number;
      card: number;
      finance: number;
      due: number;
    };
  };
  today: {
    sales: number;
    cash: number;
    online: number;
    card: number;
    finance: number;
    due: number;
    bills: number;
  };
  vsPrevious: {
    mixTotalChangePct: number | null;
    label: string | null;
  };
  outstandingDue: {
    amount: number;
    count: number;
    oldestDueDays: number | null;
  };
  stockOnHand: {
    count: number;
    value: number;
  };
  exchangeIntake?: {
    count: number;
    value: number;
  };
  purchaseHistory?: {
    count: number;
    value: number;
  };
  customerPayouts?: {
    count: number;
    value: number;
  };
  /** Sales, plus Replace / Return entries made in the period. */
  periodBills: Array<{
    /** Bill to open. */
    id: string;
    /** Unique row key (return entries share their bill's id). */
    entryId?: string;
    kind?: "SALE" | "REPLACED" | "RETURNED";
    refundMethod?: "cash" | "online";
    invoiceNumber: string;
    customerName: string;
    customerPhone: string;
    billDate: string;
    productLabel: string;
    costPrice: number;
    sellingPrice: number;
    companyDiscount?: number;
    exchangeValue?: number;
    profit: number;
    /** Accessories sold together with the phone. */
    addOns?: { name: string; price: number }[];
  }>;
  /** Accessories sold on their own (no phone on the bill), one row per item per bill. */
  accessorySales?: AccessorySaleRow[];
  paymentSources?: Array<{
    /** Bill id. */
    id: string;
    /** Unique row key (a due payment's id for DUE_RECEIVED rows). */
    entryId?: string;
    /** SALE: paid when billed. DUE_RECEIVED: a due paid on `paidAt`. */
    kind?: "SALE" | "DUE_RECEIVED";
    /** DUE_RECEIVED for a person's due with no bill behind it. */
    noBill?: boolean;
    paidAt?: string | null;
    invoiceNumber: string;
    customerName: string;
    billDate: string;
    billTotal: number;
    cashAmount: number;
    onlineAmount: number;
    cardAmount: number;
    financeAmount: number;
    financeLabel?: string | null;
    dueAmount: number;
    dueDate?: string | null;
  }>;
};

export type AnalyticsExchangeItem = {
  id: string;
  purchaseId: string;
  purchaseDate: string;
  invoiceNumber: string;
  billId: string | null;
  customerName: string;
  customerPhone: string | null;
  supplierId: string;
  mobileName: string;
  color: string;
  storage: string;
  ram: string;
  platform: string;
  condition: string;
  imei: string | null;
  serialNumber: string | null;
  value: number;
  status: string;
};

/** One day (or month) of the Analytics monthly trend. */
export type TrendTotals = {
  sales: number;
  profit: number;
  collected: number;
  bills: number;
  phones: number;
};

export type TrendMonth = TrendTotals & {
  /** "2026-11" */
  key: string;
  days: Array<TrendTotals & { date: string }>;
};

export type MonthlyTrend = {
  /** India date today, "2026-11-21". */
  today: string;
  /** Oldest first, the current month last. */
  months: TrendMonth[];
};

/** A phone sold (or a Replace / Return entry), for the staff Analytics page: no cost or profit. */
export type StaffSaleRow = {
  /** Bill to open. */
  id: string;
  entryId: string;
  kind: "SALE" | "REPLACED" | "RETURNED";
  refundMethod: "cash" | "online" | null;
  invoiceNumber: string;
  customerName: string;
  customerPhone: string;
  billDate: string;
  productLabel: string;
  /** What the customer paid for the phone (negative for a refund). */
  sellingPrice: number;
  exchangeValue: number;
};

export type StaffSalesSummary = {
  period: "today" | "yesterday" | "all";
  periodLabel: string;
  soldCount: number;
  soldTotal: number;
  items: StaffSaleRow[];
};

/** An exchange mobile on the Exchange page (everyone; no prices). */
export type ExchangeMobile = Omit<AnalyticsExchangeItem, "purchaseId" | "supplierId" | "value">;

export type ExchangeMobilesSummary = {
  period: "today" | "yesterday" | "all";
  periodLabel: string;
  count: number;
  items: ExchangeMobile[];
};

export type AnalyticsExchangesSummary = {
  period: "today" | "yesterday" | "week" | "month" | "all" | "custom";
  periodLabel: string;
  from: string | null;
  to: string | null;
  count: number;
  totalValue: number;
  items: AnalyticsExchangeItem[];
};

/** A mobile bought from a supplier (Analytics → Purchase history). */
export type AnalyticsPurchaseItem = {
  id: string;
  purchaseId: string;
  purchaseDate: string;
  supplierId: string;
  supplierName: string;
  mobileName: string;
  color: string;
  storage: string;
  ram: string;
  platform: string;
  condition: string;
  imei: string | null;
  serialNumber: string | null;
  price: number;
  status: string;
};

export type AnalyticsPurchasesSummary = {
  period: "today" | "yesterday" | "week" | "month" | "all" | "custom";
  periodLabel: string;
  from: string | null;
  to: string | null;
  count: number;
  totalValue: number;
  items: AnalyticsPurchaseItem[];
};

/** Money given back to a customer (Analytics → Money given to customers). */
export type AnalyticsCustomerPayout = {
  id: string;
  /** Bill to open; null when the bill no longer exists. */
  billId: string | null;
  invoiceNumber: string;
  customerName: string;
  customerPhone: string;
  date: string;
  /** EXCHANGE: cash return / extra exchange value. RETURN: refund for a returned item. */
  reason: "EXCHANGE" | "RETURN";
  cashReturn: number;
  extraExchange: number;
  amount: number;
  method: "cash" | "online" | null;
  detail: string;
};

export type AnalyticsCustomerPayoutsSummary = {
  period: "today" | "yesterday" | "week" | "month" | "all" | "custom";
  periodLabel: string;
  from: string | null;
  to: string | null;
  count: number;
  totalAmount: number;
  items: AnalyticsCustomerPayout[];
};

export type FinanceCompany = {
  id: string;
  name: string;
  createdAt: string;
};

export type MobileCatalog = {
  id: string;
  name: string;
  platform: "IOS" | "ANDROID";
  condition: "NEW" | "USED";
  color: string;
  storage: string;
  ram: string;
  createdAt: string;
};

/** Stock search catalog (no color). */
export type PhoneModel = {
  id: string;
  platform: "IOS" | "ANDROID";
  name: string;
  storage: string;
  ram: string;
};

export type StockItem = {
  id: string;
  /** Money spent repairing this phone: part of its cost (admin). */
  repairCost?: number;
  repairNote?: string | null;
  kind?: "MOBILE" | "ACCESSORY" | string;
  condition: "NEW" | "USED";
  platform: "IOS" | "ANDROID" | "ACCESSORY" | string;
  mobileName: string;
  storage: string;
  ram: string;
  color: string;
  imei: string | null;
  serialNumber?: string | null;
  purchasePrice: number;
  /** Second hand: what came with it from the seller, "BOX,CHARGER". */
  /** Second hand from an exchange: the photos taken then. */
  photoIds?: string[];
  /** Photos shown on the customer website. */
  sitePhotoIds?: string[];
  receivedAccessories?: string | null;
  suppliers: string[];
  supplierId?: string | null;
  supplierName?: string | null;
  /** True when the linked supplier is from a customer phone exchange. */
  supplierIsExchange?: boolean;
  /** How this unit entered stock — exchange or customer return. */
  intakeKind?: "exchange" | "return" | null;
  status: "AVAILABLE" | "SOLD" | string;
  createdByUserId?: string | null;
  createdByName?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type Supplier = {
  id: string;
  name: string;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
  purchaseCount: number;
  totalPurchased: number;
  totalPaid: number;
  outstanding: number;
  /** Purchase price of units returned to this supplier. */
  totalReturned?: number;
  /** Return credit not yet used against a purchase (supplier owes us). */
  supplierCredit?: number;
  stockAvailable: number;
  stockSold: number;
  /** Total units purchased from this supplier (available + sold). */
  stockPurchased: number;
  /** True when this party is a customer who gave a phone in exchange. */
  isExchange?: boolean;
  hasExchangeIntake?: boolean;
  hasReturnIntake?: boolean;
};

export type SupplierPayment = {
  id: string;
  supplierId: string;
  amount: number;
  method: string;
  paidAt: string;
  note?: string | null;
  createdAt: string;
};

export type PurchaseStockRef = {
  id: string;
  mobileName: string;
  imei: string | null;
  serialNumber?: string | null;
  purchasePrice: number;
  status: string;
  color?: string;
  storage?: string;
  ram?: string;
  platform?: string;
  kind?: string | null;
  condition?: string;
  soldBillId?: string | null;
  soldInvoiceNumber?: string | null;
  soldCustomerName?: string | null;
  /** Given to a customer as a replacement (Replace product). */
  givenAsReplacement?: boolean;
  /** Sent back to the supplier after being sold. */
  returned?: {
    createdAt: string;
    note: string | null;
    invoiceNumber: string | null;
    billId: string | null;
  } | null;
  /** Selling price from the sale bill — admin only. */
  soldPrice?: number | null;
};

export type Purchase = {
  id: string;
  supplierId: string;
  purchaseDate: string;
  note?: string | null;
  totalAmount: number;
  condition: "NEW" | "USED" | string;
  paidAt?: string | null;
  /** Paid so far while not fully paid (part payments). */
  paidAmount?: number;
  createdByUserId?: string | null;
  createdByName?: string | null;
  createdAt: string;
  supplier?: { id: string; name: string };
  items: Array<{
    id: string;
    stockItemId: string;
    stockItem: PurchaseStockRef;
  }>;
};

/** A purchased mobile (in stock or sold) with where it came from. */
export type SupplierMobile = {
  id: string;
  mobileName: string;
  platform: string;
  condition: "NEW" | "USED" | string;
  storage: string;
  ram: string;
  color: string;
  imei: string | null;
  serialNumber: string | null;
  status: "AVAILABLE" | "SOLD" | string;
  /** Null for staff — purchase amounts are admin only. */
  purchasePrice: number | null;
  purchaseDate: string;
  supplier: { id: string; name: string } | null;
  sale: { billId: string; invoiceNumber: string } | null;
  returned?: boolean;
  purchase: { id: string; supplierId: string } | null;
};

export type SupplierDetail = Supplier & {
  purchases: Purchase[];
  payments?: SupplierPayment[];
  stockItems: StockItem[];
};

export type StockHistory = {
  stock: StockItem;
  purchase: {
    id: string;
    purchaseDate: string;
    note?: string | null;
    supplier: { id: string; name: string; isExchange?: boolean };
  } | null;
  supplier: { id: string; name: string; isExchange?: boolean } | null;
  sale: {
    billId: string;
    invoiceNumber: string;
    billDate: string;
    customerName: string;
    customerPhone: string;
  } | null;
};

/** IMEI trace for supplier search — any stock status. */
export type StockImeiTrace = {
  stock: StockItem;
  supplier: {
    id: string;
    name: string;
    phone?: string | null;
    isExchange?: boolean;
  } | null;
  purchaseDate: string;
  costPrice: number;
  sale: {
    billId: string;
    invoiceNumber: string;
    billDate: string;
    customerName: string;
    customerPhone: string;
    sellingPrice: number;
  } | null;
};

export type DueItem = {
  id: string;
  invoiceNumber: string;
  customerName: string;
  customerPhone: string;
  dueAmount: number;
  dueDate: string | null;
  billDate: string;
  grandTotal?: number;
  payableAmount?: number;
  isPartialPaid?: boolean;
  /** Paid so far against this due (part payments). */
  paidTotal?: number;
  productLabels?: string[];
  imeiNumbers?: string[];
  duePrivate?: boolean;
  /** Khata entry with no purchase (added from the Dues "+"). Its dueAmount
   *  can be below 0: they paid first, you'll give it back. */
  noPurchase?: boolean;
};

/** Dues page, Supplier tab: what you owe a supplier (below 0 = advance). */
export type SupplierDueRow = {
  id: string;
  name: string;
  phone: string | null;
  outstanding: number;
  advance: number;
  purchaseCount: number;
  /** Everything bought from them (for the paid share on the card). */
  totalPurchased: number;
  lastPurchaseDate: string | null;
};

/** A supplier's account: purchases (you got), payments / returns (you gave). */
export type SupplierLedger = {
  id: string;
  name: string;
  phone: string | null;
  outstanding: number;
  advance: number;
  supplierCredit: number;
  totalPurchased: number;
  purchaseCount: number;
  undoPaymentId: string | null;
  /** The newest purchase added by amount on Dues: can be edited / undone. */
  undoGotId: string | null;
  entries: Array<{
    key: string;
    kind: "purchase" | "payment" | "return" | "got";
    date: string;
    particulars: string;
    detail: string;
    qty: number | null;
    got: number;
    gave: number;
    paidNote: string | null;
    method: string | null;
    paymentId: string | null;
    purchaseId: string | null;
    gotId: string | null;
    /** Can be edited or deleted */
    editable?: boolean;
    balanceAfter: number;
  }>;
};

/** New Bill → Due: this phone's other dues and how it paid before. */
export type DueHistory = {
  pending: number;
  pendingCount: number;
  advance: number;
  maxDaysLate: number;
  openBills: Array<{ invoiceNumber: string | null; dueAmount: number; daysLate: number }>;
  paidBefore: {
    count: number;
    withDate: number;
    onTime: number;
    late: number;
    avgDaysLate: number;
    maxDaysLate: number;
    last: { invoiceNumber: string; delayDays: number; paidAt: string } | null;
  };
};

/** A due that's back to 0 (not on the list), found by search. */
export type ClearedDueItem = {
  id: string;
  invoiceNumber: string;
  customerName: string;
  customerPhone: string;
  billDate: string;
  dueSettledAt: string | null;
  duePrivate: boolean;
  noPurchase: boolean;
  paidTotal: number;
  productLabels: string[];
};

/** One customer due with its payment history (GET /dues/:id). */
export type CustomerDueDetail = {
  id: string;
  duePrivate?: boolean;
  /** Khata entry with no purchase: no bill row, balance can go below 0. */
  noPurchase?: boolean;
  /** They paid more than they owe: you'll give this back (khata entries). */
  advance?: number;
  invoiceNumber: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string | null;
  billDate: string;
  billTotal: number;
  products: Array<{ label: string; ids: string[] }>;
  originalDue: number;
  paidTotal: number;
  pending: number;
  settled: boolean;
  dueDate: string | null;
  settledAt: string | null;
  /** Days after the promised date (today if pending, clear date if settled). */
  delayDays: number | null;
  payments: Array<{
    id: string;
    paidAt: string;
    amount: number;
    method: string;
    methodLabel: string;
    kind: string;
    note: string | null;
    balanceAfter: number;
    delayDays: number | null;
  }>;
  /** Left unpaid when the bill was made. */
  creditAtSale: number;
  /** All "You gave" entries added later. */
  givenTotal: number;
  /** Ledger, oldest first: the bill, then "You gave" / "You got" by date. */
  entries: Array<{
    id: string;
    kind: "bill" | "gave" | "got";
    date: string;
    amount: number;
    note: string | null;
    method: string | null;
    methodLabel: string | null;
    delayDays: number | null;
    balanceAfter: number;
    /** Photos kept with this "You gave" / "You got" entry. */
    photoIds?: string[];
    /** Combined ledger only: which bill the row is from. */
    billId?: string;
    invoiceNumber?: string;
    billTotal?: number;
    productLabel?: string;
  }>;
  /** Set on a customer's combined ledger (all dues of one mobile number). */
  person?: {
    phone: string;
    bills: Array<{
      id: string;
      invoiceNumber: string;
      noPurchase: boolean;
      billDate: string;
      balance: number;
    }>;
  };
};

export type DuesSummary = {
  period: "today" | "tomorrow" | "yesterday" | "past_due" | "future_due" | "all";
  periodLabel: string;
  totalDue: number;
  /** Khata entries that paid first: you'll give this back. */
  totalAdvance?: number;
  count: number;
  dues: DueItem[];
};

export type FinanceDueItem = {
  id: string;
  invoiceNumber: string;
  billDate: string;
  customerName: string;
  customerPhone: string;
  financeAmount: number;
  financeCompanyName?: string | null;
  financeAmount2?: number;
  financeCompanyName2?: string | null;
  financeReceived: boolean;
  financeReceivedAt?: string | null;
  financeReceived2?: boolean;
  financeReceivedAt2?: string | null;
  pendingFinanceAmount?: number;
  productLabels?: string[];
  imeiNumbers?: string[];
};

export type FinanceDuesSummary = {
  totalFinanceDue: number;
  count: number;
  dues: FinanceDueItem[];
};

export type CreateBillPayload = {
  customerName: string;
  customerPhone: string;
  customerAddress?: string | null;
  notes?: string | null;
  billDate?: string | null;
  withGst?: boolean;
  items: BillItem[];
  useCash: boolean;
  useOnline: boolean;
  useCard: boolean;
  useFinance: boolean;
  cashAmount: number;
  /** Who has the cash (required when cash is taken). */
  cashHolder?: string | null;
  onlineAmount: number;
  cardAmount: number;
  financeAmount: number;
  financeCompanyId?: string | null;
  financeCompanyName?: string | null;
  financeAmount2?: number;
  financeCompanyId2?: string | null;
  financeCompanyName2?: string | null;
  isExchange?: boolean;
  exchangeModel?: string | null;
  exchangePlatform?: "IOS" | "ANDROID" | null;
  exchangeColor?: string | null;
  exchangeStorage?: string | null;
  exchangeRam?: string | null;
  exchangeImei1?: string | null;
  exchangeImei2?: string | null;
  exchangeSerial?: string | null;
  exchangeValue?: number | null;
  exchangeNotes?: string | null;
  exchangeItems?: BillExchangeItem[];
  exchangeCashReturn?: number;
  dueDate?: string | null;
  duePrivate?: boolean;
  companyDiscount?: number;
};

export type AuthUser = {
  id: string;
  phone: string;
  name: string;
  role: "ADMIN" | "STAFF";
  /** Signed in with the demo number: separate demo data. */
  demo?: boolean;
  /** May edit GST invoices (admins, and the staff numbers allowed). */
  canEditGst?: boolean;
};

/** A login as the Manage users page sees it (admin only). */
export type ManagedUser = AuthUser & {
  blocked: boolean;
  createdAt: string;
};

export type BillProductReturn = {
  billItemId: string | null;
  stockItemId: string;
  note: string | null;
  createdAt: string;
  createdByName: string | null;
  /** REPLACE | RETURN; null on entries made before this choice existed. */
  kind: "REPLACE" | "RETURN" | null;
  refundAmount: number;
  refundMethod: "cash" | "online" | null;
  /** The unit from stock given to the customer (Replace). */
  replacement: {
    id: string;
    mobileName: string;
    storage: string;
    ram: string;
    color: string;
    platform: string;
    condition: string;
    imei: string | null;
    serialNumber: string | null;
  } | null;
};

/** A sold unit found by IMEI / serial for Replace product. */
export type ReturnLookup = {
  stockItemId: string;
  mobileName: string;
  storage: string;
  ram: string;
  color: string;
  platform: string;
  condition: string;
  imei: string | null;
  serialNumber: string | null;
  purchasePrice: number | null;
  purchaseDate: string | null;
  supplier: { id: string; name: string } | null;
  /** What the customer paid for this item (default refund). */
  soldPrice: number;
  bill: {
    id: string;
    billItemId: string;
    invoiceNumber: string;
    billDate: string;
    customerName: string;
    customerPhone: string;
  };
  alreadyReturned: { createdAt: string; note: string | null } | null;
};

/** Accessories that came in with a second-hand phone (exchange bill or purchase). */
export type ExchangeIntake = {
  /** EXCHANGE: taken on an exchange bill; PURCHASE: bought second hand from a seller. */
  source?: "EXCHANGE" | "PURCHASE";
  billId: string | null;
  invoiceNumber: string | null;
  billDate: string;
  customerName: string;
  accessories: ExchangeAccessory[];
};

/* ---- Analytics money books (Cash / Online / Expense), written by hand ---- */
export type MoneyEntryKind = "IN" | "OUT" | "OPENING";

export type MoneyEntry = {
  id: string;
  kind: MoneyEntryKind;
  amount: number;
  category: string | null;
  method: string | null;
  note: string | null;
  date: string;
  createdAt: string;
  createdByName: string | null;
};

export type MoneySummary = {
  cash: { balance: number; started: boolean };
  online: { balance: number; started: boolean };
  expense: { thisMonth: number; month: string };
};

export type MoneyBookData = {
  book: "CASH" | "ONLINE";
  balance: number;
  opening: { amount: number; date: string } | null;
  monthIn: number;
  monthOut: number;
  /** Newest first, with the running balance after each entry. */
  entries: Array<MoneyEntry & { balanceAfter: number }>;
};

export type ExpenseMonth = {
  month: string;
  total: number;
  byCategory: Array<{ category: string; total: number; count: number }>;
  months: Array<{ month: string; total: number }>;
  entries: MoneyEntry[];
};

/* ---- Lease: a stock phone given on lease ---- */
export type Lease = {
  id: string;
  customerName: string;
  customerPhone: string;
  stockItemId: string | null;
  mobileName: string;
  platform: string;
  storage: string;
  ram: string;
  imei: string | null;
  leaseDate: string;
  amount: number | null;
  notes: string | null;
  status: "ACTIVE" | "RETURNED";
  returnedAt: string | null;
  createdByName: string | null;
  createdAt: string;
  photoIds: string[];
  unit: {
    id: string;
    mobileName: string;
    platform: string;
    color: string;
    storage: string;
    ram: string;
    imei: string | null;
    serialNumber: string | null;
    condition: string;
    purchasePrice: number | null;
  } | null;
};

/* ---- Analytics → Day book: one day of the shop ---- */
export type DayBook = {
  date: string;
  isToday: boolean;
  totals: {
    bills: number;
    gstInvoices: number;
    mobiles: number;
    total: number;
    cash: number;
    online: number;
    card: number;
    finance: number;
    due: number;
  };
  cashFlow: {
    sales: number;
    dues: number;
    cashBookIn: number;
    exchangePaid: number;
    expenses: number;
    net: number;
    duesOnline: number;
  };
  holders: Array<{ name: string; amount: number; bills: number }>;
  sales: Array<{
    id: string;
    invoiceNumber: string;
    at: string;
    customerName: string;
    customerPhone: string;
    withGst: boolean;
    total: number;
    cash: number;
    cashHolder: string | null;
    online: number;
    card: number;
    finance: number;
    financeCompany: string | null;
    due: number;
    exchangeCash: number;
    exchange: string | null;
    createdByName: string | null;
    items: Array<{ label: string; id: string | null; accessory: boolean; amount: number }>;
  }>;
  people: Array<{ name: string; bills: number; sold: number; cash: number; stock: number; leases: number }>;
  events: Array<{
    id: string;
    at: string;
    type: string;
    who: string | null;
    title: string;
    detail: string;
    amount: number | null;
    link: string | null;
  }>;
};

/** A quick buy: accessories staff bought nearby (photo + name + quantity). */
export type QuickBuyEntry = {
  id: string;
  name: string;
  quantity: number;
  /** Shop it was bought from */
  shop?: string | null;
  /** PENDING until the owner sets the per-piece price */
  status: "PENDING" | "PRICED" | string;
  pricePerPiece: number | null;
  addedByName: string | null;
  createdAt: string;
  pricedByName: string | null;
  pricedAt: string | null;
  photoIds: string[];
};

/** Accessories in stock with the same name, for the New Bill "Add on" sheet. */
export type AddOnGroup = {
  name: string;
  available: number;
  ids: string[];
  photoId: string | null;
  lastPrice: number | null;
};

/** One accessory line sold over the counter (Analytics → Accessories card). */
export type AccessorySaleRow = {
  /** Bill to open. */
  id: string;
  entryId: string;
  invoiceNumber: string;
  customerName: string;
  billDate: string;
  name: string;
  quantity: number;
  amount: number;
  /** The bill still has money pending. */
  onDue: boolean;
};
