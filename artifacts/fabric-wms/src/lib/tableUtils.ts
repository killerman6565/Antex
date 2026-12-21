// Pure helpers for the shared Table in components/erp.tsx: which columns hold numbers (so they can be right-aligned, UI rule 18) and how rows are sorted (rule 20). Checked by tableUtils.check.ts.

// A number as the app prints it: "1 234,56", "1,234.56", "R 12 000", "-4", "12.5%", "3 days". Dates, times, phone numbers and codes with leading zeros do not match.
const NUM = /^[-+\u2212]?\s?(?:R|\$|\u20ac|\u00a3)?\s?[-+\u2212]?(?:\d{1,3}(?:[ ,\u00a0\u202f]\d{3})+|\d+)(?:[.,]\d+)?\s?(?:%|m|km|kg|g|min|h|hrs?|days?|d|pcs|units?)?$/i;
const BLANK = /^(?:[-\u2013\u2014]|n\/a)?$/i;
// A column called one of these holds identifiers that happen to be digits, so it stays on the left.
const IDENT = /(?:^#$|\b(?:no|nr|number|code|id|ref|reference|phone|tel|mobile|cell|po|sku|barcode|style|name|date|time)\b)/i;

export const isNumericText = (s: string) => { const t = s.trim(); return NUM.test(t) && !/^[-+\u2212]?\s?(?:R|\$|\u20ac|\u00a3)?\s?0\d/.test(t); };

export type CellFacts = { text: string; control: boolean; cls: string };
/** "both": right-align the heading and every cell. "head": the cells are already right-aligned by the page, so only the heading moves. null: leave the column alone. */
export function columnAlign(head: string, cells: CellFacts[]): "both" | "head" | null {
  const real = cells.filter((c) => !BLANK.test(c.text.trim()));
  if (real.length === 0) return null;
  const aligned = real.map((c) => /\btext-(right|left|center)\b/.exec(c.cls)?.[1] ?? "");
  if (aligned.every((a) => a === "right")) return "head";
  if (aligned.some((a) => a) || real.some((c) => c.control) || IDENT.test(head)) return null;
  return real.every((c) => isNumericText(c.text)) ? "both" : null;
}

export type SortDir = "asc" | "desc";
export type SortKey = string | number | null | undefined;
const blank = (v: SortKey) => v === null || v === undefined || v === "" || (typeof v === "number" && isNaN(v));
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** A copy of rows in order of get(row). Numbers sort as numbers, text with its digits read as numbers ("Job 9" before "Job 10"), blanks always last, ties keep their order. */
export function sortRows<T>(rows: T[], get: (r: T) => SortKey, dir: SortDir): T[] {
  const sign = dir === "asc" ? 1 : -1;
  return rows.map((r, i) => ({ r, i, k: get(r) })).sort((a, b) => {
    const x = blank(a.k), y = blank(b.k);
    if (x || y) return x && y ? a.i - b.i : x ? 1 : -1;
    const c = typeof a.k === "number" && typeof b.k === "number" ? a.k - b.k : collator.compare(String(a.k), String(b.k));
    return c ? c * sign : a.i - b.i;
  }).map((o) => o.r);
}

/** Click on a heading: not sorted, then low to high, then high to low, then not sorted again (three states, one arrow). */
export function nextSort(cur: { col: number; dir: SortDir } | null, col: number): { col: number; dir: SortDir } | null {
  if (!cur || cur.col !== col) return { col, dir: "asc" };
  return cur.dir === "asc" ? { col, dir: "desc" } : null;
}

/** The sort in words, shown under the table: "Sorted by Total, highest first". */
export function sortWords(head: string, kind: "num" | "text", dir: SortDir): string {
  return "Sorted by " + head + ", " + (kind === "num" ? (dir === "asc" ? "lowest first" : "highest first") : dir === "asc" ? "A to Z" : "Z to A");
}
