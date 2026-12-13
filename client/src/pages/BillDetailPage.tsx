import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { format } from "date-fns";
import {
  ArrowLeftRight,
  Check,
  Download,
  History,
  Lock,
  PackageCheck,
  RefreshCcw,
  Pencil,
  Phone,
  Share2,
  Trash2,
  Undo2,
  UserRound,
  X,
  Wrench,
} from "lucide-react";
import { RepairCostSheet } from "../components/RepairCostSheet";
import clsx from "clsx";
import { PhotoStrip } from "../components/PhotoPicker";
import { SettleDueModal } from "../components/SettleDueModal";
import { FinanceReceivedConfirmModal } from "../components/FinanceReceivedConfirmModal";
import {
  DeleteBillModal,
  RECYCLE_BIN_DAYS,
  ReturnToStockConfirmModal,
} from "../components/RemoveConfirmModals";
import { BackLink, EmptyState, LoadingBlock } from "../components/ui";
import { api, formatINR, round2 } from "../lib/api";
import {
  financeSlotAmounts,
  financeSlotOptions,
  hasPendingFinance,
  hasReceivedFinance,
  isFinanceFullyReceived,
  type FinanceSlot,
} from "../lib/financeSlots";
import { isShareAbort, shareInvoicePdf } from "../lib/shareInvoice";
import type {
  Bill,
  BillProductReturn,
  BillPurchaseHistoryItem,
  DuePayment,
  ExchangeAccessory,
  ExchangeAccessoryKey,
} from "../types";
import {
  accessoryIcon,
  accessoryLabel,
  joinAccessoryLabels,
  parseIncludedAccessories,
} from "../lib/exchangeAccessories";
import { useAuth } from "../auth/AuthContext";
import {
  backLabel,
  billsHomePath,
  fromState,
  readFromState,
} from "../lib/navMemory";

const PAY = {
  cash: "#12B886",
  online: "#3B82F6",
  card: "#6366F1",
  finance: "#8B5CF6",
  due: "#F59E0B",
} as const;

function formatPhoneDisplay(phone: string) {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10) {
    return `${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  return phone;
}

/** "Replaced" / "Returned"; older entries made before the choice existed. */
function returnKindLabel(r: BillProductReturn) {
  if (r.kind === "REPLACE") return "Replaced";
  if (r.kind === "RETURN") return "Returned";
  return "Replaced / Returned";
}

function returnsBadge(returns: BillProductReturn[]) {
  const kinds = new Set(returns.map(returnKindLabel));
  if (kinds.size === 1) {
    const only = [...kinds][0];
    return only === "Replaced / Returned" ? "Product replaced / returned" : `Product ${only.toLowerCase()}`;
  }
  return "Product replaced / returned";
}

function createdByLabel(bill: Bill) {
  if (!bill.createdByRole) return null;
  return (
    bill.createdByName ||
    (bill.createdByRole === "ADMIN" ? "Admin" : "Staff")
  );
}

export function BillDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const from = readFromState(location.state);
  const { isAdmin, user } = useAuth();
  const [bill, setBill] = useState<Bill | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showSettle, setShowSettle] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [removeStep, setRemoveStep] = useState<"delete" | "restock" | null>(null);
  const [markingFinance, setMarkingFinance] = useState(false);
  const [financeError, setFinanceError] = useState<string | null>(null);
  const [showFinanceConfirm, setShowFinanceConfirm] = useState(false);
  const [financeConfirmMode, setFinanceConfirmMode] = useState<
    "receive" | "undo"
  >("receive");
  const [financeConfirmInitialSlots, setFinanceConfirmInitialSlots] = useState<
    FinanceSlot[] | undefined
  >(undefined);
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);

  const loadBill = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const { data } = await api.getBill(id);
      setBill(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load bill");
      setBill(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  async function setAccessoryStatus(
    itemIndex: number,
    key: ExchangeAccessoryKey,
    status: ExchangeAccessory["status"],
  ) {
    if (!bill) return;
    const { data } = await api.setExchangeAccessoryStatus(bill.id, {
      itemIndex,
      key,
      status,
    });
    setBill((current) =>
      current
        ? {
            ...current,
            exchangeItems: current.exchangeItems?.map((item, i) =>
              i === itemIndex ? { ...item, accessories: data.accessories } : item,
            ),
          }
        : current,
    );
  }

  useEffect(() => {
    void loadBill();
  }, [loadBill]);

  /** Delete / Return to Stock each get their own confirmation first. */
  function openRemoveStep(step: "delete" | "restock") {
    setDeleteError(null);
    setRemoveStep(step);
  }

  function closeRemoveStep() {
    if (deleting) return;
    setRemoveStep(null);
    setDeleteError(null);
  }

  async function confirmDelete(mode: "delete" | "restock" = "delete") {
    if (!bill || !isAdmin) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.deleteBill(bill.id, mode);
      navigate(from ?? billsHomePath(bill.withGst), { replace: true });
    } catch (err) {
      setDeleteError(
        err instanceof Error
          ? err.message
          : mode === "restock"
            ? "Failed to put these mobiles back in stock"
            : "Failed to delete bill",
      );
    } finally {
      setDeleting(false);
    }
  }

  async function markFinanceReceived(slots: FinanceSlot[]) {
    if (!isAdmin || !bill || !hasPendingFinance(bill) || slots.length === 0)
      return;
    setMarkingFinance(true);
    setFinanceError(null);
    try {
      const { data } = await api.markFinanceReceived(bill.id, slots);
      setBill(data);
      setShowFinanceConfirm(false);
    } catch (err) {
      setFinanceError(
        err instanceof Error
          ? err.message
          : "Failed to mark finance amount as received",
      );
    } finally {
      setMarkingFinance(false);
    }
  }

  async function unmarkFinanceReceived(slots: FinanceSlot[]) {
    if (!isAdmin || !bill || !hasReceivedFinance(bill) || slots.length === 0)
      return;
    setMarkingFinance(true);
    setFinanceError(null);
    try {
      const { data } = await api.unmarkFinanceReceived(bill.id, slots);
      setBill(data);
      setShowFinanceConfirm(false);
    } catch (err) {
      setFinanceError(
        err instanceof Error
          ? err.message
          : "Failed to undo finance received status",
      );
    } finally {
      setMarkingFinance(false);
    }
  }

  if (loading) {
    return <LoadingBlock label="Loading bill…" />;
  }

  if (error || !bill) {
    return (
      <div className="space-y-4">
        <BackLink to={from ?? "/bills"}>{backLabel(from)}</BackLink>
        <EmptyState
          title="Bill not found"
          description={error || "This invoice may have been removed."}
        />
      </div>
    );
  }

  const hasDue = bill.dueAmount > 0 && !bill.dueSettled;
  const fullyPaid = !bill.withGst && !hasDue;
  const exchangeGross = Number(bill.exchangeValue || 0) || 0;
  const exchangeCashReturn = Math.min(
    Math.max(Number(bill.exchangeCashReturn || 0) || 0, 0),
    exchangeGross,
  );
  const exchangeCredit = Math.max(exchangeGross - exchangeCashReturn, 0);
  const exchangeRefund =
    !bill.withGst && bill.isExchange && exchangeGross > 0
      ? Math.max(
          exchangeCashReturn + Math.max(exchangeCredit - bill.grandTotal, 0),
          0,
        )
      : 0;
  const payable = bill.withGst
    ? bill.grandTotal
    : (bill.payableAmount ?? bill.grandTotal);
  const creator = createdByLabel(bill);
  const meta = [
    `Created ${format(new Date(bill.billDate), "dd MMM yyyy")}`,
    creator ? `by ${creator}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div>
      <BackLink to={from ?? billsHomePath(bill.withGst)} className="mb-4">
        {backLabel(from)}
      </BackLink>

      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between sm:gap-5">
        <div className="min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#7A8699]">
            Invoice
          </span>
          <div className="mt-1.5 flex flex-wrap items-center gap-3">
            <h1 className="font-display text-[30px] font-bold leading-none tracking-[-0.01em] text-[#0E1626]">
              {bill.invoiceNumber}
            </h1>
            {bill.withGst ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-tide-100 px-[11px] py-1 text-xs font-semibold text-tide-600">
                GST invoice
              </span>
            ) : fullyPaid ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E7F8F1] px-[11px] py-1 text-xs font-semibold text-[#0E9E76]">
                <Check className="h-[13px] w-[13px]" strokeWidth={2.6} />
                Fully paid
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FEF3E2] px-[11px] py-1 text-xs font-semibold text-[#B76E00]">
                ● {formatINR(bill.dueAmount)} due
              </span>
            )}
            {(bill.productReturns?.length || 0) > 0 ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-[11px] py-1 text-xs font-semibold text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-300">
                <RefreshCcw className="h-[13px] w-[13px]" strokeWidth={2.4} />
                {returnsBadge(bill.productReturns ?? [])}
              </span>
            ) : null}
          </div>
          <p className="mt-1.5 text-[13px] text-[#7A8699]">{meta}</p>
        </div>

        <div className="flex w-full flex-col gap-2 sm:w-auto">
          <div className="flex w-full gap-1.5 sm:w-auto sm:flex-wrap sm:gap-2">
            {isAdmin || (bill.withGst && user?.canEditGst) ? (
              <Link
                to={`/bills/${bill.id}/edit`}
                state={location.state}
                className="bd-action flex-1 sm:flex-none"
              >
                <Pencil className="h-[15px] w-[15px] shrink-0" />
                Edit
              </Link>
            ) : null}
            <button
              type="button"
              className="bd-action flex-1 sm:flex-none"
              disabled={sharing}
              onClick={() => {
                setShareError(null);
                setSharing(true);
                void shareInvoicePdf(bill.id, bill.invoiceNumber)
                  .catch((err) => {
                    if (!isShareAbort(err)) {
                      setShareError(
                        err instanceof Error
                          ? err.message
                          : "Could not open share sheet",
                      );
                    }
                  })
                  .finally(() => setSharing(false));
              }}
            >
              <Share2 className="h-[15px] w-[15px] shrink-0" />
              <span className="truncate">{sharing ? "…" : "Share"}</span>
            </button>
            <a
              className="bd-action flex-1 sm:flex-none"
              href={api.pdfUrl(bill.id)}
              target="_blank"
              rel="noreferrer"
            >
              <Download className="h-[15px] w-[15px] shrink-0" />
              <span className="sm:hidden">PDF</span>
              <span className="hidden sm:inline">Download PDF</span>
            </a>
            {isAdmin ? (
              <button
                type="button"
                className="bd-action bd-action-danger flex-1 sm:flex-none"
                onClick={() => {
                  setDeleteError(null);
                  setShowDeleteConfirm(true);
                }}
              >
                <Trash2 className="h-[15px] w-[15px] shrink-0" />
                Delete
              </button>
            ) : null}
          </div>
          {hasDue && !bill.withGst ? (
            <button
              type="button"
              className="btn-primary w-full !rounded-[11px] !px-3.5 !py-2.5 !text-[13px] sm:w-auto"
              onClick={() => setShowSettle(true)}
            >
              <Check className="h-4 w-4" />
              Collect due
            </button>
          ) : null}
        </div>
      </div>

      {shareError ? (
        <div className="mb-4 rounded-2xl border border-orange-100 bg-orange-50 px-5 py-4 text-sm text-ember-500">
          {shareError}
        </div>
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-4">
          <section className="bd-card">
            <div className="flex items-center gap-3.5">
              <div className="grid h-[46px] w-[46px] shrink-0 place-items-center rounded-[13px] bg-gradient-to-br from-[#ffe100] to-[#ffa800] text-[#1f1600]">
                <UserRound className="h-[22px] w-[22px]" strokeWidth={2} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7A8699]">
                  Customer
                </p>
                <p className="mt-0.5 font-display text-[19px] font-semibold leading-tight text-[#0E1626]">
                  {bill.customerName}
                </p>
                <p className="mt-1 inline-flex items-center gap-1.5 text-[13px] tabular-nums text-[#3A4658]">
                  <Phone className="h-3.5 w-3.5 text-[#7A8699]" />
                  {formatPhoneDisplay(bill.customerPhone)}
                </p>
                {bill.customerAddress ? (
                  <p className="mt-1 text-[13px] text-[#7A8699]">
                    {bill.customerAddress}
                  </p>
                ) : null}
              </div>
            </div>
          </section>

          <section className="bd-card">
            <h2 className="mb-4 font-display text-base font-semibold text-[#0E1626]">
              Products
            </h2>
            <div className="space-y-4">
              {bill.items.map((item, index) => {
                const specs = [item.color, item.storage, item.ram]
                  .filter(Boolean)
                  .join(" · ");
                const subParts = [
                  `Qty ${item.quantity}`,
                  `Rate ${formatINR(item.rate)}`,
                  `GST ${item.gstPercent}%`,
                  item.imei1 ? `IMEI ${item.imei1}` : null,
                  item.serialNumber ? `Serial ${item.serialNumber}` : null,
                  item.warrantyMonths
                    ? `Warranty ${item.warrantyMonths} mo`
                    : null,
                  item.includedAccessories
                    ? `Included: ${joinAccessoryLabels(
                        parseIncludedAccessories(item.includedAccessories),
                      )}`
                    : null,
                ].filter(Boolean);
                // Every replace / return on this line, oldest first (a
                // replacement can itself be replaced or returned later).
                const itemReturns = (bill.productReturns ?? []).filter(
                  (r) =>
                    (item.id && r.billItemId === item.id) ||
                    (item.stockItemId && r.stockItemId === item.stockItemId),
                );
                const itemReturn = itemReturns[0];
                const refunded = itemReturns.reduce(
                  (sum, r) => sum + (r.kind === "RETURN" ? r.refundAmount : 0),
                  0,
                );

                return (
                  <div
                    key={item.id || `${item.productName}-${index}`}
                    className={clsx(
                      "flex items-start justify-between gap-4",
                      itemReturn &&
                        "-mx-3 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2.5 dark:border-amber-500/30 dark:bg-amber-500/10",
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-[#0E1626]">
                        <span>{item.productName}</span>
                        {item.condition === "USED" ? (
                          <span className="rounded-md bg-[#FEF3E2] px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-[#B76E00] dark:bg-amber-950/50 dark:text-amber-300">
                            OLD
                          </span>
                        ) : item.condition === "NEW" ? (
                          <span className="rounded-md bg-[#E7F8F1] px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-[#0E9E76] dark:bg-tide-100/50 dark:text-tide-400">
                            NEW
                          </span>
                        ) : null}
                        {itemReturn ? (
                          <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                            {returnKindLabel(itemReturn)}
                          </span>
                        ) : null}
                      </div>
                      {specs ? (
                        <p className="mt-1 text-[13px] font-medium text-tide-600">
                          {specs}
                        </p>
                      ) : null}
                      <p className="mt-1 text-[12.5px] leading-relaxed text-[#7A8699]">
                        {subParts.map((part, i) => (
                          <span key={part}>
                            {i > 0 ? (
                              <span className="mx-1.5 opacity-50">·</span>
                            ) : null}
                            {part}
                          </span>
                        ))}
                      </p>
                      {itemReturns.map((r, step) => (
                        <div key={`${r.stockItemId}-${step}`}>
                          <p className="mt-1 text-[12.5px] font-medium text-amber-800 dark:text-amber-300">
                            {step > 0 ? "Then " : ""}
                            {step > 0 ? returnKindLabel(r).toLowerCase() : returnKindLabel(r)} on{" "}
                            {format(new Date(r.createdAt), "dd MMM yyyy")}
                            {r.createdByName ? ` by ${r.createdByName}` : ""}
                            {r.kind === "RETURN" && r.refundAmount > 0
                              ? ` · Refunded ${formatINR(r.refundAmount)}${
                                  r.refundMethod
                                    ? ` (${r.refundMethod === "online" ? "Online" : "Cash"})`
                                    : ""
                                }`
                              : ""}
                            {r.note ? ` — ${r.note}` : ""}
                          </p>
                          {r.replacement ? (
                            <div className="mt-2 rounded-lg border border-[#CDEFE0] bg-white/80 px-2.5 py-2 dark:bg-surface">
                              <p className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#0E9E76]">
                                Given instead
                              </p>
                              <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[14px] font-semibold text-[#0E1626]">
                                {r.replacement.mobileName}
                                <span className="rounded-md bg-[#E7F8F1] px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-[#0E9E76] dark:bg-tide-100/50 dark:text-tide-400">
                                  {r.replacement.condition === "USED" ? "OLD" : "NEW"}
                                </span>
                              </p>
                              <p className="text-[12.5px] text-[#7A8699]">
                                {[
                                  r.replacement.storage,
                                  r.replacement.platform === "ANDROID" ? r.replacement.ram : null,
                                  r.replacement.color,
                                  r.replacement.imei ? `IMEI ${r.replacement.imei}` : null,
                                  r.replacement.serialNumber
                                    ? `Serial ${r.replacement.serialNumber}`
                                    : null,
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="whitespace-nowrap font-display text-[17px] font-bold tabular-nums text-[#0E1626]">
                        {formatINR(item.amount || 0)}
                      </p>
                      {refunded > 0 ? (
                        <p className="whitespace-nowrap text-[12.5px] font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                          −{formatINR(refunded)} refunded
                        </p>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {!bill.withGst && bill.isExchange ? (
            <section className="bd-card">
              <div className="mb-4 flex items-center gap-2.5">
                <span className="grid h-[26px] w-[26px] place-items-center rounded-lg bg-tide-100 text-tide-600">
                  <ArrowLeftRight className="h-[15px] w-[15px]" strokeWidth={2} />
                </span>
                <h2 className="font-display text-base font-semibold text-[#0E1626]">
                  Exchange mobile
                  {(bill.exchangeItems?.length || 0) > 1
                    ? `s (${bill.exchangeItems?.length})`
                    : ""}
                </h2>
              </div>
              <div className="space-y-4">
                {(bill.exchangeItems?.length
                  ? bill.exchangeItems
                  : bill.exchangeModel
                    ? [
                        {
                          model: bill.exchangeModel,
                          platform:
                            bill.exchangePlatform === "ANDROID"
                              ? ("ANDROID" as const)
                              : ("IOS" as const),
                          color: bill.exchangeColor || "",
                          storage: bill.exchangeStorage || "",
                          ram: bill.exchangeRam,
                          imei1: bill.exchangeImei1 || "",
                          value: bill.exchangeValue || 0,
                          notes: bill.exchangeNotes,
                        },
                      ]
                  : []
                ).map((item, index) => (
                  <div
                    key={`${item.imei1}-${index}`}
                    className="rounded-xl border border-ink-100 bg-ink-50/40 p-4"
                  >
                    <p className="mb-3 text-xs font-semibold uppercase tracking-[0.14em] text-ink-500">
                      Exchange {index + 1}
                    </p>
                    <div className="grid grid-cols-2 gap-4">
                      <Kv label="Model" value={item.model || "—"} />
                      <Kv
                        label="Exchange value"
                        value={formatINR(item.value || 0)}
                        highlight
                      />
                      <Kv label="IMEI" value={item.imei1 || "—"} />
                      <Kv
                        label="Specs"
                        value={[
                          item.color,
                          item.storage,
                          item.platform === "ANDROID" && item.ram
                            ? item.ram
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "—"}
                      />
                      {item.notes ? (
                        <Kv label="Notes" value={item.notes} full />
                      ) : null}
                    </div>
                    {"accessories" in item && item.accessories?.length ? (
                      <ExchangeAccessoryStatus
                        accessories={item.accessories}
                        onSetStatus={(key, status) =>
                          setAccessoryStatus(index, key, status)
                        }
                      />
                    ) : null}
                    {"photoIds" in item && item.photoIds?.length ? (
                      <div className="mt-3">
                        <p className="mb-1.5 text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-400">
                          Photos · {item.photoIds.length}
                        </p>
                        <PhotoStrip ids={item.photoIds} />
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {isAdmin && (bill.purchaseHistory?.length || 0) > 0 ? (
            <div className="hidden lg:block">
              <PurchaseHistorySection rows={bill.purchaseHistory!} />
            </div>
          ) : null}

          {bill.notes ? (
            <section className="bd-card">
              <h2 className="mb-3 font-display text-base font-semibold text-[#0E1626]">
                Notes
              </h2>
              <p className="text-sm leading-relaxed text-[#3A4658]">
                {bill.notes}
              </p>
            </section>
          ) : null}
        </div>

        <aside className="space-y-4">
          <section className="bd-card">
            <h2 className="mb-3.5 font-display text-base font-semibold text-[#0E1626]">
              Amount summary
            </h2>
            <SumLine label="Subtotal" value={formatINR(bill.subtotal)} muted />
            <SumLine label="GST" value={formatINR(bill.gstAmount)} muted />
            <SumLine label="Gross total" value={formatINR(bill.grandTotal)} />
            {!bill.withGst && bill.isExchange && exchangeGross > 0 ? (
              <>
                {exchangeCashReturn > 0 ? (
                  <SumLine
                    label="Exchange value"
                    value={formatINR(exchangeGross)}
                    muted
                  />
                ) : null}
                {exchangeCashReturn > 0 ? (
                  <SumLine
                    label="Fixed return to customer"
                    value={formatINR(exchangeCashReturn)}
                    exchange
                  />
                ) : null}
                <SumLine
                  label="Less: exchange credit"
                  value={`−${formatINR(exchangeCredit)}`}
                  exchange
                />
              </>
            ) : null}
            <div className="mt-2 flex items-baseline justify-between gap-3 border-t-2 border-[#0E1626] pt-3">
              <span className="text-sm font-semibold text-[#0E1626]">
                {bill.withGst ? "Invoice total" : "Payable by customer"}
              </span>
              <span className="font-display text-2xl font-bold tabular-nums tracking-[-0.01em] text-[#0E1626]">
                {formatINR(payable)}
              </span>
            </div>
            {exchangeRefund > 0 ? (
              <div className="mt-3.5 rounded-xl border border-[#F5E0BC] bg-[#FEF3E2] px-3.5 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[12.5px] font-semibold text-[#B76E00]">
                    {exchangeCashReturn > 0
                      ? "Pay customer (cash return)"
                      : "Refund due to customer"}
                  </span>
                  <span className="font-display text-lg font-bold tabular-nums text-[#B76E00]">
                    {formatINR(exchangeRefund)}
                  </span>
                </div>
                <p className="mt-1 text-[11.5px] text-[#9A7A3E]">
                  {exchangeCashReturn > 0
                    ? "Fixed cash return from the exchange mobile."
                    : "Exchange value was higher than the bill — this amount is owed back."}
                </p>
              </div>
            ) : null}
            {!bill.withGst && (bill.companyDiscount || 0) > 0 ? (
              <div className="mt-3.5 rounded-xl border border-[#D8EEE4] bg-[#E7F8F1] px-3.5 py-3">
                <SumLine
                  label="Company cashback"
                  value={`+ ${formatINR(bill.companyDiscount || 0)}`}
                />
                <div className="mt-2 flex items-baseline justify-between gap-3">
                  <span className="text-[12.5px] font-semibold text-[#0E9E76]">
                    Effective selling
                  </span>
                  <span className="font-display text-lg font-bold tabular-nums text-[#0E9E76]">
                    {formatINR(
                      round2(payable + Number(bill.companyDiscount || 0)),
                    )}
                  </span>
                </div>
                <p className="mt-1 text-[11.5px] text-[#3A8F73]">
                  Company cashback — shown on the bill as discount amount.
                </p>
              </div>
            ) : null}
          </section>

          {!bill.withGst ? (
            <section className="bd-card">
              <h2 className="mb-2 font-display text-base font-semibold text-[#0E1626]">
                Payment split
              </h2>
              <PayLine
                color={PAY.cash}
                label="Cash"
                value={formatINR(bill.cashAmount)}
                zero={!(bill.cashAmount > 0)}
              />
              <PayLine
                color={PAY.online}
                label="Online"
                value={formatINR(bill.onlineAmount)}
                zero={!(bill.onlineAmount > 0)}
              />
              <PayLine
                color={PAY.card}
                label="Card"
                value={formatINR(bill.cardAmount || 0)}
                zero={!((bill.cardAmount || 0) > 0)}
              />
              {bill.financeAmount2 && bill.financeAmount2 > 0 ? (
                <>
                  <PayLine
                    color={PAY.finance}
                    label={
                      bill.financeCompanyName
                        ? `Finance · ${bill.financeCompanyName}`
                        : "Finance 1"
                    }
                    value={formatINR(
                      Math.max(bill.financeAmount - bill.financeAmount2, 0),
                    )}
                    zero={
                      !(
                        Math.max(bill.financeAmount - bill.financeAmount2, 0) >
                        0
                      )
                    }
                  />
                  <PayLine
                    color={PAY.finance}
                    label={
                      bill.financeCompanyName2
                        ? `Finance · ${bill.financeCompanyName2}`
                        : "Finance 2"
                    }
                    value={formatINR(bill.financeAmount2)}
                    zero={!(bill.financeAmount2 > 0)}
                  />
                </>
              ) : (
                <PayLine
                  color={PAY.finance}
                  label={
                    bill.financeCompanyName
                      ? `Finance · ${bill.financeCompanyName}`
                      : "Finance"
                  }
                  value={formatINR(bill.financeAmount)}
                  zero={!(bill.financeAmount > 0)}
                />
              )}
              <PayLine
                color={PAY.due}
                label="Due"
                value={formatINR(bill.dueAmount)}
                zero={!(bill.dueAmount > 0)}
                last
              />

              {bill.financeAmount > 0 ? (
                <div className="mt-3 space-y-2">
                  {(() => {
                    const { amount1, amount2 } = financeSlotAmounts(bill);
                    const rows: Array<{
                      key: string;
                      label: string;
                      received: boolean;
                      receivedAt?: string | null;
                      slot: FinanceSlot;
                    }> = [];
                    if (amount1 > 0) {
                      rows.push({
                        key: "f1",
                        label:
                          bill.financeCompanyName?.trim() ||
                          (amount2 > 0 ? "Finance 1" : "Finance"),
                        received: Boolean(bill.financeReceived),
                        receivedAt: bill.financeReceivedAt,
                        slot: 1,
                      });
                    }
                    if (amount2 > 0) {
                      rows.push({
                        key: "f2",
                        label:
                          bill.financeCompanyName2?.trim() || "Finance 2",
                        received: Boolean(bill.financeReceived2),
                        receivedAt: bill.financeReceivedAt2,
                        slot: 2,
                      });
                    }
                    return rows.map((row) => (
                      <div
                        key={row.key}
                        className="flex flex-wrap items-center gap-2"
                      >
                        <p
                          className={`text-xs font-semibold ${
                            row.received ? "text-[#0E9E76]" : "text-[#B76E00]"
                          }`}
                        >
                          {row.label} ·{" "}
                          {row.received ? "Received" : "Pending"}
                          {row.received && row.receivedAt
                            ? ` · ${format(new Date(row.receivedAt), "dd MMM yyyy")}`
                            : ""}
                        </p>
                        {row.received && isAdmin ? (
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 rounded-lg border border-ink-200 bg-white px-2 py-1 text-[11px] font-semibold text-ink-600 transition hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800 disabled:opacity-50"
                            disabled={markingFinance}
                            onClick={() => {
                              setFinanceError(null);
                              setFinanceConfirmMode("undo");
                              setFinanceConfirmInitialSlots([row.slot]);
                              setShowFinanceConfirm(true);
                            }}
                          >
                            <Undo2 className="h-3 w-3" />
                            Undo
                          </button>
                        ) : null}
                      </div>
                    ));
                  })()}
                </div>
              ) : null}

              {bill.financeAmount > 0 &&
              hasPendingFinance(bill) &&
              isAdmin ? (
                <button
                  type="button"
                  className="btn-primary mt-4 w-full !rounded-[11px]"
                  disabled={markingFinance}
                  onClick={() => {
                    setFinanceError(null);
                    setFinanceConfirmMode("receive");
                    setFinanceConfirmInitialSlots(undefined);
                    setShowFinanceConfirm(true);
                  }}
                >
                  <Check className="h-4 w-4" />
                  {markingFinance
                    ? "Saving…"
                    : isFinanceFullyReceived(bill)
                      ? "Mark finance as received"
                      : hasReceivedFinance(bill)
                        ? "Mark remaining finance as received"
                        : "Mark finance as received"}
                </button>
              ) : null}
              {financeError ? (
                <p className="mt-3 rounded-xl bg-orange-50 px-3 py-2 text-xs font-medium text-ember-500">
                  {financeError}
                </p>
              ) : null}
            </section>
          ) : (
            <section className="bd-card">
              <h2 className="mb-2 font-display text-base font-semibold text-[#0E1626]">
                Submission invoice
              </h2>
              <p className="text-sm text-[#7A8699]">
                Payment modes are not recorded. This bill is excluded from shop
                sales.
              </p>
            </section>
          )}

          {isAdmin && (bill.purchaseHistory?.length || 0) > 0 ? (
            <div className="lg:hidden">
              <PurchaseHistorySection rows={bill.purchaseHistory!} />
            </div>
          ) : null}

          {!bill.withGst && hasDue ? (
            <div className="relative overflow-hidden rounded-2xl border border-[#F5E0BC] bg-gradient-to-br from-[#FEF3E2] to-white p-5 shadow-[0_1px_2px_rgba(16,25,40,.04),0_6px_18px_rgba(16,25,40,.05)]">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#B76E00]">
                  {bill.isPartialPaid || (bill.duePayments?.length ?? 0) > 0
                    ? "Partial paid"
                    : "Pending due"}
                </p>
                {isAdmin && bill.duePrivate ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-ink-900/[0.07] px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-ink-700">
                    <Lock className="h-3 w-3" strokeWidth={2.6} />
                    Private
                  </span>
                ) : null}
              </div>
              <p className="mt-2 font-display text-[22px] font-bold text-[#B76E00]">
                {formatINR(bill.dueAmount)}
              </p>
              <p className="mt-1 text-[13px] text-[#9A7A3E]">
                Next due ·{" "}
                {bill.dueDate
                  ? format(new Date(bill.dueDate), "dd MMM yyyy")
                  : "Not set"}
              </p>
              {(bill.duePayments?.length ?? 0) > 0 ? (
                <DuePaymentHistory
                  payments={bill.duePayments!}
                  borderClass="border-[#F5E0BC]"
                />
              ) : null}
              {isAdmin ? (
                <DuePrivateToggle
                  billId={bill.id}
                  value={Boolean(bill.duePrivate)}
                  onChange={(duePrivate) =>
                    setBill((current) =>
                      current ? { ...current, duePrivate } : current,
                    )
                  }
                />
              ) : null}
              {isAdmin ? (
                <button
                  type="button"
                  className="btn-primary mt-4 w-full !rounded-[11px]"
                  onClick={() => setShowSettle(true)}
                >
                  <Check className="h-4 w-4" />
                  Collect due
                </button>
              ) : null}
            </div>
          ) : null}

          {!bill.withGst && fullyPaid ? (
            <div className="relative overflow-hidden rounded-2xl border border-[#CDEFE0] bg-gradient-to-br from-[#E7F8F1] to-[#EAF6FF] p-5 shadow-[0_1px_2px_rgba(16,25,40,.04),0_6px_18px_rgba(16,25,40,.05)]">
              <div
                aria-hidden
                className="pointer-events-none absolute -right-[30px] -top-[30px] h-[120px] w-[120px] rounded-full bg-[radial-gradient(circle,rgba(18,184,134,.18),transparent_70%)]"
              />
              <p className="relative text-[11px] font-semibold uppercase tracking-[0.12em] text-[#0E9E76]">
                Status
              </p>
              <p className="relative mt-2 flex items-center gap-2.5 font-display text-[22px] font-bold text-[#0E1626]">
                <span className="grid h-[26px] w-[26px] place-items-center rounded-full bg-[#12B886] text-white">
                  <Check className="h-[15px] w-[15px]" strokeWidth={2.6} />
                </span>
                Fully paid
              </p>
              <p className="relative mt-1 text-[13px] text-[#0E9E76]/85">
                {bill.dueSettledAt
                  ? `Settled on ${format(new Date(bill.dueSettledAt), "dd MMM yyyy")}`
                  : "No pending amount on this invoice."}
              </p>
              {(bill.duePayments?.length ?? 0) > 0 ? (
                <DuePaymentHistory
                  payments={bill.duePayments!}
                  borderClass="border-[#CDEFE0]"
                />
              ) : null}
            </div>
          ) : null}
        </aside>
      </div>

      {isAdmin && showSettle && hasDue ? (
        <SettleDueModal
          bill={{
            id: bill.id,
            invoiceNumber: bill.invoiceNumber,
            customerName: bill.customerName,
            dueAmount: bill.dueAmount,
          }}
          onClose={() => setShowSettle(false)}
          onSettled={loadBill}
        />
      ) : null}

      <AnimatePresence>
        {showFinanceConfirm && bill.financeAmount > 0 ? (
          <FinanceReceivedConfirmModal
            mode={financeConfirmMode}
            invoiceNumber={bill.invoiceNumber}
            options={
              financeConfirmMode === "undo" &&
              financeConfirmInitialSlots?.length === 1
                ? financeSlotOptions(bill, "undo").filter((option) =>
                    financeConfirmInitialSlots.includes(option.slot),
                  )
                : financeSlotOptions(bill, financeConfirmMode)
            }
            initialSlots={financeConfirmInitialSlots}
            saving={markingFinance}
            error={financeError}
            onCancel={() => {
              if (markingFinance) return;
              setShowFinanceConfirm(false);
              setFinanceError(null);
            }}
            onConfirm={(slots) =>
              void (financeConfirmMode === "undo"
                ? unmarkFinanceReceived(slots)
                : markFinanceReceived(slots))
            }
          />
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {isAdmin && showDeleteConfirm && !removeStep ? (
          <motion.div
            className="fixed inset-0 z-50 flex items-end justify-center bg-ink-950/45 p-4 sm:items-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => !deleting && setShowDeleteConfirm(false)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="delete-bill-title"
              className="w-full max-w-md overflow-hidden sm:max-w-lg rounded-3xl border border-white/70 bg-white shadow-lift"
              initial={{ opacity: 0, y: 24, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.98 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 border-b border-ink-100 px-5 py-4">
                <h2
                  id="delete-bill-title"
                  className="mt-0.5 font-display text-xl font-semibold text-ink-900"
                >
                  Remove {bill.invoiceNumber} ({bill.customerName})?
                </h2>
                <button
                  type="button"
                  className="shrink-0 rounded-xl p-2 text-ink-400 transition hover:bg-ink-50 hover:text-ink-700"
                  onClick={() => !deleting && setShowDeleteConfirm(false)}
                  aria-label="Close"
                  disabled={deleting}
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="space-y-2 px-5 py-4 text-sm text-ink-600">
                {bill.items.some((item) => item.stockItemId) ? (
                  <p>
                    <span className="font-semibold text-ink-800">
                      Return to Stock
                    </span>
                    {" → "}bill removed, mobiles back in stock under their
                    original supplier, as if never sold (customer changed
                    their mind).
                  </p>
                ) : (
                  <p>This bill has no stock mobile to return.</p>
                )}
                <p>
                  <span className="font-semibold text-ink-800">Delete</span>
                  {" → "}invoice removed, mobiles deleted from stock.
                </p>
                <p className="text-xs text-ink-500">
                  Either way you can undo it from the Recycle bin for{" "}
                  {RECYCLE_BIN_DAYS} days.
                </p>
              </div>

              <div className="flex flex-col-reverse gap-2 border-t border-ink-100 px-5 py-4 sm:flex-row sm:justify-end">
                {bill.items.some((item) => item.stockItemId) ? (
                  <button
                    type="button"
                    className="btn-secondary whitespace-nowrap !border-ink-900 dark:!border-ink-100"
                    onClick={() => openRemoveStep("restock")}
                    disabled={deleting}
                  >
                    <PackageCheck className="h-4 w-4" />
                    Return to Stock
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-secondary whitespace-nowrap"
                    onClick={() => setShowDeleteConfirm(false)}
                    disabled={deleting}
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="button"
                  className="btn-danger whitespace-nowrap"
                  onClick={() => openRemoveStep("delete")}
                  disabled={deleting}
                >
                  <Trash2 className="h-4 w-4" />
                  Delete
                </button>
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {isAdmin && removeStep === "restock" ? (
          <ReturnToStockConfirmModal
            key="restock"
            bill={bill}
            working={deleting}
            error={deleteError}
            onCancel={closeRemoveStep}
            onConfirm={() => void confirmDelete("restock")}
          />
        ) : null}
        {isAdmin && removeStep === "delete" ? (
          <DeleteBillModal
            key="delete"
            bill={bill}
            working={deleting}
            error={deleteError}
            onCancel={closeRemoveStep}
            onConfirm={() => void confirmDelete("delete")}
          />
        ) : null}
      </AnimatePresence>
    </div>
  );
}

function PurchaseHistorySection({
  rows,
}: {
  rows: BillPurchaseHistoryItem[];
}) {
  return (
    <section className="bd-card">
      <div className="mb-4 flex items-center gap-2.5">
        <span className="grid h-[26px] w-[26px] place-items-center rounded-lg bg-[#EEF2FF] text-[#4F46E5]">
          <History className="h-[15px] w-[15px]" strokeWidth={2} />
        </span>
        <h2 className="font-display text-base font-semibold text-[#0E1626]">
          Purchase history
          {rows.length > 1 ? ` (${rows.length})` : ""}
        </h2>
      </div>
      <div className="space-y-4">
        {rows.map((row, index) => (
          <PurchaseHistoryCard
            key={row.billItemId}
            row={row}
            index={index}
            multi={rows.length > 1}
          />
        ))}
      </div>
    </section>
  );
}

function PurchaseHistoryCard({
  row,
  index,
  multi,
}: {
  row: BillPurchaseHistoryItem;
  index: number;
  multi: boolean;
}) {
  const location = useLocation();
  // Repairing cost can be added here (saved on the phone): cost goes up, profit down.
  const [repair, setRepair] = useState({ cost: row.repairCost || 0, note: row.repairNote ?? null });
  const [repairing, setRepairing] = useState(false);
  const bought = row.purchasePrice ?? row.costPrice - (row.repairCost || 0);
  const phoneDigits = (row.supplier?.phone || "").replace(/\D/g, "");
  const unitId = row.imei
    ? row.imei
    : row.serialNumber
      ? `SN ${row.serialNumber}`
      : null;

  return (
    <div className="rounded-xl border border-ink-100 bg-ink-50/40 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-ink-500">
          {multi ? `Purchase ${index + 1}` : "Stock purchase"}
          {/* Same tags as the items list above. */}
          {row.label === "Given as replacement" ? (
            <span className="rounded-md bg-[#E7F8F1] px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-[#0E9E76] dark:bg-tide-100/50 dark:text-tide-400">
              Given instead
            </span>
          ) : row.label ? (
            <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
              {row.label.startsWith("Returned") ? "Returned" : "Replaced"}
            </span>
          ) : null}
        </p>
        {unitId ? (
          <p className="font-mono text-[11px] tabular-nums text-[#7A8699]">
            {unitId}
          </p>
        ) : null}
      </div>

      <p className="mb-4 font-display text-[15px] font-semibold leading-snug text-[#0E1626]">
        {row.productName}
      </p>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#7A8699]">
            Supplier
          </p>
          {row.supplier ? (
            <Link
              to={`/suppliers/${row.supplier.id}`}
              state={fromState(location)}
              className="text-sm font-semibold text-tide-600 underline-offset-2 hover:underline"
            >
              {row.supplier.name}
            </Link>
          ) : (
            <p className="text-sm text-[#7A8699]">Unknown</p>
          )}
        </div>

        <div>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#7A8699]">
            Phone
          </p>
          <div className="flex items-center gap-2">
            <p
              className={clsx(
                "text-sm tabular-nums",
                phoneDigits ? "text-[#0E1626]" : "text-[#7A8699]",
              )}
            >
              {phoneDigits
                ? formatPhoneDisplay(phoneDigits)
                : row.supplier
                  ? "No phone"
                  : "—"}
            </p>
            {phoneDigits ? (
              <a
                href={`tel:${phoneDigits}`}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[#E8F8EF] text-[#15803D] transition hover:bg-[#DCF5E7]"
                aria-label={`Call ${row.supplier?.name || "supplier"}`}
              >
                <Phone className="h-3.5 w-3.5" strokeWidth={2.25} />
              </a>
            ) : null}
          </div>
        </div>

        <Kv
          label="Purchase date"
          value={format(new Date(row.purchaseDate), "dd MMM yyyy")}
        />
        {repair.cost > 0 ? (
          <>
            <Kv label="Purchase price" value={formatINR(bought)} />
            <div>
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#7A8699]">
                Repairing
              </p>
              <p className="text-sm font-semibold tabular-nums text-orange-600 dark:text-orange-400">
                + {formatINR(repair.cost)}
              </p>
              {repair.note ? <p className="truncate text-[11.5px] text-[#7A8699]">{repair.note}</p> : null}
            </div>
          </>
        ) : null}
        <Kv label="Cost price" value={formatINR(bought + repair.cost)} highlight />
        {row.stockItemId && (row.condition === "USED" || repair.cost > 0) ? (
          <div className="flex items-end">
            <button
              type="button"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50 px-3 text-[12.5px] font-bold text-orange-700 transition hover:bg-orange-100 dark:border-orange-400/35 dark:bg-orange-500/15 dark:text-orange-300"
              onClick={() => setRepairing(true)}
            >
              <Wrench className="h-3.5 w-3.5" />
              {repair.cost > 0 ? "Edit repairing" : "Add repairing cost"}
            </button>
          </div>
        ) : null}
      </div>
      <AnimatePresence>
        {repairing && row.stockItemId ? (
          <RepairCostSheet
            target={{
              stockItemId: row.stockItemId,
              name: row.productName,
              purchasePrice: bought,
              repairCost: repair.cost,
              repairNote: repair.note,
            }}
            onClose={() => setRepairing(false)}
            onSaved={(saved) => {
              setRepair({ cost: saved.repairCost, note: saved.repairNote });
              setRepairing(false);
            }}
          />
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/** Admin: keep this due off the staff dues page. */
function DuePrivateToggle({
  billId,
  value,
  onChange,
}: {
  billId: string;
  value: boolean;
  onChange: (next: boolean) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle(next: boolean) {
    setSaving(true);
    setError(null);
    try {
      const { data } = await api.setDuePrivate(billId, next);
      onChange(data.duePrivate);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mt-4 space-y-2">
      <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#F5E0BC] bg-white/70 px-3 py-2.5">
        <input
          type="checkbox"
          className="h-4 w-4 shrink-0 accent-[#0E1626]"
          checked={value}
          disabled={saving}
          onChange={(event) => void toggle(event.target.checked)}
        />
        <span className="text-[13px] font-medium text-[#0E1626]">
          {saving ? "Saving…" : "Keep due private"}
        </span>
      </label>
      {error ? <p className="text-xs text-rose-600">{error}</p> : null}
    </div>
  );
}

function ExchangeAccessoryStatus({
  accessories,
  onSetStatus,
}: {
  accessories: ExchangeAccessory[];
  onSetStatus: (
    key: ExchangeAccessoryKey,
    status: ExchangeAccessory["status"],
  ) => Promise<void>;
}) {
  const [busyKey, setBusyKey] = useState<ExchangeAccessoryKey | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(key: ExchangeAccessoryKey, status: ExchangeAccessory["status"]) {
    setBusyKey(key);
    setError(null);
    try {
      await onSetStatus(key, status);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update");
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="mt-4 border-t border-ink-100 pt-3">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#7A8699]">
        Came with the phone
      </p>
      <div className="flex flex-wrap gap-1.5">
        {accessories.map((acc) => {
          const Icon = accessoryIcon(acc.key);
          const pending = acc.status === "PENDING";
          const busy = busyKey === acc.key;
          return (
            <div
              key={acc.key}
              className={clsx(
                "inline-flex items-center overflow-hidden rounded-full border text-[12.5px] font-semibold",
                pending
                  ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-amber-200"
                  : "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300",
              )}
              title={
                acc.receivedAt
                  ? `Received ${format(new Date(acc.receivedAt), "dd MMM yyyy")}`
                  : undefined
              }
            >
              <span className="inline-flex items-center gap-1.5 py-1.5 pl-2.5 pr-2">
                <Icon className="h-3.5 w-3.5" strokeWidth={2.2} />
                {accessoryLabel(acc.key)}
                <span className="font-medium opacity-75">
                  · {pending ? "Pending" : "Given"}
                </span>
              </span>
              {pending ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(acc.key, "GIVEN")}
                  className="inline-flex items-center gap-1 self-stretch border-l border-amber-200 bg-white/70 px-2.5 text-[11.5px] text-ink-700 transition hover:bg-emerald-500 hover:text-white disabled:opacity-50 dark:border-amber-500/35 dark:bg-transparent dark:text-ink-800"
                >
                  <Check className="h-3 w-3" strokeWidth={3} />
                  {busy ? "Saving…" : "Received"}
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
      {error ? <p className="mt-2 text-xs text-rose-600">{error}</p> : null}
    </div>
  );
}

function Kv({
  label,
  value,
  highlight,
  muted,
  full,
}: {
  label: string;
  value: string;
  highlight?: boolean;
  muted?: boolean;
  full?: boolean;
}) {
  return (
    <div className={full ? "col-span-2" : undefined}>
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#7A8699]">
        {label}
      </p>
      <p
        className={
          highlight
            ? "font-display text-[15px] font-bold tabular-nums text-[#0E9E76]"
            : muted
              ? "text-sm tabular-nums text-[#7A8699]"
              : "text-sm tabular-nums text-[#0E1626]"
        }
      >
        {value}
      </p>
    </div>
  );
}

function SumLine({
  label,
  value,
  muted,
  exchange,
}: {
  label: string;
  value: string;
  muted?: boolean;
  exchange?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5 text-[13.5px] text-[#3A4658]">
      <span>{label}</span>
      <span
        className={
          exchange
            ? "font-semibold tabular-nums text-[#0E9E76]"
            : muted
              ? "font-medium tabular-nums text-[#7A8699]"
              : "font-medium tabular-nums text-[#0E1626]"
        }
      >
        {value}
      </span>
    </div>
  );
}

function PayLine({
  color,
  label,
  value,
  zero,
  last,
}: {
  color: string;
  label: string;
  value: string;
  zero?: boolean;
  last?: boolean;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-3 py-2 text-[13.5px] text-[#3A4658] ${
        last ? "" : "border-b border-[#E7EAF0]"
      }`}
    >
      <span className="inline-flex min-w-0 items-center gap-2.5">
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-[3px]"
          style={{ background: color }}
        />
        <span className="truncate">{label}</span>
      </span>
      <span
        className={
          zero
            ? "font-medium tabular-nums text-[#7A8699]"
            : "font-semibold tabular-nums text-[#0E1626]"
        }
      >
        {value}
      </span>
    </div>
  );
}

function DuePaymentHistory({
  payments,
  borderClass,
}: {
  payments: DuePayment[];
  borderClass: string;
}) {
  return (
    <div className={`relative mt-4 space-y-2 border-t pt-3 ${borderClass}`}>
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#7A8699]">
        Payment history
      </p>
      <ul className="space-y-2">
        {payments.map((payment) => (
          <li key={payment.id} className="text-sm">
            <p className="font-medium text-[#0E1626]">
              {formatINR(payment.amount)}
              <span className="ml-1.5 text-xs font-normal text-[#7A8699]">
                {payment.kind === "full" ? "Full" : "Partial"}
                {payment.method && payment.method !== "na"
                  ? ` · ${
                      payment.method === "cash"
                        ? "Cash"
                        : payment.method === "card"
                          ? "Card"
                          : "Online"
                    }`
                  : ""}
              </span>
            </p>
            <p className="text-xs text-[#7A8699]">
              {format(new Date(payment.paidAt), "dd MMM yyyy")}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
