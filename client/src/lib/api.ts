import type {
  AddOnGroup,
  QuickBuyEntry,
  DayBook,
  Lease,
  StaffSalesSummary,
  MonthlyTrend,
  ExchangeMobilesSummary,
  AnalyticsCustomerPayoutsSummary,
  AnalyticsExchangesSummary,
  AnalyticsPurchasesSummary,
  AnalyticsSummary,
  BonusBrand,
  AuthUser,
  Bill,
  CreateBillPayload,
  ClearedDueItem,
  DueHistory,
  ExpenseMonth,
  MoneyBookData,
  MoneyEntry,
  MoneySummary,
  SupplierDueRow,
  SupplierLedger,
  CustomerDueDetail,
  DuesSummary,
  ExchangeAccessory,
  ExchangeAccessoryKey,
  ExchangeIntake,
  PendingAccessoriesSummary,
  FinanceDuesSummary,
  FinanceCompany,
  ManagedUser,
  MobileCatalog,
  PhoneModel,
  Purchase,
  ReturnLookup,
  StockHistory,
  StockImeiTrace,
  StockItem,
  Supplier,
  SupplierDetail,
  SupplierMobile,
} from "../types";

/** Something deleted that can still be undone (kept a few days). */
export type RecycleBinEntry = {
  id: string;
  kind: "BILL" | "SUPPLIER" | "STOCK";
  label: string;
  detail: string | null;
  deletedAt: string;
  deletedByName: string | null;
  /** When it is removed for good. */
  expiresAt: string;
};

/** Paid to the supplier while entering a purchase (omit = unpaid). */
export type PaymentAtPurchase =
  | { mode: "FULL" | "UNPAID" }
  | { mode: "CUSTOM"; amount: number };

const API_BASE = import.meta.env.VITE_API_URL || "/api";
const TOKEN_KEY = "suraj_billing_token";

export class ApiError extends Error {
  status: number;

  constructor(message: string, status = 0) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export function getAuthToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setAuthToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearAuthToken() {
  localStorage.removeItem(TOKEN_KEY);
}

export function readSessionFromToken(token: string): AuthUser | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
    const payload = JSON.parse(json) as {
      sub?: string;
      phone?: string;
      name?: string;
      role?: string;
      exp?: number;
    };
    if (!payload.sub || !payload.phone || !payload.exp) return null;
    if (payload.exp * 1000 <= Date.now()) return null;
    if (payload.role !== "ADMIN" && payload.role !== "STAFF") return null;
    return {
      id: String(payload.sub),
      phone: String(payload.phone),
      name: String(payload.name || ""),
      role: payload.role,
    };
  } catch {
    return null;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getAuthToken();
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init?.headers || {}),
      },
      ...init,
    });
  } catch (err) {
    if (
      (err instanceof DOMException && err.name === "AbortError") ||
      (err instanceof Error && err.name === "AbortError")
    ) {
      throw err;
    }
    throw new ApiError(
      "Cannot reach the server. Make sure the API is running on port 4000.",
      0,
    );
  }

  if (
    response.status === 401 &&
    !path.startsWith("/auth/login") &&
    !path.startsWith("/auth/forgot-password") &&
    !path.startsWith("/auth/reset-password") &&
    !path.startsWith("/auth/me")
  ) {
    clearAuthToken();
    if (!window.location.pathname.startsWith("/login")) {
      window.location.assign("/login");
    }
  }

  if (!response.ok) {
    let message = "Something went wrong";
    try {
      const body = await response.json();
      message = body.error || message;
      if (body.detail && typeof body.detail === "string") {
        message = `${message}: ${body.detail}`;
      }
      if (body.details?.fieldErrors) {
        const first = Object.values(body.details.fieldErrors).flat()[0];
        if (typeof first === "string") message = first;
      }
      if (body.details?.formErrors?.[0]) {
        message = body.details.formErrors[0];
      }
    } catch {
      if (response.status >= 500) {
        message = "Server error. Please try again.";
      } else if (response.status === 404) {
        message = "API route not found. Restart the server.";
      }
    }
    throw new ApiError(message, response.status);
  }

  return response.json() as Promise<T>;
}

export const api = {
  health: () => request<{ ok: boolean }>("/health"),
  login: (phone: string, password: string) =>
    request<{ data: { token: string; user: AuthUser } }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ phone, password }),
    }),
  requestPasswordOtp: (phone: string) =>
    request<{ data: { sent: boolean; email: string } }>(
      "/auth/forgot-password",
      {
        method: "POST",
        body: JSON.stringify({ phone }),
      },
    ),
  resetPassword: (phone: string, otp: string, password: string) =>
    request<{ data: { reset: boolean } }>("/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({ phone, otp, password }),
    }),
  me: () => request<{ data: { user: AuthUser } }>("/auth/me"),
  listBills: (
    period?: string,
    options?: { withGst?: boolean; from?: string; to?: string },
  ) => {
    const params = new URLSearchParams();
    if (options?.from || options?.to) {
      if (options.from) params.set("from", options.from);
      if (options.to) params.set("to", options.to);
    } else if (period) {
      params.set("period", period);
    }
    if (options?.withGst === true) params.set("withGst", "true");
    if (options?.withGst === false) params.set("withGst", "false");
    const query = params.toString();
    return request<{ data: Bill[]; period?: string }>(
      `/bills${query ? `?${query}` : ""}`,
    );
  },
  getBill: (id: string) => request<{ data: Bill }>(`/bills/${id}`),
  /** Find a sold unit by IMEI or serial number (Replace product). */
  lookupReturnUnit: (code: string) =>
    request<{ data: ReturnLookup }>(
      `/returns/lookup?${new URLSearchParams({ code })}`,
    ),
  /** Mark a sold unit replaced / returned to its supplier. */
  createProductReturn: (payload: {
    stockItemId: string;
    note?: string | null;
    /** REPLACE: give another unit from stock. RETURN: refund the customer. */
    kind: "REPLACE" | "RETURN";
    replacementStockItemId?: string | null;
    refundAmount?: number | null;
    refundMethod?: "cash" | "online" | null;
  }) =>
    request<{
      data: { id: string; billId: string; amount: number; creditApplied: number };
    }>("/returns", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  /** New Bill: earlier customers by name (or part of the number). */
  searchCustomers: (q: string, init?: RequestInit) =>
    request<{
      data: Array<{ customerName: string; customerPhone: string; customerAddress: string | null }>;
    }>(`/bills/customer-search?q=${encodeURIComponent(q)}`, init),
  /** Day book switch (off by default): New Bill asks "Cash with" only while it's on. */
  dayBookSetting: () => request<{ data: { on: boolean } }>(`/settings/day-book`),
  setDayBookSetting: (on: boolean) =>
    request<{ data: { on: boolean } }>(`/settings/day-book`, {
      method: "PUT",
      body: JSON.stringify({ on }),
    }),
  /** Staff or admin: accessories bought nearby (photo + name + quantity) go straight into stock. */
  createQuickBuy: (payload: { name: string; quantity: number; shop: string; photoIds: string[] }) =>
    request<{ data: QuickBuyEntry }>(`/quick-buys`, { method: "POST", body: JSON.stringify(payload) }),
  quickBuyPendingCount: () => request<{ data: { pending: number } }>(`/quick-buys/pending-count`),
  listQuickBuys: () =>
    request<{ data: { pending: QuickBuyEntry[]; history: QuickBuyEntry[] } }>(`/quick-buys`),
  setQuickBuyPrice: (id: string, pricePerPiece: number) =>
    request<{ data: QuickBuyEntry }>(`/quick-buys/${encodeURIComponent(id)}/price`, {
      method: "PATCH",
      body: JSON.stringify({ pricePerPiece }),
    }),
  editQuickBuy: (id: string, payload: { shop?: string; name?: string; quantity?: number; pricePerPiece?: number }) =>
    request<{ data: QuickBuyEntry }>(`/quick-buys/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  listAddOns: () => request<{ data: AddOnGroup[] }>(`/quick-buys/add-ons`),
  /** Admin: total repairing cost of a phone (0 clears it). */
  setRepairCost: (stockItemId: string, payload: { repairCost: number; repairNote?: string | null }) =>
    request<{
      data: { id: string; purchasePrice: number; repairCost: number; repairNote: string | null };
    }>(`/stock/${encodeURIComponent(stockItemId)}/repair`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  lookupCustomerByPhone: (phone: string, init?: RequestInit) =>
    request<{
      data: {
        customerName: string;
        customerPhone: string;
        customerAddress: string | null;
      } | null;
    }>(`/bills/customer-lookup?phone=${encodeURIComponent(phone)}`, init),
  createBill: (payload: CreateBillPayload) =>
    request<{ data: Bill }>("/bills", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateBill: (id: string, payload: CreateBillPayload) =>
    request<{ data: Bill }>(`/bills/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deleteBill: (
    id: string,
    mode: "delete" | "return" | "restock" = "delete",
  ) =>
    request<{ data: { id: string; invoiceNumber: string; mode?: string } }>(
      `/bills/${id}`,
      {
        method: "DELETE",
        body: JSON.stringify({ mode }),
      },
    ),
  analytics: (
    period: string = "all",
    options?: { from?: string; to?: string },
  ) => {
    const params = new URLSearchParams();
    if (options?.from || options?.to) {
      if (options.from) params.set("from", options.from);
      if (options.to) params.set("to", options.to);
    } else {
      params.set("period", period);
    }
    return request<{ data: AnalyticsSummary }>(
      `/analytics/summary?${params.toString()}`,
    );
  },
  addProfitBonus: (input: { brand: BonusBrand; amount: number; note?: string }) =>
    request<{ data: { id: string } }>("/profit-bonuses", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  deleteProfitBonus: (id: string) =>
    request<{ data: { ok: boolean } }>(`/profit-bonuses/${id}`, { method: "DELETE" }),
  exchangeIntake: (imei: string, signal?: AbortSignal) =>
    request<{ data: ExchangeIntake | null }>(
      `/bills/exchange-intake?imei=${encodeURIComponent(imei)}`,
      { signal },
    ),
  setDuePrivate: (billId: string, duePrivate: boolean) =>
    request<{ data: { duePrivate: boolean } }>(
      `/bills/${billId}/due-private`,
      { method: "PATCH", body: JSON.stringify({ duePrivate }) },
    ),
  pendingAccessories: () =>
    request<{ data: PendingAccessoriesSummary }>("/bills/pending-accessories"),
  setExchangeAccessoryStatus: (
    billId: string,
    payload: {
      itemIndex: number;
      key: ExchangeAccessoryKey;
      status: ExchangeAccessory["status"];
    },
  ) =>
    request<{ data: { itemIndex: number; accessories: ExchangeAccessory[] } }>(
      `/bills/${billId}/exchange-accessories`,
      { method: "PATCH", body: JSON.stringify(payload) },
    ),
  /** Phones sold in a period with selling prices only (staff Analytics). */
  listSales: (period: "today" | "yesterday" | "all") =>
    request<{ data: StaffSalesSummary }>(`/sales?period=${encodeURIComponent(period)}`),
  /** Exchange mobiles taken in (staff and admin; no prices). */
  listExchangeMobiles: (period: "today" | "yesterday" | "all") =>
    request<{ data: ExchangeMobilesSummary }>(
      `/exchanges?period=${encodeURIComponent(period)}`,
    ),
  /** Last 12 months, month by month and day by day (admin). */
  analyticsMonthly: (months = 12) =>
    request<{ data: MonthlyTrend }>(`/analytics/monthly?months=${months}`),
  analyticsExchanges: (
    period: string = "all",
    options?: { from?: string; to?: string },
  ) => {
    const params = new URLSearchParams();
    if (options?.from || options?.to) {
      if (options.from) params.set("from", options.from);
      if (options.to) params.set("to", options.to);
    } else {
      params.set("period", period);
    }
    return request<{ data: AnalyticsExchangesSummary }>(
      `/analytics/exchanges?${params.toString()}`,
    );
  },
  analyticsPurchases: (
    period: string = "all",
    options?: { from?: string; to?: string },
  ) => {
    const params = new URLSearchParams();
    if (options?.from || options?.to) {
      if (options.from) params.set("from", options.from);
      if (options.to) params.set("to", options.to);
    } else {
      params.set("period", period);
    }
    return request<{ data: AnalyticsPurchasesSummary }>(
      `/analytics/purchases?${params.toString()}`,
    );
  },
  analyticsCustomerPayouts: (
    period: string = "all",
    options?: { from?: string; to?: string },
  ) => {
    const params = new URLSearchParams();
    if (options?.from || options?.to) {
      if (options.from) params.set("from", options.from);
      if (options.to) params.set("to", options.to);
    } else {
      params.set("period", period);
    }
    return request<{ data: AnalyticsCustomerPayoutsSummary }>(
      `/analytics/customer-payouts?${params.toString()}`,
    );
  },
  /** Download the "money given to customers" list as a PDF. */
  downloadCustomerPayoutsPdf: async (
    period: string = "all",
    options?: { from?: string; to?: string },
  ) => {
    const params = new URLSearchParams();
    if (options?.from || options?.to) {
      if (options.from) params.set("from", options.from);
      if (options.to) params.set("to", options.to);
    } else {
      params.set("period", period);
    }
    const token = getAuthToken();
    const response = await fetch(
      `${API_BASE}/analytics/customer-payouts/pdf?${params.toString()}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    );
    if (!response.ok) {
      let message = "Could not download PDF";
      try {
        const body = (await response.json()) as { error?: string };
        if (body.error) message = body.error;
      } catch {
        /* not JSON */
      }
      throw new Error(message);
    }
    const blob = await response.blob();
    const disposition = response.headers.get("Content-Disposition") || "";
    const match = /filename="?([^"]+)"?/i.exec(disposition);
    const filename = match?.[1] || "money-given-to-customers.pdf";
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  },
  listFinanceCompanies: () =>
    request<{ data: FinanceCompany[] }>("/finance-companies"),
  createFinanceCompany: (name: string) =>
    request<{ data: FinanceCompany; created: boolean }>("/finance-companies", {
      method: "POST",
      body: JSON.stringify({ name }),
    }),
  listMobileCatalog: () =>
    request<{ data: MobileCatalog[] }>("/mobile-catalog"),
  listPhoneModels: (platform?: "IOS" | "ANDROID") => {
    const query = platform
      ? `?platform=${encodeURIComponent(platform)}`
      : "";
    return request<{ data: PhoneModel[] }>(`/phone-models${query}`);
  },
  createPhoneModel: (payload: {
    platform: "IOS" | "ANDROID";
    name: string;
    storage: string;
    ram?: string | null;
  }) =>
    request<{ data: PhoneModel }>("/phone-models", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  createMobile: (payload: {
    name: string;
    platform: "IOS" | "ANDROID";
    condition: "NEW" | "USED";
    color: string;
    storage: string;
    ram?: string;
  }) =>
    request<{ data: MobileCatalog; created: boolean }>("/mobile-catalog", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  listStock: (
    condition?: "NEW" | "USED",
    includeIds?: string[],
    kind?: "MOBILE" | "ACCESSORY" | "ALL",
  ) => {
    const params = new URLSearchParams();
    if (condition) params.set("condition", condition);
    if (kind) params.set("kind", kind);
    if (includeIds?.length) params.set("includeIds", includeIds.join(","));
    const query = params.toString();
    return request<{ data: StockItem[] }>(
      `/stock${query ? `?${query}` : ""}`,
    );
  },
  /**
   * Stock PDF for one condition, as a blob so the caller can both save it and
   * hand it to the share sheet without fetching twice.
   */
  fetchStockExportPdf: async (condition: "NEW" | "USED") => {
    const token = getAuthToken();
    const params = new URLSearchParams({ condition });
    const response = await fetch(`${API_BASE}/stock/export?${params}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) {
      let message = "Could not build the stock PDF";
      try {
        const body = await response.json();
        message = body.error || message;
      } catch {
        // Not JSON — keep the default message.
      }
      throw new ApiError(message, response.status);
    }
    const blob = await response.blob();
    const disposition = response.headers.get("Content-Disposition") || "";
    const match = /filename="?([^"]+)"?/i.exec(disposition);
    return {
      blob,
      filename:
        match?.[1] ||
        `${condition === "USED" ? "old" : "new"}-mobiles.pdf`,
      unitCount: Number(response.headers.get("X-Unit-Count") || 0),
      modelCount: Number(response.headers.get("X-Model-Count") || 0),
    };
  },
  listAccessoryNames: () =>
    request<{ data: string[] }>("/stock/accessory-names"),
  listAccessoryDetails: () =>
    request<{
      data: { name: string; inStock: number; lastPrice: number; lastSupplier: string | null }[];
    }>("/stock/accessory-names?detail=1"),
  createAccessories: (payload: {
    name: string;
    purchasePrice: number;
    serials: string[];
    supplierId?: string | null;
    supplierName?: string | null;
    supplierPhone?: string | null;
    payment?: PaymentAtPurchase | null;
  }) =>
    request<{ data: StockItem[] }>("/stock/accessories", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  findAvailableStockByImei: (imei: string, signal?: AbortSignal) => {
    const params = new URLSearchParams({ imei: imei.replace(/\D/g, "") });
    return request<{ data: StockItem }>(`/stock/lookup?${params}`, {
      signal,
    });
  },
  findAvailableStockBySerial: (serial: string, signal?: AbortSignal) => {
    const params = new URLSearchParams({
      serial: serial.replace(/\s+/g, "").trim(),
    });
    return request<{ data: StockItem }>(`/stock/lookup?${params}`, {
      signal,
    });
  },
  traceStockByImei: (imei: string, signal?: AbortSignal) => {
    const params = new URLSearchParams({ imei: imei.replace(/\D/g, "") });
    return request<{ data: StockImeiTrace }>(`/stock/trace?${params}`, {
      signal,
    });
  },
  createStockItem: (payload: {
    condition: "NEW" | "USED";
    platform: "IOS" | "ANDROID";
    mobileName: string;
    storage: string;
    ram?: string;
    color: string;
    imei?: string;
    serialNumber?: string;
    purchasePrice: number;
    suppliers?: string[];
    supplierId?: string | null;
  }) =>
    request<{ data: StockItem }>("/stock", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  /** Photos of a phone on the customer website; replaces the saved set. */
  setStockPhotos: (id: string, photoIds: string[]) =>
    request<{ data: { id: string; sitePhotoIds: string[] } }>(
      `/stock/${encodeURIComponent(id)}/photos`,
      { method: "PUT", body: JSON.stringify({ photoIds }) },
    ),
  updateStockItem: (
    id: string,
    payload: {
      mobileName: string;
      platform: "IOS" | "ANDROID";
      condition?: "NEW" | "USED";
      storage: string;
      ram?: string;
      color: string;
      purchasePrice: number;
      imei?: string;
      serialNumber?: string;
      supplierId?: string | null;
      suppliers?: string[];
      receivedAccessories?: string | null;
    },
  ) =>
    request<{ data: StockItem }>(`/stock/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  /** Analytics → Day book: one day (YYYY-MM-DD, IST; default today). */
  dayBook: (date?: string) =>
    request<{ data: DayBook }>(`/day-book${date ? `?date=${encodeURIComponent(date)}` : ""}`),
  listLeases: (status: "ACTIVE" | "RETURNED" | "ALL" = "ACTIVE") =>
    request<{ data: { leases: Lease[]; active: number; returned: number } }>(
      `/leases?status=${status}`,
    ),
  getLease: (id: string) => request<{ data: Lease }>(`/leases/${encodeURIComponent(id)}`),
  createLease: (payload: {
    customerName: string;
    customerPhone: string;
    stockItemId?: string | null;
    mobileName: string;
    platform: "IOS" | "ANDROID";
    storage: string;
    ram?: string | null;
    imei?: string | null;
    leaseDate: string;
    notes?: string | null;
    photoIds?: string[];
  }) =>
    request<{ data: { id: string } }>("/leases", { method: "POST", body: JSON.stringify(payload) }),
  returnLease: (id: string) =>
    request<{ data: { ok: boolean } }>(`/leases/${encodeURIComponent(id)}/return`, { method: "POST" }),
  /** Due money marked N/A (no cash / online), from the day it started counting. */
  naPayments: () =>
    request<{
      data: {
        from: string;
        total: number;
        payments: Array<{
          id: string;
          amount: number;
          date: string;
          note: string | null;
          dueId: string;
          customerName: string;
          customerPhone: string;
          invoiceNumber: string | null;
        }>;
      };
    }>("/money/na-payments"),
  deleteStockItem: (id: string) =>
    request<{
      data: { id: string; purchaseId?: string | null; purchaseDeleted?: boolean };
    }>(`/stock/${id}`, {
      method: "DELETE",
    }),
  stockHistory: (id: string) =>
    request<{ data: StockHistory }>(`/stock/${id}/history`),
  /** Admin: things deleted in the last few days (meta.days). */
  listRecycleBin: () =>
    request<{ data: RecycleBinEntry[]; meta: { days: number } }>("/recycle-bin"),
  /** Undo a delete. 409 with a reason when it can't be restored any more. */
  restoreRecycleBinEntry: (id: string) =>
    request<{ data: { kind: RecycleBinEntry["kind"]; label: string; path: string } }>(
      `/recycle-bin/${id}/restore`,
      { method: "POST" },
    ),
  /** Delete everything in the bin for good. */
  emptyRecycleBin: () =>
    request<{ data: { removed: number } }>("/recycle-bin", { method: "DELETE" }),
  /* ---- Manage users (admin only) ---- */
  listUsers: () => request<{ data: ManagedUser[] }>("/auth/users"),
  createUser: (payload: {
    name: string;
    phone: string;
    role: "ADMIN" | "STAFF";
    password: string;
  }) =>
    request<{ data: ManagedUser }>("/auth/users", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  setUserBlocked: (id: string, blocked: boolean) =>
    request<{ data: ManagedUser }>(`/auth/users/${id}/blocked`, {
      method: "PATCH",
      body: JSON.stringify({ blocked }),
    }),
  /**
   * Replaces the account's password. Existing ones are bcrypt hashes and
   * can't be read back, so setting a new one is the only option.
   */
  setUserPassword: (id: string, password: string) =>
    request<{ data: { updated: boolean } }>(`/auth/users/${id}/password`, {
      method: "PATCH",
      body: JSON.stringify({ password }),
    }),
  listSuppliers: () => request<{ data: Supplier[] }>("/suppliers"),
  listSupplierMobiles: () =>
    request<{ data: SupplierMobile[] }>("/suppliers/mobiles"),
  getSupplier: (id: string) =>
    request<{ data: SupplierDetail }>(`/suppliers/${id}`),
  downloadSupplierMobilesExport: async (
    supplierId: string,
    condition: "NEW" | "USED",
  ) => {
    const token = getAuthToken();
    const params = new URLSearchParams({ condition });
    const response = await fetch(
      `${API_BASE}/suppliers/${encodeURIComponent(supplierId)}/mobiles-export?${params}`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      },
    );
    if (!response.ok) {
      let message = "Could not download PDF";
      try {
        const body = await response.json();
        message = body.error || message;
      } catch {
        // ignore
      }
      throw new ApiError(message, response.status);
    }
    const blob = await response.blob();
    const disposition = response.headers.get("Content-Disposition") || "";
    const match = /filename="?([^"]+)"?/i.exec(disposition);
    const filename = match?.[1] || `supplier-mobiles.pdf`;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    return {
      filename,
      unitCount: Number(response.headers.get("X-Unit-Count") || 0),
      soldCount: Number(response.headers.get("X-Sold-Count") || 0),
    };
  },
  downloadSupplierMobilesExportByName: async (
    name: string,
    condition: "NEW" | "USED",
  ) => {
    const token = getAuthToken();
    const params = new URLSearchParams({ name, condition });
    const response = await fetch(
      `${API_BASE}/suppliers/export-mobiles?${params}`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      },
    );
    if (!response.ok) {
      let message = "Could not download Excel";
      try {
        const body = await response.json();
        message = body.error || message;
      } catch {
        // ignore
      }
      throw new ApiError(message, response.status);
    }
    const blob = await response.blob();
    const disposition = response.headers.get("Content-Disposition") || "";
    const match = /filename="?([^"]+)"?/i.exec(disposition);
    const filename = match?.[1] || `supplier-mobiles.xlsx`;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    return {
      filename,
      unitCount: Number(response.headers.get("X-Unit-Count") || 0),
      soldCount: Number(response.headers.get("X-Sold-Count") || 0),
    };
  },
  createSupplier: (payload: {
    name: string;
    phone?: string | null;
    address?: string | null;
    notes?: string | null;
  }) =>
    request<{ data: Supplier }>("/suppliers", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateSupplier: (
    id: string,
    payload: {
      name?: string;
      phone?: string | null;
      address?: string | null;
      notes?: string | null;
    },
  ) =>
    request<{ data: Supplier }>(`/suppliers/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  /** Admin: delete a supplier (goes to the Recycle bin). */
  deleteSupplier: (id: string) =>
    request<{ data: { id: string; stock: number; purchases: number } }>(
      `/suppliers/${id}`,
      { method: "DELETE" },
    ),
  /** Download the supplier statement PDF (purchases Cr / payments Dr). */
  downloadSupplierStatement: async (supplierId: string) => {
    const token = getAuthToken();
    const response = await fetch(
      `${API_BASE}/suppliers/${encodeURIComponent(supplierId)}/statement`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    );
    if (!response.ok) {
      let message = "Could not download statement";
      try {
        const body = (await response.json()) as { error?: string };
        if (body.error) message = body.error;
      } catch {
        /* not JSON */
      }
      throw new Error(message);
    }
    const blob = await response.blob();
    const disposition = response.headers.get("Content-Disposition") || "";
    const match = /filename="?([^"]+)"?/i.exec(disposition);
    const filename = match?.[1] || "supplier-statement.pdf";
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  },
  /** Pay a supplier's outstanding (oldest purchases first). Omit amount to pay it all. */
  paySupplier: (
    id: string,
    amount?: number,
    extra?: { method?: "cash" | "online" | "na"; paidAt?: string | null; note?: string | null },
  ) =>
    request<{
      data: { paid: number; purchasesCleared: number; outstanding: number; advance?: number };
    }>(`/suppliers/${id}/pay`, {
      method: "POST",
      body: JSON.stringify({ ...(amount === undefined ? {} : { amount }), ...(extra ?? {}) }),
    }),
  /** Analytics money books (admin): Cash / Online / Expense. */
  moneySummary: () => request<{ data: MoneySummary }>(`/money/summary`),
  moneyBook: (book: "cash" | "online") => request<{ data: MoneyBookData }>(`/money/book/${book}`),
  addMoneyEntry: (
    book: "cash" | "online",
    payload: { kind: "IN" | "OUT"; amount: number; category?: string | null; note?: string | null; date?: string | null },
  ) =>
    request<{ data: MoneyEntry & { balance: number } }>(`/money/book/${book}/entries`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  /** Opening balance of a book (₹0 = skipped). */
  setOpening: (book: "cash" | "online", amount: number, date?: string | null) =>
    request<{ data: { balance: number } }>(`/money/book/${book}/opening`, {
      method: "PUT",
      body: JSON.stringify({ amount, date }),
    }),
  deleteMoneyEntry: (id: string) =>
    request<{ data: { id: string } }>(`/money/entries/${encodeURIComponent(id)}`, { method: "DELETE" }),
  expenses: (month?: string) =>
    request<{ data: ExpenseMonth }>(`/money/expenses${month ? `?month=${encodeURIComponent(month)}` : ""}`),
  addExpense: (payload: {
    amount: number;
    category: string;
    method?: "cash" | "online" | "na";
    note?: string | null;
    date?: string | null;
  }) =>
    request<{ data: MoneyEntry }>(`/money/expenses`, { method: "POST", body: JSON.stringify(payload) }),
  /** Dues page, Supplier tab. */
  listSupplierDues: () =>
    request<{
      data: { totalOwed: number; totalAdvance: number; suppliers: SupplierDueRow[] };
    }>(`/suppliers/dues`),
  getSupplierLedger: (id: string) =>
    request<{ data: SupplierLedger }>(`/suppliers/${encodeURIComponent(id)}/ledger`),
  /** Supplier Dues: edit the latest payment; add / edit / undo a purchase by amount ("got"). */
  supplierMove: (
    id: string,
    kind: "payments" | "got",
    entryId: string | null,
    payload: { amount: number; method?: "cash" | "online" | "na"; paidAt?: string | null; note?: string | null },
  ) =>
    request<{ data: SupplierLedger }>(
      `/suppliers/${encodeURIComponent(id)}/${kind}${entryId ? `/${encodeURIComponent(entryId)}` : ""}`,
      { method: entryId ? "PUT" : "POST", body: JSON.stringify(payload) },
    ),
  undoSupplierGot: (id: string, gotId: string) =>
    request<{ data: SupplierLedger }>(
      `/suppliers/${encodeURIComponent(id)}/got/${encodeURIComponent(gotId)}`,
      { method: "DELETE" },
    ),
  undoSupplierPayment: (id: string, paymentId: string) =>
    request<{ data: SupplierLedger }>(
      `/suppliers/${encodeURIComponent(id)}/payments/${encodeURIComponent(paymentId)}`,
      { method: "DELETE" },
    ),
  createPurchase: (payload: {
    supplierId?: string | null;
    supplierName?: string | null;
    supplierPhone?: string | null;
    condition: "NEW" | "USED";
    note?: string | null;
    purchaseDate?: string | null;
    items: Array<{
      platform: "IOS" | "ANDROID";
      mobileName: string;
      storage: string;
      ram?: string;
      color: string;
      imei?: string;
      serialNumber?: string;
      purchasePrice: number;
      /** Second hand: what came with it, "BOX,CHARGER". */
      receivedAccessories?: string | null;
      /** Optional photos for the customer website. */
      photoIds?: string[];
    }>;
    payment?: PaymentAtPurchase | null;
  }) =>
    request<{ data: Purchase }>("/purchases", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  /** No amount = mark the whole purchase paid; with amount = part payment. */
  markPurchasePaid: (id: string, amount?: number) =>
    request<{ data: Purchase }>(`/purchases/${id}/mark-paid`, {
      method: "POST",
      body: JSON.stringify(amount === undefined ? {} : { amount }),
    }),
  getPurchase: (id: string) =>
    request<{ data: Purchase }>(`/purchases/${id}`),
  listPurchases: (supplierId?: string) => {
    const params = new URLSearchParams();
    if (supplierId) params.set("supplierId", supplierId);
    const query = params.toString();
    return request<{ data: Purchase[] }>(
      `/purchases${query ? `?${query}` : ""}`,
    );
  },
  /** New Bill → Due: other dues of this phone and how it paid before. */
  dueHistory: (phone: string, exclude?: string, init?: RequestInit) =>
    request<{ data: DueHistory | null }>(
      `/dues/history?phone=${encodeURIComponent(phone)}${exclude ? `&exclude=${encodeURIComponent(exclude)}` : ""}`,
      init,
    ),
  /** Dues back to 0, matched by name / phone / invoice. */
  searchClearedDues: (q: string, init?: RequestInit) =>
    request<{ data: ClearedDueItem[] }>(`/dues/cleared?q=${encodeURIComponent(q)}`, init),
  listDues: (period: string = "all") =>
    request<{ data: DuesSummary }>(
      `/dues?period=${encodeURIComponent(period)}`,
    ),
  getCustomerDue: (id: string) =>
    request<{ data: CustomerDueDetail }>(`/dues/${encodeURIComponent(id)}`),
  /** Download one customer's due statement PDF (purchase + payments + delay). */
  downloadDueStatement: async (id: string) => {
    const token = getAuthToken();
    const response = await fetch(
      `${API_BASE}/dues/${encodeURIComponent(id)}/statement`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    );
    if (!response.ok) {
      let message = "Could not download statement";
      try {
        const body = (await response.json()) as { error?: string };
        if (body.error) message = body.error;
      } catch {
        /* not JSON */
      }
      throw new Error(message);
    }
    const blob = await response.blob();
    const disposition = response.headers.get("Content-Disposition") || "";
    const match = /filename="?([^"]+)"?/i.exec(disposition);
    const filename = match?.[1] || "due-statement.pdf";
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  },
  listFinanceDues: () =>
    request<{ data: FinanceDuesSummary }>("/dues/finance"),
  markFinanceReceived: (id: string, slots: Array<1 | 2>) =>
    request<{ data: Bill }>(`/dues/finance/${id}/receive`, {
      method: "PATCH",
      body: JSON.stringify({ slots }),
    }),
  unmarkFinanceReceived: (id: string, slots: Array<1 | 2>) =>
    request<{ data: Bill }>(`/dues/finance/${id}/unreceive`, {
      method: "PATCH",
      body: JSON.stringify({ slots }),
    }),
  settleDue: (
    id: string,
    payload: {
      mode: "full" | "custom";
      method: "cash" | "online" | "card" | "na";
      amount?: number;
      nextDueDate?: string | null;
      /** Day it was received, YYYY-MM-DD (default today). */
      paidAt?: string | null;
      /** What it was for, shown on the entry. */
      note?: string | null;
      photoIds?: string[];
    },
  ) =>
    request<{ data: Bill }>(`/dues/${id}/settle`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  /** New khata entry without a purchase (Dues "+"). */
  createDuePerson: (payload: {
    customerName: string;
    customerPhone: string;
    direction: "gave" | "got";
    amount: number;
    method?: "cash" | "online" | "card" | "na";
    note?: string | null;
    dueDate?: string | null;
    /** Day it was given / received, YYYY-MM-DD (default today). */
    entryDate?: string | null;
  }) =>
    request<{ data: CustomerDueDetail }>(`/dues/people`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  /** "You gave": add money given / owed on this due without a new bill. */
  addDueCharge: (
    id: string,
    payload: {
      amount: number;
      note?: string | null;
      dueDate?: string | null;
      /** Day it was given, YYYY-MM-DD (default today). */
      givenAt?: string | null;
      photoIds?: string[];
    },
  ) =>
    request<{ data: CustomerDueDetail }>(`/dues/${encodeURIComponent(id)}/charges`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  undoDueCharge: (id: string, chargeId: string) =>
    request<{ data: CustomerDueDetail }>(
      `/dues/${encodeURIComponent(id)}/charges/${encodeURIComponent(chargeId)}`,
      { method: "DELETE" },
    ),
  setDueDate: (id: string, dueDate: string | null) =>
    request<{ data: CustomerDueDetail }>(`/dues/${encodeURIComponent(id)}/due-date`, {
      method: "PATCH",
      body: JSON.stringify({ dueDate }),
    }),
  /** Edit any payment received on a due (admin). */
  editDuePayment: (
    id: string,
    paymentId: string,
    payload: { amount: number; method: "cash" | "online" | "card" | "na"; paidAt?: string | null; note?: string | null },
  ) =>
    request<{ data: CustomerDueDetail }>(
      `/dues/${encodeURIComponent(id)}/payments/${encodeURIComponent(paymentId)}`,
      { method: "PUT", body: JSON.stringify(payload) },
    ),
  editDueCharge: (
    id: string,
    chargeId: string,
    payload: { amount: number; note?: string | null; dueDate?: string | null; givenAt?: string | null },
  ) =>
    request<{ data: CustomerDueDetail }>(
      `/dues/${encodeURIComponent(id)}/charges/${encodeURIComponent(chargeId)}`,
      { method: "PUT", body: JSON.stringify(payload) },
    ),
  /** Delete a payment received on a due (admin). */
  undoDuePayment: (id: string, paymentId: string) =>
    request<{ data: CustomerDueDetail }>(
      `/dues/${encodeURIComponent(id)}/payments/${encodeURIComponent(paymentId)}`,
      { method: "DELETE" },
    ),
  pdfUrl: (id: string) => {
    const token = getAuthToken();
    const base = `${API_BASE}/bills/${id}/pdf`;
    return token ? `${base}?token=${encodeURIComponent(token)}` : base;
  },
  backupStatus: () =>
    request<{
      data: {
        sqlite: boolean;
        canRestore: boolean;
        approxDbBytes: number | null;
        confirmPhrase: string;
      };
    }>("/reports/backup-status"),
  sendBackupEmail: (scope: "today" | "all" = "all", force = true) =>
    request<{
      data: {
        skipped: boolean;
        scope?: string;
        filename?: string;
        dbFilename?: string | null;
        dbBytes?: number | null;
        billCount?: number;
        emailedTo?: string;
        message?: string;
        dateKey?: string;
      };
    }>("/reports/send", {
      method: "POST",
      body: JSON.stringify({ scope, force }),
    }),
  downloadBackupZip: async () => {
    const token = getAuthToken();
    let response: Response;
    try {
      response = await fetch(`${API_BASE}/reports/download-backup-zip`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
    } catch {
      throw new ApiError(
        "Cannot reach the server. Make sure the API is running on port 4000.",
        0,
      );
    }

    if (response.status === 401) {
      clearAuthToken();
      if (!window.location.pathname.startsWith("/login")) {
        window.location.assign("/login");
      }
    }

    if (!response.ok) {
      let message = "Could not download backup zip";
      try {
        const body = await response.json();
        message = body.error || message;
      } catch {
        /* ignore */
      }
      throw new ApiError(message, response.status);
    }

    const blob = await response.blob();
    const disposition = response.headers.get("Content-Disposition") || "";
    const match = /filename="?([^"]+)"?/i.exec(disposition);
    const filename = match?.[1] || `SurajMobile-Backup.zip`;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    return {
      filename,
      excelFilename: response.headers.get("X-Excel-Filename") || null,
      dbFilename: response.headers.get("X-Db-Filename") || null,
    };
  },
  restoreDatabase: async (file: File, confirm: string) => {
    const token = getAuthToken();
    const form = new FormData();
    form.append("database", file);
    form.append("confirm", confirm);

    let response: Response;
    try {
      response = await fetch(`${API_BASE}/reports/restore-db`, {
        method: "POST",
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: form,
      });
    } catch {
      throw new ApiError(
        "Cannot reach the server. Make sure the API is running on port 4000.",
        0,
      );
    }

    if (response.status === 401) {
      clearAuthToken();
      if (!window.location.pathname.startsWith("/login")) {
        window.location.assign("/login");
      }
    }

    if (!response.ok) {
      let message = "Restore failed";
      try {
        const body = await response.json();
        message = body.error || message;
        if (body.detail && typeof body.detail === "string") {
          message = `${message}: ${body.detail}`;
        }
      } catch {
        /* ignore */
      }
      throw new ApiError(message, response.status);
    }

    return response.json() as Promise<{
      data: {
        ok: boolean;
        bytes: number;
        restarting: boolean;
        message: string;
        previousBackupPath: string | null;
      };
    }>;
  },
};

export function formatINR(amount: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(amount || 0);
}

/** Display IMEI and/or serial for a stock unit. */
/** Sold units bought back later keep their old ID as `ID~stockId`; show just ID. */
function liveStockId(value?: string | null) {
  return value ? value.split("~")[0] : value;
}

export function formatStockUnitId(item: {
  imei?: string | null;
  serialNumber?: string | null;
}) {
  const imei = liveStockId(item.imei);
  const serialNumber = liveStockId(item.serialNumber);
  if (imei && serialNumber) {
    return `${imei} · SN ${serialNumber}`;
  }
  return imei || serialNumber || "—";
}

export function formatFinanceCompanies(
  name1?: string | null,
  name2?: string | null,
) {
  return [name1, name2].map((n) => n?.trim()).filter(Boolean).join(" + ");
}

export function round2(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
