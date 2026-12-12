// Who has a birthday today and in the next seven days. Day and month only: the year is never stored.
// "Today" is the day in South Africa, so the callout changes at midnight there whatever the server's clock says.

export type BirthdayPerson = { name: string; month: number; day: number };
export type AnniversaryPerson = { name: string; month: number; day: number; year: number };
export type BirthdaySummary = {
  today: string[];
  upcoming: { name: string; month: number; day: number; inDays: number }[];
  // Work anniversaries from the operators' start dates: whole years only, so the day somebody has been here a year is the first.
  anniversaries: { today: { name: string; years: number }[]; upcoming: { name: string; years: number; month: number; day: number; inDays: number }[] };
};

const clean = (v: unknown) => String(v === undefined || v === null ? "" : v).trim();

export function saToday(now: Date = new Date()): { y: number; m: number; d: number } {
  const s = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const [y, m, d] = s.split("-").map((x) => parseInt(x, 10));
  return { y, m, d };
}

// The list from Settings plus the operators who have a birthday of their own (kept as "MM-DD").
export function peopleWithBirthdays(list: any[], operators: any[]): BirthdayPerson[] {
  const out: BirthdayPerson[] = [];
  const seen = new Set<string>();
  const add = (name: string, month: number, day: number) => {
    if (!name || !(month >= 1 && month <= 12) || !(day >= 1 && day <= 31)) return;
    const key = name.toLowerCase() + "|" + month + "|" + day;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ name, month, day });
  };
  for (const b of list || []) if (b) add(clean(b.name), Number(b.month), Number(b.day));
  for (const o of operators || []) {
    if (!o || o.active === false) continue;
    const m = /^(\d{1,2})-(\d{1,2})$/.exec(clean(o.birthday));
    if (m) add(clean(o.name), parseInt(m[1], 10), parseInt(m[2], 10));
  }
  return out;
}

// Active operators with a start date (kept as year-month-day), for the work anniversary on the same callout.
export function anniversaryPeople(operators: any[]): AnniversaryPerson[] {
  const out: AnniversaryPerson[] = [];
  for (const o of operators || []) {
    if (!o || o.active === false) continue;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(clean(o.startDate));
    const name = clean(o.name);
    if (!m || !name) continue;
    const year = parseInt(m[1], 10), month = parseInt(m[2], 10), day = parseInt(m[3], 10);
    if (year > 1950 && month >= 1 && month <= 12 && day >= 1 && day <= 31) out.push({ name, month, day, year });
  }
  return out;
}

const isLeapYear = (y: number) => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);

export function birthdaySummary(people: BirthdayPerson[], now: Date = new Date(), ahead = 7, anniversaryList: AnniversaryPerson[] = []): BirthdaySummary {
  const t = saToday(now);
  const base = Date.UTC(t.y, t.m - 1, t.d);
  const today: string[] = [];
  const upcoming: BirthdaySummary["upcoming"] = [];
  const anniversaries: BirthdaySummary["anniversaries"] = { today: [], upcoming: [] };
  for (let k = 0; k <= ahead; k++) {
    const dt = new Date(base + k * 86400000);
    const month = dt.getUTCMonth() + 1;
    const day = dt.getUTCDate();
    for (const p of people) {
      // 29 February is kept on 28 February in a year that has no 29th.
      const leapDay = p.month === 2 && p.day === 29 && !(dt.getUTCFullYear() % 4 === 0 && (dt.getUTCFullYear() % 100 !== 0 || dt.getUTCFullYear() % 400 === 0));
      const hit = (p.month === month && p.day === day) || (leapDay && month === 2 && day === 28);
      if (!hit) continue;
      if (k === 0) today.push(p.name);
      else upcoming.push({ name: p.name, month, day, inDays: k });
    }
    for (const a of anniversaryList) {
      const leapDay = a.month === 2 && a.day === 29 && !isLeapYear(dt.getUTCFullYear());
      const hit = (a.month === month && a.day === day) || (leapDay && month === 2 && day === 28);
      const years = dt.getUTCFullYear() - a.year;
      if (!hit || years < 1) continue;
      if (k === 0) anniversaries.today.push({ name: a.name, years });
      else anniversaries.upcoming.push({ name: a.name, years, month, day, inDays: k });
    }
  }
  today.sort((a, b) => a.localeCompare(b));
  anniversaries.today.sort((a, b) => b.years - a.years || a.name.localeCompare(b.name));
  return { today, upcoming, anniversaries };
}
