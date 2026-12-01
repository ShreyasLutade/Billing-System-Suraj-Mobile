/**
 * Spaces never break a search: extra / leading / trailing spaces are dropped
 * and every word must match one of the fields (in any order).
 * e.g. "  raj   mobile " → name/shop contains "raj" AND contains "mobile".
 */
export function searchWords(q: string | undefined | null) {
  return (q || "").trim().split(/\s+/).filter(Boolean);
}

export function wordsWhere<T>(q: string | undefined | null, fields: (word: string) => T[]): { AND: Array<{ OR: T[] }> } | Record<string, never> {
  const words = searchWords(q);
  if (!words.length) return {};
  return { AND: words.map((w) => ({ OR: fields(w) })) };
}
