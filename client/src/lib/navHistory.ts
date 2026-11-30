/**
 * In-app page history, so "back" (back button, Esc, after saving) never
 * jumps into the other shop. Pages are grouped by shop: /acc…, /repair…,
 * everything else = mobile shop.
 */
const stack: string[] = [];

export function shopOf(path: string) {
  if (path === "/acc" || path.startsWith("/acc/")) return "acc";
  if (path === "/repair" || path.startsWith("/repair/")) return "repair";
  return "shop";
}

/** Called on every route change (AppShell). */
export function notePage(path: string, kind: "PUSH" | "REPLACE" | "POP") {
  if (stack[stack.length - 1] === path) return;
  if (kind === "POP" && stack[stack.length - 2] === path) {
    stack.pop(); // went back
    return;
  }
  if (kind !== "PUSH" && stack.length) stack[stack.length - 1] = path;
  else stack.push(path);
  if (stack.length > 100) stack.splice(0, stack.length - 100);
}

/** The page before this one, when it is in the same shop. */
export function previousInShop(current: string) {
  const prev = stack[stack.length - 2];
  return prev && shopOf(prev) === shopOf(current) ? prev : null;
}

const LAST_KEY = "babu_last_page";
const OPENED_KEY = "babu_opened";

/** Remember the page (path + query) so the app reopens there. */
export function rememberPage(path: string, search: string) {
  if (path.startsWith("/login")) return;
  try {
    localStorage.setItem(LAST_KEY, path + search);
  } catch {
    /* private mode */
  }
}

/**
 * The page to reopen: only on a fresh open of the app (not on every visit to
 * the home page), and only when it opened on the mobile shop's home "/".
 */
export function pageToRestore(path: string) {
  try {
    if (sessionStorage.getItem(OPENED_KEY)) return null;
    sessionStorage.setItem(OPENED_KEY, "1");
    // Just logged in: the "Which counter?" chooser decides instead.
    if (sessionStorage.getItem("babu.pickSection") === "1") return null;
    if (path !== "/") return null;
    const last = localStorage.getItem(LAST_KEY);
    return last && last !== "/" ? last : null;
  } catch {
    return null;
  }
}
