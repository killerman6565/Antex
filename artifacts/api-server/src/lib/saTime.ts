// South African time, in one place. History lines and documents carry their date as text in one fixed shape,
// "dd/mm/yyyy, HH:mm:ss", so every reader can understand it. The server clock runs on UTC (two hours behind South Africa),
// so the time is worked out for the Africa/Johannesburg zone and never from the server local clock.

const ZONE = "Africa/Johannesburg";
const FMT = new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });

function partsOf(d: Date): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of FMT.formatToParts(d)) out[p.type] = p.value;
  return out;
}

// "29/11/2026, 00:30:00" for the given moment.
export function formatSaDateTime(d: Date): string {
  const p = partsOf(d);
  return p.day + "/" + p.month + "/" + p.year + ", " + p.hour + ":" + p.minute + ":" + p.second;
}

// "29/11/2026" for the given moment.
export function formatSaDate(d: Date): string {
  const p = partsOf(d);
  return p.day + "/" + p.month + "/" + p.year;
}

export const saNow = (): string => formatSaDateTime(new Date());
export const saTodayDmy = (): string => formatSaDate(new Date());

// A date typed on a screen (yyyy-mm-dd) with the time of day taken now. Anything else gives the current date and time.
export function saNowOnDay(isoDate?: string, at: Date = new Date()): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || "").trim());
  if (!m) return formatSaDateTime(at);
  const full = formatSaDateTime(at);
  return m[3] + "/" + m[2] + "/" + m[1] + full.slice(full.indexOf(","));
}

// The month in a stored date text. Reads the day-first shape ("29/11/2026, 00:30:00") and the year-first shape older
// lines may carry ("2026/11/29, 00:30:00"). Gives null when the text is neither.
export function monthOfDateText(s: unknown): { year: number; month: number } | null {
  const str = String(s === undefined || s === null ? "" : s).trim();
  let m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(str);
  if (m) return { year: parseInt(m[3], 10), month: parseInt(m[2], 10) };
  m = /^(\d{4})[/-](\d{2})[/-](\d{2})/.exec(str);
  if (m) return { year: parseInt(m[1], 10), month: parseInt(m[2], 10) };
  return null;
}
