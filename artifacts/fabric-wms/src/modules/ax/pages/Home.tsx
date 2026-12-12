import type { ReactNode } from "react";
import { Link } from "wouter";
import { Card, Notice, PageHead } from "@/components/erp";
import { RISK_COLOUR, Stat, axApi, fmtHM, fmtKg, fmtM, fmtNum, fmtRand, minutesText, saDayOf, todaySA, usePoll } from "../shared";
import { AsAtStamp } from "../reports/kit";

// Today: the numbers the MD and back office look at first, and a short list of what needs attention, each item linking to the page that fixes it.
const get = <T,>(path: string) => axApi<T>(path).then((v) => ({ v, e: "" })).catch((e: any) => ({ v: null as T | null, e: String(e.message || e) }));

async function load() {
  const t = todaySA(); const r = "from=" + t + "&to=" + t;
  const [home, up, lost, rej, out, shortages, disp, fin, orders] = await Promise.all([
    get<any>("/home"), get<any>("/reports/uptime?" + r), get<any>("/reports/lost-time?" + r), get<any>("/reports/rejects?" + r), get<any>("/reports/output?" + r),
    get<any>("/materials/shortages"), get<any[]>("/dispatch?limit=60"), get<any>("/finished/summary"), get<any[]>("/orders?status=open&limit=400"),
  ]);
  const errs = [home, up, lost, rej, out, shortages, disp, fin, orders].map((x) => x.e).filter(Boolean);
  return { home: home.v, up: up.v, lost: lost.v, rej: rej.v, out: out.v, shortages: shortages.v, disp: disp.v, fin: fin.v, orders: orders.v, err: errs.length === 9 ? errs[0] : errs.length ? "Part of this page could not be loaded: " + errs[0] : "", at: new Date().toISOString() };
}

function Tile({ href, label, value, sub, tone }: { href: string; label: string; value: ReactNode; sub?: ReactNode; tone?: "good" | "warn" | "bad" }) {
  return <Link href={href} className="block rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-primary [&>div]:h-full [&>div]:hover:border-gray-400"><Stat label={label} value={value} sub={sub} tone={tone} /></Link>;
}
const dash = "-";
type Item = { key: string; colour: string; word: string; text: string; href: string; fix: string };

export default function Home() {
  const { data, err, reload } = usePoll(load, 30000);
  if (!data) return <div><PageHead title="Today" />{err ? <Notice>{err}</Notice> : <p className="text-sm text-gray-500" role="status">Loading...</p>}</div>;
  const { home, up, lost, rej, out, shortages, disp, fin, orders } = data; const t = todaySA();
  const late = (orders || []).filter((o: any) => o.risk === "late"), risky = (orders || []).filter((o: any) => o.risk === "at_risk");
  const m = home?.machines; const outM = out ? out.depts.filter((x: any) => x.day === t).reduce((s: number, x: any) => s + x.metres, 0) : null;
  const sentToday = (disp || []).filter((d: any) => saDayOf(d.createdAt) === t);
  const noTime = up && up.total.plannedMin === 0; const upPct = up ? up.total.uptimePct : null;

  const items: Item[] = [];
  late.slice(0, 8).forEach((o: any) => items.push({ key: "late" + o.id, colour: RISK_COLOUR.late, word: "Late", text: o.no + " for " + o.customer + (o.due ? ", due " + o.due : ""), href: "/orders/" + o.id, fix: "Open the order" }));
  (home?.attention.stops || []).forEach((s: any) => items.push({ key: "stop" + s.machine, colour: s.minutes >= 30 ? RISK_COLOUR.late : RISK_COLOUR.at_risk, word: s.minutes >= 30 ? "Stopped" : "Stop", text: s.machine + " has been stopped for " + minutesText(s.minutes) + ": " + s.reason, href: "/tv", fix: "Floor screen" }));
  if (m && m.down > 0) items.push({ key: "down", colour: RISK_COLOUR.late, word: "Down", text: m.down + " machine" + (m.down === 1 ? " is" : "s are") + " marked down", href: "/masters/machines", fix: "See machines" });
  (shortages?.shortages || []).slice(0, 6).forEach((s: any) => items.push({ key: "short" + s.code, colour: RISK_COLOUR.late, word: "Short", text: s.name + ": " + fmtKg(s.short, 0) + " short for planned jobs", href: "/materials?tab=shortages", fix: "See shortages" }));
  if (home && home.orders.unplanned > 0) items.push({ key: "unplanned", colour: RISK_COLOUR.at_risk, word: "Unplanned", text: home.orders.unplanned + " job" + (home.orders.unplanned === 1 ? " is" : "s are") + " not on a machine yet", href: "/planning", fix: "Open the plan" });
  (home?.drafts || []).forEach((d: any) => items.push({ key: "draft" + d.dept, colour: RISK_COLOUR.at_risk, word: "Draft", text: d.n + " draft job" + (d.n === 1 ? "" : "s") + " in " + d.dept + " waiting to be approved", href: "/planning", fix: "Open the plan" }));
  risky.slice(0, 4).forEach((o: any) => items.push({ key: "risk" + o.id, colour: RISK_COLOUR.at_risk, word: "At risk", text: o.no + " for " + o.customer + " may finish late", href: "/orders/" + o.id, fix: "Open the order" }));

  return (
    <div>
      <PageHead title="Today" sub={new Date().toLocaleDateString("en-ZA", { timeZone: "Africa/Johannesburg", weekday: "long", day: "numeric", month: "long" })}><AsAtStamp at={data.at} onRefresh={reload} /></PageHead>
      <Notice>{err || data.err}</Notice>
      <div className="mb-5 flex flex-wrap gap-2" aria-label="Quick links">
        {[["/orders/new", "New order"], ["/planning", "Plan"], ["/packing", "Packing"], ["/tablet", "Tablet"], ["/tv", "Floor screen"]].map(([h, l], i) => <Link key={h} href={h} className={"rounded-md px-4 py-2 text-sm font-medium " + (i === 0 ? "bg-primary text-white hover:opacity-90" : "border border-gray-300 bg-white text-gray-800 hover:bg-gray-50")}>{l}</Link>)}
      </div>

      <section aria-label="Needs attention" className="mb-5">
        <h2 className="mb-2 text-sm font-semibold text-gray-700">Needs attention</h2>
        {items.length === 0 ? <p className="rounded border border-green-300 bg-green-50 p-3 text-sm text-green-800">Nothing needs attention right now: no late orders, no long stops, no material shortages.</p> : (
          <ul className="divide-y divide-gray-100 rounded border border-gray-200 bg-white">
            {items.map((i) => <li key={i.key} className="flex flex-wrap items-center gap-3 p-2.5 text-sm"><span className="inline-flex w-24 shrink-0 items-center gap-1.5 text-xs font-medium" style={{ color: i.colour }}><span className="inline-block h-2 w-2 rounded-full" style={{ background: i.colour }} />{i.word}</span><span className="min-w-0 flex-1">{i.text}</span><Link href={i.href} className="shrink-0 text-primary underline">{i.fix}</Link></li>)}
          </ul>
        )}
      </section>

      <h2 className="mb-2 text-sm font-semibold text-gray-700">Orders</h2>
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile href="/orders" label="Open orders" value={orders ? orders.length : dash} />
        <Tile href="/orders?late=1" label="Late" value={orders ? late.length : dash} sub="Will not make the due date" tone={late.length ? "bad" : orders ? "good" : undefined} />
        <Tile href="/orders" label="At risk" value={orders ? risky.length : dash} sub="Close to the due date" tone={risky.length ? "warn" : undefined} />
        <Tile href="/planning" label="Unplanned jobs" value={home ? home.orders.unplanned : dash} sub="Not on a machine yet" tone={home && home.orders.unplanned ? "warn" : undefined} />
      </div>

      <h2 className="mb-2 text-sm font-semibold text-gray-700">The floor today</h2>
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile href="/tv" label="Machines running" value={m ? m.running : dash} sub={m ? "of " + m.total + " machines" : undefined} />
        <Tile href="/tv" label="Stopped" value={m ? m.stopped : dash} sub={m && m.paused ? m.paused + " more paused" : "With a stop reason running"} tone={m && m.stopped ? "warn" : undefined} />
        <Tile href="/masters/machines" label="Down" value={m ? m.down : dash} sub="Marked as broken" tone={m && m.down ? "bad" : undefined} />
        <Tile href="/reports/uptime" label="Uptime today" value={upPct === null || noTime ? dash : upPct + "%"} sub={noTime ? "No working time yet today. Target 85%" : "Target 85%"} tone={upPct === null || noTime ? undefined : upPct >= 85 ? "good" : upPct >= 75 ? "warn" : "bad"} />
        <Tile href="/reports/output" label="Output today" value={outM === null ? dash : fmtM(Math.round(outM))} sub="Metres recorded on the tablets" />
        <Tile href="/reports/lost-time" label="Lost time today" value={lost ? minutesText(lost.totalMin) : dash} sub={lost ? fmtRand(lost.totalCost) + " at R " + lost.minuteRate + " a minute" : undefined} tone={lost && lost.totalMin ? "warn" : undefined} />
        <Tile href="/reports/rejects" label="Rejects today" value={rej ? fmtNum(rej.totalKg, 1) + " kg" : dash} sub={"Weekly cap " + (rej ? rej.weekly.capKg : 10) + " kg a department"} />
        <Tile href="/packing" label="Packed today" value={home ? fmtM(Math.round(home.packedToday.metres)) : dash} sub={home ? home.packedToday.units + " units" : undefined} />
      </div>

      <h2 className="mb-2 text-sm font-semibold text-gray-700">Stock and dispatch</h2>
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile href="/dispatch" label="Dispatches today" value={disp ? sentToday.length : dash} sub={disp ? fmtM(Math.round(sentToday.reduce((s: number, d: any) => s + (d.metres || 0), 0))) : undefined} />
        <Tile href="/materials" label="Raw materials low" value={home ? home.rawBelowMin : dash} sub="Below the reorder level" tone={home && home.rawBelowMin ? "warn" : undefined} />
        <Tile href="/materials?tab=shortages" label="Short for planned jobs" value={shortages ? shortages.shortages.length : dash} sub="Materials" tone={shortages && shortages.shortages.length ? "bad" : undefined} />
        <Tile href="/stock" label="Slow-moving finished stock" value={fin ? fin.totals.slow : dash} sub={fin ? "Products not moved for " + fin.slowDays + " days" : undefined} tone={fin && fin.totals.slow ? "warn" : undefined} />
      </div>

      {home && home.uptime.depts.length > 0 && (
        <Card title="This week by department"><p className="mb-2 text-xs text-gray-500">Uptime over the last 7 days against the 85% target.</p>
          <ul className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">{home.uptime.depts.map((d: any) => <li key={d.dept} className="flex justify-between border-b border-gray-100 py-1"><span>{d.name}</span><span className="tabular-nums">{d.pct}%</span></li>)}</ul>
        </Card>
      )}
      <p className="mt-3 text-xs text-gray-500">This page refreshes every 30 seconds. Last refreshed at {fmtHM(data.at)}.</p>
    </div>
  );
}
