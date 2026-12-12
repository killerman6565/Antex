import { useEffect, useState } from "react";
import { Cake } from "lucide-react";

type Anniversaries = {
  today: { name: string; years: number }[];
  upcoming: { name: string; years: number; month: number; day: number; inDays: number }[];
};
type Summary = {
  today: string[];
  upcoming: { name: string; month: number; day: number; inDays: number }[];
  anniversaries?: Anniversaries;
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const yearsText = (n: number) => n + (n === 1 ? " year" : " years");

// Top right of the header, only on a day somebody has a birthday or a work anniversary. Click it to see the next seven days.
export function BirthdayCallout() {
  const [s, setS] = useState<Summary | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let gone = false;
    const load = () =>
      fetch("/api/ref/birthdays")
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => { if (!gone && j && Array.isArray(j.today)) setS(j); })
        .catch(() => undefined);
    load();
    const t = setInterval(load, 30 * 60 * 1000);
    return () => { gone = true; clearInterval(t); };
  }, []);

  const ann = (s && s.anniversaries) || { today: [], upcoming: [] };
  if (!s) return null;
  const hasToday = s.today.length > 0 || ann.today.length > 0;
  const parts = [...s.today, ...ann.today.map((a) => a.name + " (" + yearsText(a.years) + ")")];
  const names = parts.join(", ");
  // The next seven days: birthdays and anniversaries together, soonest first.
  const next = [
    ...s.upcoming.map((u) => ({ label: u.name, month: u.month, day: u.day, inDays: u.inDays })),
    ...ann.upcoming.map((u) => ({ label: u.name + " (" + yearsText(u.years) + " here)", month: u.month, day: u.day, inDays: u.inDays })),
  ].sort((a, b) => a.inDays - b.inDays || a.label.localeCompare(b.label));
  // Nobody today and nobody in the next seven days: nothing to show.
  if (!hasToday && next.length === 0) return null;
  // Nobody today but someone soon: a quieter pill with the next name, so the cake does not vanish between birthdays.
  const first = next[0];
  const pill = hasToday ? names : first.label + ", " + first.day + " " + MONTHS[first.month - 1] + (next.length > 1 ? " +" + (next.length - 1) : "");
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={"inline-flex max-w-[240px] items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-white transition-colors " + (hasToday ? "bg-white/15 hover:bg-white/25" : "bg-white/10 text-white/85 hover:bg-white/20")}
        title={hasToday ? "Today: " + names : "Coming up: " + next.map((n) => n.label + " " + n.day + " " + MONTHS[n.month - 1]).join(", ")}
        aria-expanded={open}
      >
        <Cake size={14} className="shrink-0" />
        <span className="hidden truncate sm:inline"><span className="hidden sm:inline">{hasToday ? "Today: " : "Next: "}</span>{pill}</span>
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 mt-1 w-72 rounded-md border bg-white p-3 text-sm text-gray-900 shadow-lg">
          {s.today.length > 0 && (
            <>
              <div className="mb-1 font-semibold">Happy birthday today</div>
              <div className="mb-2">{s.today.join(", ")}</div>
            </>
          )}
          {ann.today.length > 0 && (
            <>
              <div className="mb-1 font-semibold">Work anniversary today</div>
              <ul className="mb-2 space-y-0.5">
                {ann.today.map((a, i) => <li key={i}>{a.name}, <span className="font-medium">{yearsText(a.years)}</span></li>)}
              </ul>
            </>
          )}
          <div className="mb-1 text-xs font-semibold text-gray-500">Next seven days</div>
          {next.length === 0 ? (
            <div className="text-xs text-gray-500">None.</div>
          ) : (
            <ul className="space-y-0.5 text-xs">
              {next.map((u, i) => (
                <li key={i} className="flex justify-between gap-2">
                  <span>{u.label}</span>
                  <span className="shrink-0 text-gray-500">{u.day} {MONTHS[u.month - 1]}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
