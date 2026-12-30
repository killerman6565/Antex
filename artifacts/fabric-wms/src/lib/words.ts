// The words Antex may want to call differently. Settings, Words keeps the changes; the shared screen parts (headings, buttons, table
// heads, menus), the tablet (English) and print headings pass their text through say(). Data typed by people is never touched.
export const WORDS: { key: string; forms: string[]; what: string }[] = [
  { key: "despatch", forms: ["Despatch", "Despatches", "Despatched"], what: "Sending goods out" },
  { key: "reject", forms: ["Reject", "Rejects", "Rejected"], what: "Product that is no good" },
  { key: "rework", forms: ["Rework", "Reworks", "Reworked"], what: "Product done again" },
  { key: "waste", forms: ["Waste"], what: "Yarn that did not become product" },
  { key: "setup", forms: ["Set-up", "Set-ups"], what: "What the setter does" },
  { key: "changeover", forms: ["Changeover", "Changeovers"], what: "The whole gap between two jobs" },
  { key: "head", forms: ["Head", "Heads"], what: "One tape position on a machine" },
  { key: "job", forms: ["Job", "Jobs"], what: "One run of one product" },
  { key: "uptime", forms: ["Uptime"], what: "Time a machine ran, of the time it should have" },
  { key: "offstandard", forms: ["Off standard"], what: "Stops left out of uptime" },
  { key: "prep", forms: ["Prep"], what: "Warping and winding before the main run" },
  { key: "unit", forms: ["Unit", "Units"], what: "A packed roll, spool or bag" },
];
export type Words = Record<string, string[]>;

let table = new Map<string, string>(); let find: RegExp | null = null;
export function setWords(w: Words | null | undefined) {
  table = new Map();
  for (const d of WORDS) d.forms.forEach((f, i) => { const to = (w?.[d.key]?.[i] || "").trim(); if (to && to !== f) table.set(f.toLowerCase(), to); });
  const froms = [...table.keys()].sort((a, b) => b.length - a.length).map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  find = froms.length ? new RegExp("(?<![\\w-])(" + froms.join("|") + ")(?![\\w-])", "gi") : null;
}
const likeCase = (from: string, to: string) => (from === from.toUpperCase() && from.length > 1 ? to.toUpperCase() : from[0] === from[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to[1] === to[1]?.toLowerCase() ? to[0].toLowerCase() + to.slice(1) : to);
/** The text with Antex's own words in it. Anything that is not text comes back as it is. */
export function say(s: string): string;
export function say<T>(s: T): T;
export function say<T>(s: T): T {
  if (!find || typeof s !== "string") return s;
  return s.replace(find, (m) => likeCase(m, table.get(m.toLowerCase())!)) as T;
}
/** For a printed page: only headings and column heads, so names and products typed by people stay as they are. */
export const sayHtml = (html: string): string => (find ? html.replace(/(<(h1|h2|h3|th)\b[^>]*>)([\s\S]*?)(<\/\2>)/gi, (_m, open, _t, inner, close) => open + inner.split(/(<[^>]*>)/).map((p: string) => (p.startsWith("<") ? p : say(p))).join("") + close) : html);
