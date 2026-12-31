import { apiRequest, downloadAuthed, shareAuthed } from "../lib/api";

/* Accessories shop API (/api/acc). Types mirror server/src/routes/acc. */

export type AccCategory = {
  id: string;
  name: string;
  drillBy: "TYPE" | "BRAND";
  icon: string;
  sortOrder: number;
};

export type AccProduct = {
  id: string;
  categoryId: string;
  categoryName: string;
  name: string;
  type: string;
  brand: string;
  model: string;
  color: string;
  barcode: string | null;
  purchasePrice: number;
  sellingPrice: number;
  wholesalePrice: number;
  quickPrices: number[];
  stockQty: number;
  /** Part of stockQty kept in the godown; shopQty = stockQty − godownQty. */
  godownQty: number;
  shopQty: number;
  lowStockAt: number;
  isFavourite: boolean;
  active: boolean;
  /** Last weekly stock check, if any. */
  countedAt: string | null;
  /** Pieces per phone model (a record only; the rest is "not sorted"). */
  models: AccModelQty[];
  /** Every lot from the split page (the same model can appear more than once). */
  modelLots?: AccModelQty[];
  createdAt: string;
  updatedAt: string;
};

export type AccModelQty = { model: string; qty: number };

export type AccStockCheckItem = { productId: string; qty: number; models?: AccModelQty[] };

export type AccCatalog = { categories: AccCategory[]; products: AccProduct[] };

export type AccSaleKind = "RETAIL" | "WHOLESALE";
export type AccSaleSearchScope = "all" | "customer" | "product" | "bill";

export type AccSaleItem = {
  id: string;
  productId: string | null;
  name: string;
  categoryName: string;
  /** Phone model picked at sale time, if any (already part of the name). */
  model: string;
  /** Where this line's pieces came from (SHOP | GODOWN). */
  soldFrom?: "SHOP" | "GODOWN" | null;
  qty: number;
  rate: number;
  amount: number;
};

/** lot: which entry of that model (0 = first "iPhone 15 Pro", 1 = the second…). */
export type AccBoxItem = { id: string; productId: string; model: string; lot?: number };
export type AccBox = { id: string; code: string; grid: string; row: number; col: number; items: AccBoxItem[] };

/** A stock line bought without a cost price. */
export type AccPendingCost = {
  id: string;
  qty: number;
  productId: string;
  name: string;
  brand: string;
  categoryName: string;
  stockQty: number;
  sellingPrice: number;
  wholesalePrice: number;
  purchaseId: string;
  purchaseDate: string;
  billNo: string;
  supplier: { id: string; name: string } | null;
};

export type AccSale = {
  id: string;
  number: string;
  kind: AccSaleKind;
  soldFrom?: "SHOP" | "GODOWN" | null;
  saleDate: string;
  customerId: string | null;
  customerName: string;
  customerPhone: string;
  customerShop: string;
  groupName: string;
  subtotal: number;
  discount: number;
  total: number;
  transportCharge: number;
  costTotal: number;
  profit: number;
  cashAmount: number;
  onlineAmount: number;
  dueAmount: number;
  dueDate: string | null;
  note: string;
  isOpening: boolean;
  voidedAt: string | null;
  voidReason: string | null;
  createdByUserId: string | null;
  createdByName: string | null;
  createdAt: string;
  editedAt: string | null;
  editedByName: string | null;
  items: AccSaleItem[];
};

export type AccSalesSummary = {
  count: number;
  total: number;
  retailTotal: number;
  retailCount: number;
  wholesaleTotal: number;
  wholesaleCount: number;
  cash: number;
  online: number;
  due: number;
  transport: number;
  discount: number;
  profit: number;
  items: number;
};

/** Customer group; a sub group has parentId (its main group). */
/** dueWeekday: main group collection day, 0 = Sunday … 6 = Saturday. */
export type AccGroup = { id: string; name: string; color: string; parentId: string | null; dueWeekday?: number | null; customerCount: number };

export type AccAging = { d0_30: number; d31_60: number; d61_90: number; d90p: number };

export type AccOpenBill = {
  saleId: string;
  number: string;
  saleDate: string;
  dueDate: string | null;
  total: number;
  transportCharge: number;
  open: number;
  daysOverdue: number;
  ageDays: number;
};

export type AccCustomerRow = {
  id: string;
  name: string;
  phone: string;
  shopName: string;
  city: string;
  address: string;
  creditLimit: number;
  group: { id: string; name: string; color: string } | null;
  billed: number;
  paid: number;
  balance: number;
  overdue: number;
  billCount: number;
  openBillCount: number;
  lastSaleAt: string | null;
  lastPaymentAt: string | null;
  aging: AccAging;
  oldestOpen: AccOpenBill | null;
};

export type AccLedgerLine = {
  id: string;
  date: string;
  kind: "BILL" | "PAYMENT";
  ref: string;
  detail: string;
  debit: number;
  credit: number;
  balance: number;
  transportCharge?: number;
  saleId?: string;
  method?: string;
};

export type AccCustomerDetail = AccCustomerRow & {
  gstin: string;
  note: string;
  groupId: string | null;
  openBills: AccOpenBill[];
  ledger: AccLedgerLine[];
  topItems: Array<{ name: string; qty: number; amount: number }>;
};

export type AccCustomerInput = {
  name: string;
  phone: string;
  shopName?: string;
  address?: string;
  city?: string;
  gstin?: string;
  groupId?: string | null;
  groupName?: string;
  creditLimit?: number;
  note?: string;
};

export type AccDues = {
  customers: AccCustomerRow[];
  totals: { outstanding: number; overdue: number; customers: number; aging: AccAging; shown: number };
  groups: Array<{ id: string; name: string; color: string; count: number; balance: number; overdue: number }>;
};

export type AccSupplierInput = {
  name: string;
  phone: string;
  city?: string;
  address?: string;
};

export type AccSupplier = {
  id: string;
  name: string;
  phone: string;
  city: string;
  address: string;
  purchased: number;
  paid: number;
  balance: number;
  purchaseCount: number;
  lastPurchaseAt: string | null;
  lastPaymentAt: string | null;
};

/** One saved purchase, loaded into the stock screen to edit. */
export type AccPurchaseForEdit = {
  id: string;
  supplier: { id: string; name: string; phone: string } | null;
  billNo: string;
  note: string;
  purchaseDate: string;
  total: number;
  transportCharge: number;
  transportInBill: boolean;
  toGodown: boolean;
  items: Array<{ id: string; productId: string; qty: number; unitCost: number }>;
};

export type AccSupplierDetail = {
  id: string;
  name: string;
  phone: string;
  city: string;
  address: string;
  createdAt: string;
  purchased: number;
  paid: number;
  balance: number;
  /** Money owed from before using the app. */
  openingBalance: number;
  pieces: number;
  lastPurchaseAt: string | null;
  lastPaymentAt: string | null;
  purchases: Array<{
    id: string;
    purchaseDate: string;
    billNo: string;
    /** Goods, plus transport when it is on the supplier's bill. */
    total: number;
    transportCharge: number;
    transportInBill: boolean;
    note: string;
    createdByName: string | null;
    /** Opening balance entry ("Previous pending amount"), no items. */
    previousDue?: boolean;
    pieces: number;
    items: Array<{ id: string; productId: string; categoryName: string; name: string; qty: number; unitCost: number; amount: number }>;
  }>;
  payments: Array<{ id: string; amount: number; method: string; paidAt: string; reference: string; note: string }>;
  /** Purchases (Dr) and payments (Cr) by date, with the running balance. */
  statement: Array<{
    id: string;
    kind: "PURCHASE" | "PAYMENT";
    previousDue?: boolean;
    date: string;
    detail: string;
    reference: string;
    debit: number;
    credit: number;
    balance: number;
  }>;
};

export type AccStockMove = {
  id: string;
  kind: "OPENING" | "PURCHASE" | "SALE" | "VOID" | "ADJUST" | "COUNT" | "MOVE";
  qty: number;
  unitCost: number;
  note: string | null;
  createdAt: string;
  createdByName: string | null;
  sale: { id: string; number: string; kind: AccSaleKind; customerName: string } | null;
};

export type AccAnalytics = {
  period: string;
  label: string;
  totals: {
    revenue: number;
    profit: number;
    margin: number;
    bills: number;
    pieces: number;
    avgBill: number;
    retail: number;
    retailBills: number;
    retailProfit: number;
    wholesale: number;
    wholesaleBills: number;
    wholesaleProfit: number;
    cash: number;
    online: number;
    creditGiven: number;
    collected: number;
    discount: number;
  };
  previous: { revenue: number; profit: number; bills: number } | null;
  trend: { byMonth: boolean; rows: Array<{ key: string; retail: number; wholesale: number; profit: number }> };
  hours: Array<{ hour: number; bills: number; revenue: number }>;
  categories: Array<{ name: string; qty: number; revenue: number; profit: number }>;
  topProducts: Array<{ productId: string | null; name: string; category: string; qty: number; revenue: number; profit: number }>;
  groups: Array<{ id: string; name: string; color: string; revenue: number; bills: number; credit: number }>;
  topCustomers: Array<{ id: string; name: string; shopName: string; revenue: number; bills: number; pieces: number }>;
  staff: Array<{ name: string; bills: number; revenue: number }>;
  stock: {
    products: number;
    units: number;
    costValue: number;
    retailValue: number;
    low: number;
    out: number;
    lowList: Array<{ id: string; name: string; category: string; stockQty: number; lowStockAt: number }>;
    slow: Array<{ id: string; name: string; category: string; stockQty: number; value: number }>;
  };
  dues: { outstanding: number; overdue: number; aging: AccAging };
};

export type AccPeriod = "today" | "yesterday" | "week" | "month" | "last30" | "all" | "custom";

export type PeriodQuery = { period: AccPeriod; from?: string; to?: string };

export type ProductInput = {
  categoryId: string;
  type: string;
  brand: string;
  color: string;
  name: string;
  barcode?: string;
  purchasePrice: number;
  sellingPrice: number;
  wholesalePrice: number;
  quickPrices: number[];
  lowStockAt: number;
  isFavourite: boolean;
};

export type SaleInput = {
  kind: AccSaleKind;
  clientRef: string;
  items: Array<{ productId?: string; name?: string; model?: string; soldFrom?: "SHOP" | "GODOWN" | null; qty: number; rate: number }>;
  discount?: number;
  transportCharge?: number;
  cashAmount?: number;
  onlineAmount?: number;
  customerId?: string;
  customer?: AccCustomerInput;
  customerName?: string;
  customerPhone?: string;
  dueDate?: string;
  note?: string;
  allowOutOfStock?: boolean;
  /** yyyy-mm-dd: bill dated on an earlier day. */
  billDate?: string;
  soldFrom?: "SHOP" | "GODOWN" | null;
};

function qs(params: Record<string, string | number | boolean | undefined | null>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "" || value === false) continue;
    search.set(key, value === true ? "1" : String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

/* ---------------- loans (money the owner has borrowed) ---------------- */
export type LoanKind = "BORROW" | "PAY_PRINCIPAL" | "PAY_INTEREST" | "INTEREST";
export type LoanSummary = {
  borrowed: number;
  paidPrincipal: number;
  principal: number;
  interest: number;
  paidInterest: number;
  interestDue: number;
  total: number;
  paidTotal: number;
  monthlyInterest: number;
  nextInterestDate: string | null;
};
export type LoanEntry = {
  id: string;
  kind: LoanKind;
  amount: number;
  ratePct: number;
  date: string;
  note: string;
  cycle: number;
  loanId: string | null;
  createdByName: string | null;
  /** Still owed after this entry. */
  balance: number;
};
export type AccCustomerStat = {
  id: string;
  name: string;
  shopName: string;
  phone: string;
  city: string;
  groupName: string;
  totalValue: number;
  profit: number;
  bills: number;
  firstPurchaseAt: string | null;
  lastPurchaseAt: string | null;
  balance: number;
};
export type LenderRow = { id: string; name: string; phone: string; note: string; lastEntryAt: string | null; summary: LoanSummary };
export type LenderDetail = { id: string; name: string; phone: string; note: string; summary: LoanSummary; entries: LoanEntry[] };

const post = <T>(path: string, body: unknown) =>
  apiRequest<{ data: T }>(path, { method: "POST", body: JSON.stringify(body) });
const put = <T>(path: string, body: unknown) =>
  apiRequest<{ data: T }>(path, { method: "PUT", body: JSON.stringify(body) });

export const accApi = {
  /** Move pieces godown → shop (to "SHOP") or shop → godown (to "GODOWN"). */
  moveGodown: (id: string, qty: number, to: "SHOP" | "GODOWN") =>
    apiRequest<{ data: AccProduct }>(`/acc/products/${id}/godown-move`, {
      method: "POST",
      body: JSON.stringify({ qty, to }),
    }),
  /** Admin: customer with their bills, old dues and payments. */
  deleteCustomer: (id: string) =>
    apiRequest<{ data: { deleted: boolean; bills: number } }>(`/acc/customers/${id}`, { method: "DELETE" }),
  /** Old due carried over from Tally (just the pending amount). */
  addOldDue: (body: {
    name: string;
    phone: string;
    amount: number;
    dueDate?: string;
    shopName?: string;
    address?: string;
    groupId?: string | null;
  }) =>
    apiRequest<{ data: { id: string; number: string; customerId: string } }>("/acc/customers/opening-due", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  catalog: () => apiRequest<{ data: AccCatalog }>("/acc/catalog"),
  createCategory: (body: { name: string; drillBy: "TYPE" | "BRAND"; icon: string }) =>
    post<AccCategory>("/acc/categories", body),
  updateCategory: (id: string, body: { name: string; drillBy: "TYPE" | "BRAND"; icon: string; sortOrder?: number }) =>
    put<AccCategory>(`/acc/categories/${id}`, body),
  deleteCategory: (id: string) => apiRequest(`/acc/categories/${id}`, { method: "DELETE" }),

  createProducts: (
    body: ProductInput & { variants: Array<{ model: string; color?: string; qty: number }>; supplierId?: string },
  ) => post<AccProduct[]>("/acc/products", body),
  updateProduct: (id: string, body: ProductInput & { model: string }) => put<AccProduct>(`/acc/products/${id}`, body),
  setFavourite: (id: string, isFavourite: boolean) =>
    apiRequest<{ data: AccProduct }>(`/acc/products/${id}/favourite`, {
      method: "PATCH",
      body: JSON.stringify({ isFavourite }),
    }),
  adjustStock: (id: string, setTo: number, note: string) => post<AccProduct>(`/acc/products/${id}/adjust`, { setTo, note }),
  /** Product edit page: set the quantity (up or down), logged as a correction. */
  editStock: (id: string, setTo: number) => post<AccProduct>(`/acc/products/${id}/adjust`, { setTo, note: "", edit: true }),
  deleteProduct: (id: string) => apiRequest(`/acc/products/${id}`, { method: "DELETE" }),
  productHistory: (id: string) => apiRequest<{ data: AccStockMove[] }>(`/acc/products/${id}/history`),
  setProductModels: (id: string, models: AccModelQty[], renames: Array<{ from: string; to: string }> = []) =>
    put<AccProduct>(`/acc/products/${id}/models`, { models, renames }),
  /** Cover boxes (A1…G4 and any added grids / single boxes) with what's in them. */
  boxes: () => apiRequest<{ data: AccBox[] }>("/acc/boxes"),
  addBoxGrid: (rows: number, cols: number) => post<AccBox[]>("/acc/boxes/grid", { rows, cols }),
  addSingleBox: (code?: string) => post<AccBox[]>("/acc/boxes/single", { code }),
  deleteBox: (id: string) => apiRequest<{ data: AccBox[] }>(`/acc/boxes/${id}`, { method: "DELETE" }),
  placeInBox: (boxId: string, productId: string, model: string, lot = 0) => post<AccBox[]>(`/acc/boxes/${boxId}/items`, { productId, model, lot }),
  fillBox: (boxId: string, items: Array<{ productId: string; model: string; lot?: number }>) => post<AccBox[]>(`/acc/boxes/${boxId}/items/bulk`, { items }),
  removeFromBox: (itemId: string) => apiRequest<{ data: AccBox[] }>(`/acc/boxes/items/${itemId}`, { method: "DELETE" }),
  /** Phone model names from the mobile shop's list (for cover suggestions). */
  phoneNames: () => apiRequest<{ data: Array<{ name: string }> }>("/phone-models"),
  stockCheck: (items: AccStockCheckItem[], note = "") =>
    post<{ checked: number; changed: number; products: AccProduct[] }>("/acc/stock-check", { items, note }),

  createSale: (body: SaleInput) => post<AccSale>("/acc/sales", body),
  listSales: (q: PeriodQuery & { kind?: AccSaleKind | ""; q?: string; scope?: AccSaleSearchScope; customerId?: string; void?: boolean; limit?: number }) =>
    apiRequest<{ data: { sales: AccSale[]; summary: AccSalesSummary; label: string } }>(`/acc/sales${qs(q)}`),
  /** New promised date (yyyy-mm-dd) for all of a customer's unpaid bills. */
  setDueDate: (customerId: string, dueDate: string) =>
    post<{ bills: number }>(`/acc/customers/${customerId}/due-date`, { dueDate }),
  getSale: (id: string) => apiRequest<{ data: AccSale }>(`/acc/sales/${id}`),
  /** Same body as a new bill; the bill keeps its number and date. */
  updateSale: (id: string, body: Omit<SaleInput, "clientRef">) => put<AccSale>(`/acc/sales/${id}`, body),
  voidSale: (id: string, reason: string) => post<AccSale>(`/acc/sales/${id}/void`, { reason }),
  /** Delete a bill; returnStock puts its pieces back in stock. */
  deleteSale: (id: string, returnStock: boolean) =>
    post<{ deleted: boolean; stockReturned: boolean }>(`/acc/sales/${id}/delete`, { returnStock }),

  groups: () => apiRequest<{ data: AccGroup[] }>("/acc/groups"),
  setGroupDay: (id: string, weekday: number | null) => put<AccGroup>(`/acc/groups/${id}/day`, { weekday }),
  createGroup: (body: { name: string; color: string; parentId?: string | null }) => post<AccGroup>("/acc/groups", body),
  updateGroup: (id: string, body: { name: string; color: string; parentId?: string | null }) =>
    put<AccGroup>(`/acc/groups/${id}`, body),
  deleteGroup: (id: string) => apiRequest(`/acc/groups/${id}`, { method: "DELETE" }),

  customers: (q: { q?: string; groupId?: string; sort?: "name" | "recent"; limit?: number } = {}) =>
    apiRequest<{ data: AccCustomerRow[] }>(`/acc/customers${qs(q)}`),
  customer: (id: string) => apiRequest<{ data: AccCustomerDetail }>(`/acc/customers/${id}`),
  createCustomer: (body: AccCustomerInput) => post<{ id: string }>("/acc/customers", body),
  /** Admin: set the due amount; the difference is written off or added as an old due. */
  setCustomerBalance: (id: string, setTo: number) => post<{ before: number; after: number }>(`/acc/customers/${id}/balance`, { setTo }),
  updateCustomer: (id: string, body: AccCustomerInput) => put<{ id: string }>(`/acc/customers/${id}`, body),
  receivePayment: (id: string, body: { amount: number; method: string; paidAt?: string; note?: string }) =>
    post<{ balance: number }>(`/acc/customers/${id}/payments`, body),
  deletePayment: (id: string) => apiRequest(`/acc/payments/${id}`, { method: "DELETE" }),
  dues: (q: { groupId?: string; status?: string; sort?: string; q?: string }) =>
    apiRequest<{ data: AccDues }>(`/acc/dues${qs(q)}`),

  suppliers: () => apiRequest<{ data: AccSupplier[] }>("/acc/suppliers"),
  /** Admin: supplier, their purchases & payments, and the stock bought from them. */
  deleteSupplier: (id: string) =>
    apiRequest<{ data: { piecesRemoved: number; productsRemoved: number; purchases: number } }>(`/acc/suppliers/${id}`, {
      method: "DELETE",
    }),
  supplier: (id: string) => apiRequest<{ data: AccSupplierDetail }>(`/acc/suppliers/${id}`),
  createSupplier: (body: AccSupplierInput & { openingBalance?: number }) => post<{ id: string }>("/acc/suppliers", body),
  updateSupplier: (id: string, body: AccSupplierInput) => put<{ id: string }>(`/acc/suppliers/${id}`, body),
  purchase: (id: string) => apiRequest<{ data: AccPurchaseForEdit }>(`/acc/purchases/${id}`),
  saleLink: (id: string) => apiRequest<{ data: { url: string } }>(`/acc/sales/${id}/link`),
  deletePurchase: (id: string) => apiRequest<{ data: { deleted: boolean } }>(`/acc/purchases/${id}`, { method: "DELETE" }),
  updatePurchase: (
    id: string,
    body: {
      billNo: string;
      date: string;
      transportCharge: number;
      transportInBill: boolean;
      items: Array<{
        id?: string;
        productId?: string;
        newProduct?: { categoryId: string; name: string; brand?: string; wholesalePrice?: number };
        qty: number;
        unitCost: number;
        sellingPrice?: number;
        wholesalePrice?: number;
      }>;
    },
  ) => put<AccSupplierDetail | null>(`/acc/purchases/${id}`, body),
  setSupplierOpening: (id: string, amount: number) => put<AccSupplierDetail>(`/acc/suppliers/${id}/opening-balance`, { amount }),
  paySupplier: (id: string, body: { amount: number; method: string; reference?: string; paidAt?: string; note?: string }) =>
    post(`/acc/suppliers/${id}/payments`, body),
  createPurchase: (body: {
    /** Old stock already in the shop: no supplier, nothing to pay. */
    opening?: boolean;
    supplierId?: string | null;
    /** A new supplier, saved with the purchase. */
    supplier?: AccSupplierInput;
    billNo?: string;
    note?: string;
    paidNow?: number;
    transportCharge?: number;
    /** false: paid to the transporter, not owed to the supplier. */
    transportInBill?: boolean;
    /** Money already owed to this supplier from before (opening balance). */
    previousDue?: number;
    paidMethod?: string;
    /** These pieces go to the godown instead of the shop. */
    toGodown?: boolean;
    items: Array<{
      /** An existing product… */
      productId?: string;
      /** …or one bought for the first time, created with the purchase. */
      newProduct?: { categoryId: string; name: string; brand?: string; wholesalePrice?: number };
      qty: number;
      unitCost: number;
      sellingPrice?: number;
      wholesalePrice?: number;
    }>;
  }) => post<{ id: string; productIds?: string[] }>("/acc/purchases", body),

  analytics: (q: PeriodQuery) => apiRequest<{ data: AccAnalytics }>(`/acc/analytics${qs(q)}`),
  /** Dues received from customers in the period. */
  analyticsPayments: (q: PeriodQuery) =>
    apiRequest<{ data: Array<{ id: string; amount: number; method: string; paidAt: string; customerId: string; shop: string }> }>(`/acc/analytics/payments${qs(q)}`),
  customerStats: () => apiRequest<{ data: AccCustomerStat[] }>("/acc/analytics/customers"),
  loans: () => apiRequest<{ data: LenderRow[] }>("/acc/loans"),
  loan: (id: string) => apiRequest<{ data: LenderDetail }>(`/acc/loans/${id}`),
  addLender: (body: { name: string; phone: string; note?: string; amount?: number; ratePct?: number; date?: string }) =>
    post<LenderDetail>("/acc/loans", body),
  updateLender: (id: string, body: { name: string; phone: string; note?: string }) => put<LenderDetail>(`/acc/loans/${id}`, body),
  deleteLender: (id: string) => apiRequest<{ ok: boolean }>(`/acc/loans/${id}`, { method: "DELETE" }),
  addLoanEntry: (id: string, body: { kind: Exclude<LoanKind, "INTEREST">; amount: number; ratePct?: number; date?: string; note?: string }) =>
    post<LenderDetail>(`/acc/loans/${id}/entries`, body),
  deleteLoanEntry: (id: string, entryId: string) =>
    apiRequest<{ data: LenderDetail }>(`/acc/loans/${id}/entries/${entryId}`, { method: "DELETE" }),
  pendingCosts: () => apiRequest<{ data: AccPendingCost[] }>("/acc/pending-costs"),
  setPendingCost: (itemId: string, body: { unitCost: number; sellingPrice?: number; wholesalePrice?: number }) =>
    put<{ ok: boolean }>(`/acc/purchase-items/${itemId}/cost`, body),

  pdf: {
    stock: (q: { filter?: string; categoryId?: string; cost?: boolean }) =>
      downloadAuthed(`/acc/products/pdf${qs(q)}`, "accessories-stock.pdf"),
    sales: (q: PeriodQuery & { kind?: string; items?: boolean; q?: string; scope?: AccSaleSearchScope; void?: boolean }) =>
      downloadAuthed(`/acc/sales/pdf${qs(q)}`, "accessories-sales.pdf"),
    bill: (id: string) => downloadAuthed(`/acc/sales/${id}/pdf`, "bill.pdf"),
    dues: (q: { groupId?: string; groupIds?: string; status?: string; sort?: string; columns?: string }) =>
      downloadAuthed(`/acc/dues/pdf${qs(q)}`, "accessories-dues.pdf"),
    statement: (id: string) => downloadAuthed(`/acc/customers/${id}/statement`, "statement.pdf"),
    suppliers: () => downloadAuthed("/acc/suppliers/pdf", "accessories-suppliers.pdf"),
    supplier: (id: string) => downloadAuthed(`/acc/suppliers/${id}/pdf`, "supplier-statement.pdf"),
    analytics: (q: PeriodQuery) => downloadAuthed(`/acc/analytics/pdf${qs(q)}`, "accessories-report.pdf"),
    boxes: (boxId?: string) => downloadAuthed(`/acc/boxes/pdf${qs({ boxId })}`, boxId ? "cover-box.pdf" : "cover-boxes.pdf"),
    models: (productId: string) => downloadAuthed(`/acc/products/${productId}/models/pdf`, "cover-models.pdf"),
    pendingCosts: () => downloadAuthed("/acc/pending-costs/pdf", "pending-cost-price.pdf"),
  },
  sharePdf: {
    boxes: (boxId?: string) => shareAuthed(`/acc/boxes/pdf${qs({ boxId })}`, boxId ? "cover-box.pdf" : "cover-boxes.pdf", "Cover boxes"),
    models: (productId: string) => shareAuthed(`/acc/products/${productId}/models/pdf`, "cover-models.pdf", "Cover by model"),
    stock: (q: { filter?: string; categoryId?: string; cost?: boolean }) =>
      shareAuthed(`/acc/products/pdf${qs(q)}`, "accessories-stock.pdf", "Accessories stock"),
    sales: (q: PeriodQuery & { kind?: string; items?: boolean; q?: string; scope?: AccSaleSearchScope; void?: boolean }) =>
      shareAuthed(`/acc/sales/pdf${qs(q)}`, "accessories-sales.pdf", "Accessories sales"),
    bill: (id: string, text?: string) => shareAuthed(`/acc/sales/${id}/pdf`, "bill.pdf", "Accessories bill", text),
    dues: (q: { groupId?: string; groupIds?: string; status?: string; sort?: string; columns?: string }) =>
      shareAuthed(`/acc/dues/pdf${qs(q)}`, "accessories-dues.pdf", "Accessories dues"),
    statement: (id: string) =>
      shareAuthed(`/acc/customers/${id}/statement`, "statement.pdf", "Customer statement"),
    suppliers: () => shareAuthed("/acc/suppliers/pdf", "accessories-suppliers.pdf", "Accessories suppliers"),
    supplier: (id: string) =>
      shareAuthed(`/acc/suppliers/${id}/pdf`, "supplier-statement.pdf", "Supplier statement"),
    analytics: (q: PeriodQuery) =>
      shareAuthed(`/acc/analytics/pdf${qs(q)}`, "accessories-report.pdf", "Accessories report"),
  },
};
