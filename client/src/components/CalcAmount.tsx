import { useEffect, type ReactNode } from "react";
import { motion } from "framer-motion";
import clsx from "clsx";
import { Delete } from "lucide-react";

/**
 * Amount entry with a built-in calculator keypad (no phone keyboard).
 * The value is an expression like "1200+350×2"; evalAmount() turns it into
 * the number to save. "=" folds the expression into its result.
 */

type Op = "+" | "-" | "×" | "÷";
const OPS: Op[] = ["+", "-", "×", "÷"];
const MAX_LEN = 28;

const isOp = (ch: string): ch is Op => (OPS as string[]).includes(ch);

/** Split "1200+35%×2" into numbers, operators and "%" marks. */
function tokenize(expr: string) {
  const tokens: Array<number | Op | "%"> = [];
  let num = "";
  for (const ch of expr) {
    if (/[0-9.]/.test(ch)) {
      num += ch;
      continue;
    }
    if (num) {
      tokens.push(Number(num));
      num = "";
    }
    if (ch === "%") tokens.push("%");
    else if (isOp(ch)) tokens.push(ch);
  }
  if (num) tokens.push(Number(num));
  return tokens;
}

/**
 * Calculator rules shop owners expect: × ÷ before + −, and "%" like a
 * pocket calculator (1000 + 10% = 1100, 1000 × 10% = 100, 10% = 0.1).
 * Returns null while the expression isn't a usable amount yet.
 */
export function evalAmount(expr: string): number | null {
  const tokens = tokenize(expr.trim());
  // Drop a trailing operator ("1200+") so the live result still shows.
  while (tokens.length && isOp(String(tokens[tokens.length - 1]))) tokens.pop();
  if (!tokens.length || typeof tokens[0] !== "number") return null;

  // Terms joined by + / −; each term is a product of factors.
  let total = 0;
  let termSign: 1 | -1 = 1;
  let term: number | null = null;
  let pendingMul: "×" | "÷" | null = null;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (typeof token === "number") {
      let n = token;
      if (tokens[i + 1] === "%") {
        i += 1;
        if (pendingMul) n = n / 100; // 1000 × 10% → 100
        else if (term === null && total !== 0) n = (Math.abs(total) * n) / 100; // 1000 + 10%
        else n = n / 100;
      }
      if (term === null) term = n;
      else if (pendingMul === "×") term *= n;
      else if (pendingMul === "÷") term = n === 0 ? Number.NaN : term / n;
      pendingMul = null;
      continue;
    }
    if (token === "×" || token === "÷") {
      pendingMul = token;
      continue;
    }
    if (token === "+" || token === "-") {
      total += termSign * (term ?? 0);
      termSign = token === "+" ? 1 : -1;
      term = null;
      pendingMul = null;
    }
  }
  total += termSign * (term ?? 0);
  if (!Number.isFinite(total)) return null;
  return Math.round(total * 100) / 100;
}

/** True when the expression has an operator (so "= result" is worth showing). */
export function isExpression(expr: string) {
  return /[+\-×÷%]/.test(expr.replace(/^-/, ""));
}

function lastNumber(expr: string) {
  const match = /[0-9.]*$/.exec(expr);
  return match ? match[0] : "";
}

/** Apply one key press to the expression. */
export function pressKey(expr: string, key: string): string {
  if (key === "C") return "";
  if (key === "⌫") return expr.slice(0, -1);
  if (key === "=") {
    const result = evalAmount(expr);
    return result === null ? expr : String(result);
  }
  if (expr.length >= MAX_LEN) return expr;
  const last = expr.slice(-1);

  if (isOp(key)) {
    if (!expr) return ""; // no leading operator
    if (isOp(last)) return expr.slice(0, -1) + key; // swap operator
    if (last === ".") return expr.slice(0, -1) + key;
    return expr + key;
  }
  if (key === "%") {
    if (!expr || isOp(last) || last === "%" || last === ".") return expr;
    return expr + "%";
  }
  if (last === "%") return expr; // number can't follow "%" directly
  const current = lastNumber(expr);
  if (key === ".") {
    if (current.includes(".")) return expr;
    return expr + (current ? "." : "0.");
  }
  // Digits ("0"–"9", "00"): at most 2 decimals, no leading zeros.
  const decimals = current.includes(".") ? current.split(".")[1].length : -1;
  if (decimals >= 2) return expr;
  if (key === "00") {
    if (!current || current === "0") return expr;
    if (decimals === 1) return expr + "0";
    return expr + "00";
  }
  if (current === "0") return expr.slice(0, -1) + key;
  return expr + key;
}

function pretty(expr: string) {
  return expr.replace(/-/g, "−");
}

const money = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

/** Group the digits of each number Indian-style for display: 125000 → 1,25,000. */
function display(expr: string) {
  return pretty(expr).replace(/\d+(\.\d*)?/g, (n) => {
    const [whole, frac] = n.split(".");
    const grouped = money.format(Number(whole));
    return frac !== undefined ? `${grouped}.${frac}` : grouped;
  });
}

const KEYS: string[][] = [
  ["C", "%", "÷", "⌫"],
  ["7", "8", "9", "×"],
  ["4", "5", "6", "-"],
  ["1", "2", "3", "+"],
  ["00", "0", ".", "="],
];

export function CalcAmount({
  id,
  value,
  onChange,
  tone,
  placeholder,
  trailing,
  invalid,
}: {
  id: string;
  /** The expression typed so far ("" = empty). */
  value: string;
  onChange: (value: string) => void;
  tone: "gave" | "got";
  placeholder?: string;
  /** Right side of the amount box (the date icon). */
  trailing?: ReactNode;
  invalid?: boolean;
}) {
  const result = evalAmount(value);
  const showResult = Boolean(value) && isExpression(value);
  const accent = accentFor(tone);

  // Laptop: the keyboard works too (unless typing in a text box like Note).
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const map: Record<string, string> = {
        "*": "×",
        x: "×",
        "/": "÷",
        Backspace: "⌫",
        Delete: "C",
        Enter: "=",
        "=": "=",
      };
      const key = map[event.key] ?? event.key;
      if (/^[0-9.%+\-]$/.test(key) || ["×", "÷", "⌫", "C", "="].includes(key)) {
        event.preventDefault();
        onChange(pressKey(value, key));
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [value, onChange]);

  return (
    <div
      className={clsx(
        "flex items-center gap-1.5 rounded-2xl border-[1.5px] bg-white py-1.5 pl-3.5 pr-1.5 dark:bg-surface",
        invalid ? "border-rose-500" : accent.border,
      )}
    >
      <span className="font-display text-2xl font-bold text-ink-400">₹</span>
      <div
        id={id}
        role="textbox"
        aria-readonly="true"
        aria-label="Amount"
        aria-live="polite"
        className="flex min-h-[44px] min-w-0 flex-1 flex-col justify-center overflow-hidden"
      >
        <div className="flex min-w-0 items-center">
          <span
            className={clsx(
              "truncate font-display font-bold tabular-nums",
              value.length > 14 ? "text-xl" : "text-2xl",
              value ? "text-ink-900" : "text-ink-300",
            )}
            dir="ltr"
          >
            {value ? display(value) : display(placeholder ?? "0")}
          </span>
          <motion.span
            aria-hidden
            className={clsx("ml-0.5 h-6 w-[2px] shrink-0 rounded-full", accent.caret)}
            animate={{ opacity: [1, 0, 1] }}
            transition={{ duration: 1.1, repeat: Infinity, ease: "linear" }}
          />
        </div>
        {showResult ? (
          <span className="text-[12px] font-semibold tabular-nums text-ink-500">
            = ₹{result === null ? "…" : money.format(result)}
          </span>
        ) : null}
      </div>
      {trailing}
    </div>
  );
}

function accentFor(tone: "gave" | "got") {
  return tone === "gave"
    ? {
        border: "border-rose-400/80",
        op: "bg-rose-500/10 text-rose-600 dark:bg-rose-400/15 dark:text-rose-300",
        eq: "bg-[#D93A3F] text-white shadow-[0_10px_20px_-12px_rgba(217,58,63,0.95)]",
        caret: "bg-rose-500",
      }
    : {
        border: "border-emerald-500/80",
        op: "bg-emerald-500/10 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300",
        eq: "bg-[#0E9E76] text-white shadow-[0_10px_20px_-12px_rgba(14,158,118,0.95)]",
        caret: "bg-emerald-500",
      };
}

/** The calculator keys for a CalcAmount (placed by the sheet, under its hint line). */
export function CalcKeypad({
  value,
  onChange,
  tone,
}: {
  value: string;
  onChange: (value: string) => void;
  tone: "gave" | "got";
}) {
  const accent = accentFor(tone);
  function press(key: string) {
    try {
      navigator.vibrate?.(8);
    } catch {
      // not supported
    }
    onChange(pressKey(value, key));
  }
  return (
    <div className="mt-1 grid grid-cols-4 gap-1.5" role="group" aria-label="Calculator">
      {KEYS.flat().map((key) => {
        const operator = isOp(key) || key === "%";
        const label = key === "-" ? "−" : key;
        return (
          <motion.button
            key={key}
            type="button"
            whileTap={{ scale: 0.9 }}
            transition={{ type: "spring", stiffness: 600, damping: 24 }}
            onClick={() => press(key)}
            aria-label={
              key === "⌫" ? "Backspace" : key === "C" ? "Clear" : key === "=" ? "Equals" : label
            }
            className={clsx(
              "grid h-10 select-none place-items-center [@media(max-height:620px)]:h-[34px] rounded-xl text-[18px] font-bold tabular-nums transition-colors",
              key === "="
                ? accent.eq
                : operator
                  ? accent.op
                  : key === "C" || key === "⌫"
                    ? "bg-ink-900/[0.06] text-ink-600 dark:bg-white/[0.08] dark:text-ink-700"
                    : "bg-white text-ink-900 shadow-[0_1px_0_rgba(16,25,40,0.06)] ring-1 ring-ink-100 dark:bg-surface dark:ring-[rgb(var(--color-line))]",
            )}
          >
            {key === "⌫" ? <Delete className="h-5 w-5" strokeWidth={2.2} /> : label}
          </motion.button>
        );
      })}
    </div>
  );
}
