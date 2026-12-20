import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import clsx from "clsx";
import { CalendarClock, HandCoins, Landmark, Loader2, MessageCircle, Pencil, Phone, Plus, Search, Trash2, X } from "lucide-react";
import { BackLink } from "../components/ui";
import { textMatch } from "../lib/textMatch";
import { accApi, type LenderDetail, type LenderRow, type LoanEntry, type LoanSummary } from "./accApi";
import { Empty, Sheet, errorText, inr, shortDate, toast, todayInput } from "./shared";
import { typedPhone } from "../lib/phone";

/* ---------------- small pieces ---------------- */

/** Height of the phone bottom menu (0 on desktop), so a bar can sit just above it. */
function useBottomNavHeight() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const nav = document.querySelector<HTMLElement>(".babu-mobile-nav");
    if (!nav) return;
    const read = () => setHeight(getComputedStyle(nav).display === "none" ? 0 : nav.getBoundingClientRect().height);
    read();
    const observer = new ResizeObserver(read);
    observer.observe(nav);
    window.addEventListener("resize", read);
    return () => (observer.disconnect(), window.removeEventListener("resize", read));
  }, []);
  return height;
}

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

const AVATAR_TONES = ["#4F46E5", "#0E9E76", "#D97706", "#DB2777", "#0891B2", "#7C3AED"];
function avatarTone(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return AVATAR_TONES[h % AVATAR_TONES.length];
}

function Avatar({ name, big }: { name: string; big?: boolean }) {
  return (
    <span className={clsx("acc-loan-avatar", big && "is-big")} style={{ background: avatarTone(name) }} aria-hidden>
      {initials(name) || "?"}
    </span>
  );
}

/** Enter moves to the next field in the form; on the last one it submits. */
function enterNext(e: KeyboardEvent<HTMLElement>, submit: () => void) {
  if (e.key !== "Enter") return;
  e.preventDefault();
  e.stopPropagation();
  const form = e.currentTarget.closest(".acc-loan-form");
  const fields = [...(form?.querySelectorAll<HTMLInputElement>("input:not([type=hidden])") ?? [])];
  const i = fields.indexOf(e.currentTarget as HTMLInputElement);
  if (i >= 0 && i < fields.length - 1) fields[i + 1].focus();
  else submit();
}

function monthlyText(amount: number, rate: number) {
  return amount > 0 && rate > 0 ? `= ${inr((amount * rate) / 100)} interest per month` : "Interest is added every 30 days";
}

/* ---------------- list ---------------- */

export function AccLoansPage() {
  const [rows, setRows] = useState<LenderRow[] | null>(null);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    accApi
      .loans()
      .then(({ data }) => setRows(data))
      .catch((err) => toast(errorText(err), { tone: "error" }));
  }, []);

  const totals = useMemo(() => {
    const t = { total: 0, principal: 0, interestDue: 0, monthly: 0, next: null as string | null };
    for (const r of rows ?? []) {
      t.total += r.summary.total;
      t.principal += r.summary.principal;
      t.interestDue += r.summary.interestDue;
      t.monthly += r.summary.monthlyInterest;
      const n = r.summary.nextInterestDate;
      if (n && (!t.next || n < t.next)) t.next = n;
    }
    return t;
  }, [rows]);

  const shown = (rows ?? []).filter((r) => textMatch(`${r.name} ${r.phone}`, q));
  const open = (rows ?? []).filter((r) => r.summary.total > 0.5).length;

  return (
    <div className="acc-page acc-loans">
      <div className="acc-title-row">
        <h1>Loans</h1>
        <button type="button" className="acc-btn is-primary is-small acc-loan-add" onClick={() => setAdding(true)}>
          <Plus /> New person
        </button>
      </div>

      <section className="acc-loan-hero">
        <span className="acc-loan-hero-label">You owe in total</span>
        <strong className="acc-loan-hero-total">{inr(totals.total)}</strong>
        <span className="acc-loan-hero-sub">
          {rows ? `${open} ${open === 1 ? "person" : "people"}` : "…"}
          {totals.next ? ` · next interest ${shortDate(totals.next)}` : ""}
        </span>
        <div className="acc-loan-stats">
          <span>
            <small>Loan amount</small>
            <b>{inr(totals.principal)}</b>
          </span>
          <span className="is-red">
            <small>Interest due</small>
            <b>{inr(totals.interestDue)}</b>
          </span>
          <span className="is-amber">
            <small>Interest / month</small>
            <b>{inr(totals.monthly)}</b>
          </span>
        </div>
      </section>

      {rows && rows.length > 5 ? (
        <label className="acc-search acc-loan-search">
          <Search aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or mobile…" />
        </label>
      ) : null}

      {!rows ? (
        <div className="acc-loan-loading">
          <Loader2 className="acc-spin" />
        </div>
      ) : !rows.length ? (
        <Empty title="No loans yet">Tap “New person” to add who you took money from.</Empty>
      ) : (
        <ul className="acc-loan-list">
          {shown.map((r) => {
            const settled = r.summary.total <= 0.5;
            return (
              <li key={r.id}>
                <Link to={`/acc/loans/${r.id}`} className={clsx("acc-loan-card", settled && "is-settled")}>
                  <Avatar name={r.name} />
                  <span className="acc-loan-card-text">
                    <strong>{r.name}</strong>
                    <small>
                      {settled
                        ? "All paid"
                        : r.summary.monthlyInterest > 0
                          ? `${inr(r.summary.monthlyInterest)}/month${r.summary.nextInterestDate ? ` · next ${shortDate(r.summary.nextInterestDate)}` : ""}`
                          : "No interest"}
                    </small>
                  </span>
                  <span className="acc-loan-card-amt">
                    <b>{settled ? "Settled" : inr(r.summary.total)}</b>
                    {!settled && r.summary.interestDue > 0 ? <small>incl. {inr(r.summary.interestDue)} interest</small> : null}
                  </span>
                </Link>
              </li>
            );
          })}
          {!shown.length ? <li className="acc-loan-none">Nobody matches “{q.trim()}”.</li> : null}
        </ul>
      )}

      <LenderSheet
        open={adding}
        onClose={() => setAdding(false)}
        onSaved={(d) => {
          setAdding(false);
          navigate(`/acc/loans/${d.id}`);
        }}
      />
    </div>
  );
}

/** Add a person (with the first money taken), or edit name / number. */
function LenderSheet({
  open,
  onClose,
  onSaved,
  lender,
  onRemove,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (d: LenderDetail) => void;
  lender?: LenderDetail;
  onRemove?: () => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [amount, setAmount] = useState("");
  const [rate, setRate] = useState("");
  const [date, setDate] = useState(todayInput());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(lender?.name ?? "");
    setPhone(lender?.phone ?? "");
    setAmount("");
    setRate("");
    setDate(todayInput());
  }, [open, lender]);

  async function save() {
    if (!name.trim()) return void toast("Enter the name", { tone: "error" });
    setBusy(true);
    try {
      const { data } = lender
        ? await accApi.updateLender(lender.id, { name, phone, note: lender.note })
        : await accApi.addLender({ name, phone, amount: Number(amount) || 0, ratePct: Number(rate) || 0, date });
      toast(lender ? "Saved" : `${name.trim()} added`, { tone: "success" });
      onSaved(data);
    } catch (err) {
      toast(errorText(err), { tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={() => !busy && onClose()}
      title={lender ? "Edit person" : "New person"}
      subtitle={lender ? undefined : "Who you took money from"}
      footer={
        <div className="acc-btn-row is-stretch">
          {onRemove ? (
            <button type="button" className="acc-btn acc-loan-remove" onClick={onRemove} disabled={busy}>
              <Trash2 /> Remove
            </button>
          ) : null}
          <button type="button" className="acc-btn is-primary acc-loan-save" onClick={() => void save()} disabled={busy}>
            {busy ? <Loader2 className="acc-spin" /> : null} Save
          </button>
        </div>
      }
    >
      <div className="acc-loan-form">
        <label className="acc-loan-field">
          <span>Name *</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Ramesh Jain" autoFocus onKeyDown={(e) => enterNext(e, save)} />
        </label>
        <label className="acc-loan-field">
          <span>Mobile number</span>
          <input
            value={phone}
            onChange={(e) => setPhone(typedPhone(e.target.value))}
            inputMode="numeric"
            placeholder="10 digits"
            onKeyDown={(e) => enterNext(e, save)}
          />
        </label>
        {lender ? null : (
          <>
            <div className="acc-loan-divider">Money taken (optional)</div>
            <div className="acc-loan-row2">
              <label className="acc-loan-field is-red">
                <span>Amount taken</span>
                <span className="acc-loan-money">
                  <b>₹</b>
                  <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" type="number" min={0} placeholder="0" onKeyDown={(e) => enterNext(e, save)} />
                </span>
              </label>
              <label className="acc-loan-field is-amber">
                <span>Interest % / month</span>
                <span className="acc-loan-money is-suffix">
                  <input value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" type="number" min={0} step="0.1" placeholder="e.g. 2" onKeyDown={(e) => enterNext(e, save)} />
                  <b>%</b>
                </span>
              </label>
            </div>
            <p className="acc-loan-hint">{monthlyText(Number(amount), Number(rate))}</p>
            <label className="acc-loan-field">
              <span>Date taken</span>
              <input type="date" value={date} max={todayInput()} onChange={(e) => setDate(e.target.value)} onKeyDown={(e) => enterNext(e, save)} />
            </label>
          </>
        )}
      </div>
    </Sheet>
  );
}

/* ---------------- one person ---------------- */

const ENTRY_LABEL: Record<LoanEntry["kind"], string> = {
  BORROW: "Loan taken",
  INTEREST: "Interest",
  PAY_PRINCIPAL: "Paid loan",
  PAY_INTEREST: "Paid interest",
};

export function AccLoanDetailPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState<LenderDetail | null>(null);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<"took" | "paid" | null>(null);
  const navHeight = useBottomNavHeight();
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState<LoanEntry | "person" | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    accApi
      .loan(id)
      .then(({ data }) => setData(data))
      .catch((err) => setError(errorText(err)));
  }, [id]);

  async function remove() {
    if (!data || !removing) return;
    setBusy(true);
    try {
      if (removing === "person") {
        await accApi.deleteLender(data.id);
        toast(`${data.name} removed`);
        navigate("/acc/loans", { replace: true });
        return;
      }
      const { data: fresh } = await accApi.deleteLoanEntry(data.id, removing.id);
      setData(fresh);
      toast("Entry removed");
      setRemoving(null);
    } catch (err) {
      toast(errorText(err), { tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  if (error) {
    return (
      <div className="acc-page acc-loans">
        <BackLink to="/acc/loans" historyBack>
          Loans
        </BackLink>
        <Empty title="Couldn't open">{error}</Empty>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="acc-page acc-loans">
        <div className="acc-loan-loading">
          <Loader2 className="acc-spin" />
        </div>
      </div>
    );
  }

  const s = data.summary;
  const settled = s.total <= 0.5;
  const tookCount = data.entries.filter((e) => e.kind === "BORROW").length;
  const paidCount = data.entries.filter((e) => e.kind === "PAY_PRINCIPAL" || e.kind === "PAY_INTEREST").length;

  return (
    <div className="acc-page acc-loans acc-loan-detail">
      <BackLink to="/acc/loans" historyBack>
        Loans
      </BackLink>

      <header className="acc-loan-head">
        <Avatar name={data.name} big />
        <span className="acc-loan-head-text">
          <h1>{data.name}</h1>
          <small>{data.phone || "No mobile number"}</small>
        </span>
        <span className="acc-loan-head-actions">
          {data.phone ? (
            <>
              <a href={`tel:${data.phone}`} aria-label="Call">
                <Phone />
              </a>
              <a href={`https://wa.me/91${data.phone}`} target="_blank" rel="noreferrer" aria-label="WhatsApp">
                <MessageCircle />
              </a>
            </>
          ) : null}
          <button type="button" onClick={() => setEditing(true)} aria-label="Edit or remove">
            <Pencil />
          </button>
        </span>
      </header>

      <section className={clsx("acc-loan-balance", settled && "is-settled")}>
        <span className="acc-loan-balance-label">{settled ? "All paid" : "You will pay"}</span>
        <strong>{settled ? "Settled" : inr(s.total)}</strong>
        {!settled ? (
          <span className="acc-loan-balance-split">
            Loan {inr(s.principal)} <i>+</i> Interest <em>{inr(s.interestDue)}</em>
          </span>
        ) : null}
        <div className="acc-loan-stats">
          <span className="is-amber">
            <small>Interest / month</small>
            <b>{inr(s.monthlyInterest)}</b>
          </span>
          <span>
            <small>Next interest</small>
            <b>{s.nextInterestDate ? shortDate(s.nextInterestDate) : "—"}</b>
          </span>
          <span className="is-green">
            <small>Paid so far</small>
            <b>{inr(s.paidTotal)}</b>
          </span>
        </div>
      </section>

      <div className="acc-loan-entries-head">
        <h2>Entries</h2>
        <small>
          {tookCount} taken · {paidCount} paid
        </small>
      </div>

      <div className="acc-loan-table">
        <div className="acc-loan-tr is-head">
          <span>Entry</span>
          <span>Taken</span>
          <span>Paid</span>
        </div>
        <ol>
          {data.entries.map((e) => {
            const plus = e.kind === "BORROW" || e.kind === "INTEREST";
            return (
              <li key={e.id} className={clsx("acc-loan-tr", `is-${e.kind.toLowerCase().replace("_", "-")}`)}>
                <span className="acc-loan-entry">
                  <b>
                    <i>{shortDate(e.date)} ·</i> {ENTRY_LABEL[e.kind]}
                  </b>
                  <small>
                    {e.kind === "BORROW" && e.ratePct > 0 ? `${e.ratePct}%/month · ` : ""}
                    {e.kind === "INTEREST" ? `Month ${e.cycle} · ` : ""}
                    {e.note ? `${e.note} · ` : ""}
                    Balance {inr(e.balance)}
                  </small>
                  {e.kind !== "INTEREST" ? (
                    <button type="button" className="acc-loan-del" onClick={() => setRemoving(e)} aria-label="Remove entry">
                      <X />
                    </button>
                  ) : null}
                </span>
                <span className="acc-loan-took">{plus ? inr(e.amount) : ""}</span>
                <span className="acc-loan-paid">{plus ? "" : inr(e.amount)}</span>
              </li>
            );
          })}
          {!data.entries.length ? <li className="acc-loan-none">No entries yet. Tap “Loan” to add money taken.</li> : null}
        </ol>
      </div>

      <div className={clsx("acc-loan-bar", navHeight > 0 && "is-docked")} style={{ bottom: navHeight > 0 ? navHeight + 8 : undefined }}>
        <button type="button" className="is-took" onClick={() => setSheet("took")}>
          <Landmark /> LOAN ₹
        </button>
        <button type="button" className="is-paid" onClick={() => setSheet("paid")} disabled={settled}>
          <HandCoins /> PAID ₹
        </button>
      </div>

      <EntrySheet mode={sheet} summary={s} lender={data} onClose={() => setSheet(null)} onSaved={(d) => (setData(d), setSheet(null))} />
      <LenderSheet
        open={editing}
        lender={data}
        onClose={() => setEditing(false)}
        onSaved={(d) => (setData(d), setEditing(false))}
        onRemove={() => (setEditing(false), setRemoving("person"))}
      />

      <Sheet
        open={Boolean(removing)}
        onClose={() => !busy && setRemoving(null)}
        title={removing === "person" ? `Remove ${data.name}?` : "Remove this entry?"}
        subtitle={removing === "person" ? "All their entries are removed too" : "Interest is worked out again"}
        footer={
          <div className="acc-btn-row is-stretch">
            <button type="button" className="acc-btn" onClick={() => setRemoving(null)} disabled={busy}>
              Cancel
            </button>
            <button type="button" className="acc-btn is-danger-solid" onClick={() => void remove()} disabled={busy}>
              {busy ? <Loader2 className="acc-spin" /> : <Trash2 />} Remove
            </button>
          </div>
        }
      >
        {removing && removing !== "person" ? (
          <p className="acc-loan-hint">
            {ENTRY_LABEL[removing.kind]} · {inr(removing.amount)} · {shortDate(removing.date)}
          </p>
        ) : (
          <p className="acc-loan-hint">This can't be undone.</p>
        )}
      </Sheet>
    </div>
  );
}

/** "Loan" (money taken, with interest %) or "Paid" (towards the loan or the interest). */
function EntrySheet({
  mode,
  summary,
  lender,
  onClose,
  onSaved,
}: {
  mode: "took" | "paid" | null;
  summary: LoanSummary;
  lender: LenderDetail;
  onClose: () => void;
  onSaved: (d: LenderDetail) => void;
}) {
  const [amount, setAmount] = useState("");
  const [rate, setRate] = useState("");
  const [towards, setTowards] = useState<"PAY_PRINCIPAL" | "PAY_INTEREST">("PAY_PRINCIPAL");
  const [date, setDate] = useState(todayInput());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!mode) return;
    setAmount("");
    // Same interest as the last money taken from this person.
    setRate(String(lender.entries.find((e) => e.kind === "BORROW")?.ratePct || ""));
    setTowards(summary.interestDue > 0 && summary.principal <= 0 ? "PAY_INTEREST" : "PAY_PRINCIPAL");
    setDate(todayInput());
    setNote("");
    window.setTimeout(() => amountRef.current?.focus(), 80);
  }, [mode, lender, summary]);

  const max = towards === "PAY_PRINCIPAL" ? summary.principal : summary.interestDue;

  async function save() {
    const value = Number(amount);
    if (!(value > 0)) return void toast("Enter the amount", { tone: "error" });
    setBusy(true);
    try {
      const { data } = await accApi.addLoanEntry(lender.id, {
        kind: mode === "took" ? "BORROW" : towards,
        amount: value,
        ratePct: mode === "took" ? Number(rate) || 0 : undefined,
        date,
        note,
      });
      toast(mode === "took" ? `Added ${inr(value)} taken` : `Saved ${inr(value)} paid`, { tone: "success" });
      onSaved(data);
    } catch (err) {
      toast(errorText(err), { tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  const took = mode === "took";
  return (
    <Sheet
      open={Boolean(mode)}
      onClose={() => !busy && onClose()}
      title={took ? "Money taken" : "Money paid"}
      subtitle={lender.name}
      className={clsx("acc-loan-sheet", took ? "is-took" : "is-paid")}
      footer={
        <button type="button" className={clsx("acc-loan-sheet-save", took ? "is-took" : "is-paid")} onClick={() => void save()} disabled={busy}>
          {busy ? <Loader2 className="acc-spin" /> : null} Save
        </button>
      }
    >
      <div className="acc-loan-form">
        {took ? null : (
          <div className="acc-loan-towards" role="group" aria-label="Paid towards">
            <button type="button" className={clsx(towards === "PAY_PRINCIPAL" && "is-on")} onClick={() => setTowards("PAY_PRINCIPAL")} disabled={summary.principal <= 0}>
              <span>Loan amount</span>
              <b>{inr(summary.principal)} left</b>
            </button>
            <button type="button" className={clsx(towards === "PAY_INTEREST" && "is-on")} onClick={() => setTowards("PAY_INTEREST")} disabled={summary.interestDue <= 0}>
              <span>Interest</span>
              <b>{inr(summary.interestDue)} due</b>
            </button>
          </div>
        )}
        <div className={clsx(took && "acc-loan-row2")}>
          <label className={clsx("acc-loan-field", took ? "is-red" : "is-green")}>
            <span>Amount</span>
            <span className="acc-loan-money is-big">
              <b>₹</b>
              <input ref={amountRef} value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" type="number" min={0} placeholder="0" onKeyDown={(e) => enterNext(e, save)} />
            </span>
          </label>
          {took ? (
            <label className="acc-loan-field is-amber">
              <span>Interest % / month</span>
              <span className="acc-loan-money is-big is-suffix">
                <input value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" type="number" min={0} step="0.1" placeholder="0" onKeyDown={(e) => enterNext(e, save)} />
                <b>%</b>
              </span>
            </label>
          ) : null}
        </div>
        {took ? (
          <p className="acc-loan-hint">{monthlyText(Number(amount), Number(rate))}</p>
        ) : max > 0 ? (
          <button type="button" className="acc-loan-chip" onClick={() => setAmount(String(max))}>
            Pay full {towards === "PAY_PRINCIPAL" ? "loan" : "interest"} · {inr(max)}
          </button>
        ) : null}
        <div className="acc-loan-row2">
          <label className="acc-loan-field">
            <span>Date</span>
            <input type="date" value={date} max={todayInput()} onChange={(e) => setDate(e.target.value)} onKeyDown={(e) => enterNext(e, save)} />
          </label>
          <label className="acc-loan-field">
            <span>Note</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" onKeyDown={(e) => enterNext(e, save)} />
          </label>
        </div>
        {took ? null : (
          <p className="acc-loan-hint">
            <CalendarClock /> Paying the loan lowers the interest from the day you pay.
          </p>
        )}
      </div>
    </Sheet>
  );
}
