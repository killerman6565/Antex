// The orders API returns a due date as text like "Mon Dec 21" (no year) while the server still does String(date).slice(0, 10). Turn that into 2026-12-21.
// shortcut: picks the year nearest to today, remove once the API returns YYYY-MM-DD.
const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export function isoDue(s?: string | null): string | null {
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = /^(?:[A-Za-z]{3}\s+)?([A-Za-z]{3})\s+(\d{1,2})$/.exec(s.trim()); if (!m) return null;
  const mo = MON.indexOf(m[1].toLowerCase()); if (mo < 0) return null;
  const now = new Date(); let best = ""; let gap = Infinity;
  for (const y of [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1]) { const g = Math.abs(Date.UTC(y, mo, +m[2]) - now.getTime()); if (g < gap) { gap = g; best = y + "-" + String(mo + 1).padStart(2, "0") + "-" + m[2].padStart(2, "0"); } }
  return best;
}
export const daysFromToday = (iso: string | null) => (iso ? Math.round((Date.parse(iso + "T00:00:00Z") - Date.parse(new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" }) + "T00:00:00Z")) / 86400000) : null);
