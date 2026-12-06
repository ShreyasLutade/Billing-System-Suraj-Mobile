/**
 * Elastic-style text match used by all search bars.
 * Ignores case, spaces, and most punctuation so "redmia13" matches "Redmi A13".
 */

/** Insert spaces between letter↔digit boundaries: "a13" → "a 13", "13a" → "13 a" */
function splitAlphaNum(value: string): string {
  return value
    .replace(/([a-z])(\d)/gi, "$1 $2")
    .replace(/(\d)([a-z])/gi, "$1 $2");
}

export function normalizeSearchText(value: string): string {
  return splitAlphaNum(value)
    .toLowerCase()
    .replace(/\+/g, " plus ")
    .replace(/[^a-z0-9.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Compact form: "iphone 15 pro" → "iphone15pro" */
export function compactSearchText(value: string): string {
  return normalizeSearchText(value).replace(/\s+/g, "");
}

function tokens(value: string): string[] {
  return normalizeSearchText(value).split(" ").filter(Boolean);
}

/**
 * Match a compact query against haystack tokens in order, allowing gaps.
 * "redmia13" matches tokens [redmi, a13] or [redmi, a, 13] or [redmi, note, 13].
 */
function compactTokenMatch(haystack: string, queryCompact: string): boolean {
  if (!queryCompact) return true;
  const hTokens = tokens(haystack);
  if (!hTokens.length) return false;

  let i = 0;
  for (const token of hTokens) {
    if (i >= queryCompact.length) return true;
    const rest = queryCompact.slice(i);

    if (rest.startsWith(token)) {
      i += token.length;
      continue;
    }
    // Query ends inside this token ("red" vs "redmi")
    if (token.startsWith(rest)) return true;

    // Partial overlap at the start of remaining query — only consume
    // when the shared prefix exhausts the query (mid-token end).
    let k = 0;
    while (
      k < token.length &&
      i + k < queryCompact.length &&
      token[k] === queryCompact[i + k]
    ) {
      k += 1;
    }
    if (k > 0 && i + k === queryCompact.length) return true;
    // Otherwise skip this token (gap) and keep trying.
  }
  return i >= queryCompact.length;
}

/**
 * One typed word against the haystack. The word must start where a word in
 * the haystack starts (spaces ignored), so "s24" finds "Galaxy S24" / "S 24"
 * but never "oneplus 2" (the "s" of "plus" is mid-word, "2" is not "24").
 * Longer words (4+ chars, starting with a letter) may also sit mid-word, so
 * "note" still finds "redminote 13".
 */
function wordMatch(haystack: string, word: string): boolean {
  const qCompact = compactSearchText(word);
  if (!qCompact) return true;
  const hTokens = tokens(haystack);
  if (!hTokens.length) return false;

  // Joined suffixes from each word start: [a, 2, plus] → "a2plus", "2plus", "plus"
  let suffix = "";
  for (let j = hTokens.length - 1; j >= 0; j -= 1) {
    suffix = hTokens[j] + suffix;
    if (suffix.startsWith(qCompact)) return true;
  }
  if (compactTokenMatch(haystack, qCompact)) return true;
  return qCompact.length >= 4 && /^[a-z]/.test(qCompact) && hTokens.join("").includes(qCompact);
}

/** True if query matches haystack (spaces optional). Empty query matches everything. */
export function matchesElasticSearch(
  haystack: string | null | undefined,
  query: string,
): boolean {
  if (!normalizeSearchText(query)) return true;
  const hay = haystack || "";
  if (!normalizeSearchText(hay)) return false;

  // Whole query with spaces ignored: "iphone 15" / "iphone15" → "iPhone 15"
  if (wordMatch(hay, query)) return true;

  // Several typed words: each must match on its own ("redmi 128")
  const words = query.trim().split(/\s+/).filter((w) => normalizeSearchText(w));
  return words.length > 1 && words.every((w) => wordMatch(hay, w));
}

/** Match query against any of several fields joined as one haystack. */
export function matchesElasticFields(
  fields: Array<string | null | undefined>,
  query: string,
): boolean {
  if (!normalizeSearchText(query)) return true;
  // Prefer per-field match so a long joined string can't hide token gaps oddly,
  // then fall back to joined haystack for cross-field queries ("redmi 128").
  if (fields.some((field) => matchesElasticSearch(field, query))) return true;
  return matchesElasticSearch(fields.filter(Boolean).join(" "), query);
}
