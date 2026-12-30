import type { OrdersFigures } from "@workspace/production-calc/antex";
import { useMoney } from "../money";
import { usePerms } from "@/lib/permissions";
import type { ReactNode } from "react";
import { Link } from "wouter";
import { useState } from "react";
import { Card, Notice, PageHead, Table, useLoad } from "@/components/erp";
import { RISK_COLOUR, Stat, axApi, fmtHM, fmtKg, fmtM, fmtNum, fmtRand, minutesText, saDayOf, todaySA, usePoll, targetOf, toneFor, useLookups } from "../shared";
import { AsAtStamp, Columns } from "../reports/kit";
import { Advanced, useMode } from "../mode";

// Today: the numbers the MD and back office look at first, and a short list of what needs attention, each item linking to the page that fixes it.
const get = <T,>(path: string) => axApi<T>(path).then((v) => ({ v, e: "" })).catch((e: any) => ({ v: null as T | null, e: String(e.message || e) }));

async function load() {
  const t = todaySA(); const r = "from=" + t + "&to=" + t;
  const [home, up, lost, rej, out, shortages, disp, fin, orders] = await Promise.all([
    get<any>("/home"), get<any>("/reports/uptime?" + r), get<any>("/reports/lost-time?" + r), get<any>("/reports/rejects?" + r), get<any>("/reports/output?" + r),
    get<any>("/materials/shortages"), get<any[]>("/dispatch?limit=60"), get<any>("/finished/summary"), get<OrdersFigures>("/orders/summary"),
  ]);
  const errs = [home, up, lost, rej, out, shortages, disp, fin, orders].map((x) => x.e).filter(Boolean);
  return { home: home.v, up: up.v, lost: lost.v, rej: rej.v, out: out.v, shortages: shortages.v, disp: disp.v, fin: fin.v, orders: orders.v, err: errs.length === 9 ? errs[0] : errs.length ? "Part of this page could not be loaded: " + errs[0] : "", at: new Date().toISOString() };
}

function Tile({ href, label, value, sub, tone }: { href: string; label: string; value: ReactNode; sub?: ReactNode; tone?: "good" | "warn" | "bad" }) {
  return <Link href={href} className="block rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-primary [&>div]:h-full [&>div]:hover:border-gray-400"><Stat label={label} value={value} sub={sub} tone={tone} /></Link>;
}
const dash = "-";
type Item = { key: string; colour: string; word: string; text: string; href: string; fix: string };

// ---------------------------------------------------------------- advanced: trends and a view for each role
const ROLES = [["management", "Management"], ["planner", "Planner"], ["stores", "Stores"]] as const;
function Trends() {
  const t = todaySA(); const from = new Date(new Date(t + "T12:00:00Z").getTime() - 6 * 86400000).toISOString().slice(0, 10);
  const { data } = useLoad<any>(() => axApi("/reports/output?from=" + from + "&to=" + t), []);
  const days = new Map<string, number>(); (data?.depts || []).forEach((x: any) => days.set(x.day, (days.get(x.day) || 0) + x.metres));
  const rows = [...days.entries()].sort().map(([d, v]) => ({ label: d.slice(5), value: Math.round(v), text: fmtNum(v, 0) }));
  return <Card title="Output, last 7 days (metres)" className="mb-5">{rows.length ? <Columns rows={rows} /> : <p className="text-sm text-gray-500">{data ? "No output recorded in the last 7 days." : "Loading..."}</p>}</Card>;
}
function RoleView({ figures, home, shortages, lost, rej }: { figures: OrdersFigures | null; home: any; shortages: any; lost: any; rej: any }) {
  const late = figures?.lateList || [], lateN = figures?.late ?? 0;
  const { money } = useMoney();
  const [role, setRole] = useState<string>(() => localStorage.getItem("ax.homeRole") || "management"); const pick = (r: string) => { localStorage.setItem("ax.homeRole", r); setRole(r); };
  const t = todaySA(); const week = "from=" + new Date(new Date(t + "T12:00:00Z").getTime() - 6 * 86400000).toISOString().slice(0, 10) + "&to=" + t;
  const waste = useLoad<any>(() => (role === "management" ? axApi("/reports/waste?" + week) : Promise.resolve(null)), [role]);
  const over = useLoad<any>(() => (role === "management" ? axApi("/reports/overproduction?lines=0&from=" + t + "&to=" + t) : Promise.resolve(null)), [role]);
  const cover = useLoad<any>(() => (role === "stores" ? axApi("/materials/cover") : Promise.resolve(null)), [role]);
  const overMachines = rej ? rej.weekly.byMachine.filter((x: any) => x.over) : [];
  const lowCover = (cover.data?.rows || []).filter((r: any) => ["out", "order_now", "soon"].includes(r.state)).slice(0, 8);
  return (
    <section aria-label="View for a role" className="mb-5">
      <div className="mb-2 flex flex-wrap items-center gap-2"><h2 className="text-xs font-semibold text-muted-foreground">View for</h2>
        <div className="inline-flex gap-1" role="group" aria-label="Role">{ROLES.map(([k, l]) => <button key={k} type="button" aria-pressed={role === k} onClick={() => pick(k)} className={"rounded-md border px-3 py-1 text-sm font-medium " + (role === k ? "border-primary bg-primary text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50")}>{l}</button>)}</div></div>
      {role === "management" && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Tile href="/reports/lost-time" label="Lost time today" value={lost ? (money ? fmtRand(lost.totalCost) : minutesText(lost.totalMin)) : dash} sub={lost && money ? "On " + lost.counted : "Stops today"} tone={lost && lost.totalMin ? "warn" : undefined} />
          <Tile href="/reports/waste" label="Yarn waste, 7 days" value={waste.data ? (waste.data.pct === null ? dash : waste.data.pct + "%") : dash} sub={waste.data && waste.data.targetPct !== null ? "Target " + waste.data.targetPct + "% of yarn issued" : undefined} tone={waste.data && waste.data.pct !== null && waste.data.targetPct !== null && waste.data.pct > waste.data.targetPct ? "bad" : undefined} />
          {money && <Tile href="/reports/overproduction" label="Overproduction cost" value={over.data ? fmtRand(over.data.totalCost) : dash} sub="Metres over at selling price" tone={over.data && over.data.totalCost ? "warn" : undefined} />}
          <Tile href="/reports/rejects" label="Machines over reject target" value={overMachines.length} sub={overMachines.length ? overMachines.map((x: any) => x.machine).join(", ") : "This week"} tone={overMachines.length ? "bad" : "good"} />
          <Tile href="/orders?status=late" label="Late orders" value={lateN} sub="Risk to the customer" tone={lateN ? "bad" : "good"} />
          <Tile href="/materials?tab=shortages" label="Material shortages" value={shortages ? shortages.shortages.length : dash} sub="Jobs that could stop" tone={shortages && shortages.shortages.length ? "bad" : undefined} />
        </div>
      )}
      {role === "planner" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div><h3 className="mb-1 text-xs font-semibold uppercase text-gray-500">Late orders</h3><Table head={["Order", "Customer", "Due"]} empty="No late orders.">{late.slice(0, 10).map((o: any) => <tr key={o.id} className="border-t border-gray-100"><td className="p-2"><Link href={"/orders/" + o.id} className="text-primary underline">{o.no}</Link></td><td className="p-2">{o.customer}</td><td className="p-2">{o.due || ""}</td></tr>)}</Table></div>
          <div><h3 className="mb-1 text-xs font-semibold uppercase text-gray-500">Unplanned</h3><p className="rounded-xl border border-gray-200 bg-white shadow-sm p-3 text-sm">{home ? home.orders.unplanned : dash} job{home && home.orders.unplanned === 1 ? "" : "s"} not on a machine yet. <Link href="/planning" className="text-primary underline">Open the plan</Link>. {(home?.drafts || []).map((d: any) => <span key={d.dept} className="block">{d.n} draft in {d.dept} waiting to be approved.</span>)}</p></div>
        </div>
      )}
      {role === "stores" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div><h3 className="mb-1 text-xs font-semibold uppercase text-gray-500">Shortages for the plan</h3><Table head={["Material", "Missing"]} empty="Nothing is short.">{(shortages?.shortages || []).slice(0, 8).map((x: any) => <tr key={x.code} className="border-t border-gray-100"><td className="p-2">{x.name}</td><td className="p-2 text-right tabular-nums text-red-700">{fmtKg(x.short, 0)}</td></tr>)}</Table></div>
          <div><h3 className="mb-1 text-xs font-semibold uppercase text-gray-500">Lowest days of cover</h3><Table head={["Material", "Days", "Order"]} empty={cover.data ? "Nothing needs ordering." : "Loading..."}>{lowCover.map((r: any) => <tr key={r.code} className="border-t border-gray-100"><td className="p-2">{r.name}</td><td className="p-2 text-right tabular-nums">{r.coverDays === null ? "" : fmtNum(r.coverDays, 0)}</td><td className="p-2 text-right tabular-nums">{r.suggestKg ? fmtKg(r.suggestKg, 0) : ""}</td></tr>)}</Table><p className="mt-1 text-xs"><Link href="/materials?tab=cover" className="text-primary underline">Cover and reorder</Link></p></div>
        </div>
      )}
    </section>
  );
}

export default function Home() {
  const { lookups } = useLookups();
  const { money } = useMoney();
  const { mode } = useMode(); const { can } = usePerms();
  const { data, err, reload } = usePoll(load, 30000);
  if (!data) return <div><PageHead title="Overview" />{err ? <Notice>{err}</Notice> : <p className="text-sm text-gray-500" role="status">Loading...</p>}</div>;
  const { home, up, lost, rej, out, shortages, disp, fin, orders } = data; const t = todaySA();
  const late = orders?.lateList || [], risky = orders?.riskList || [], lateN = orders?.late ?? 0, riskN = orders?.atRisk ?? 0;
  const m = home?.machines; const outM = out ? out.depts.filter((x: any) => x.day === t).reduce((s: number, x: any) => s + x.metres, 0) : null;
  const sentToday = (disp || []).filter((d: any) => d.kind !== "transfer" && !d.cancelled && (d.day || saDayOf(d.createdAt)) === t);
  const noTime = up && up.total.plannedMin === 0; const upPct = up ? up.total.uptimePct : null;
  const upTarget = targetOf(lookups, "uptime_pct"), knitTarget = targetOf(lookups, "reject_pct", "knitting");

  const items: Item[] = [];
  late.slice(0, 8).forEach((o: any) => items.push({ key: "late" + o.id, colour: RISK_COLOUR.late, word: "Late", text: o.no + " for " + o.customer + (o.due ? ", due " + o.due : ""), href: "/orders/" + o.id, fix: "Open the order" }));
  (home?.attention.stops || []).forEach((s: any) => items.push({ key: "stop" + s.machine, colour: s.minutes >= 30 ? RISK_COLOUR.late : RISK_COLOUR.at_risk, word: s.minutes >= 30 ? "Stopped" : "Stop", text: s.machine + " has been stopped for " + minutesText(s.minutes) + ": " + s.reason, href: "/tv", fix: "Floor screen" }));
  if (m && m.down > 0) items.push({ key: "down", colour: RISK_COLOUR.late, word: "Down", text: m.down + " machine" + (m.down === 1 ? " is" : "s are") + " marked down", href: "/masters/machines", fix: "See machines" });
  (shortages?.shortages || []).slice(0, 6).forEach((s: any) => items.push({ key: "short" + s.code, colour: RISK_COLOUR.late, word: "Short", text: s.name + ": " + fmtKg(s.short, 0) + " short for planned jobs", href: "/materials?tab=shortages", fix: "See shortages" }));
  if (home?.health > 0) items.push({ key: "health", colour: RISK_COLOUR.late, word: "Check", text: home.health + (home.health === 1 ? " sum does" : " sums do") + " not add up", href: "/masters/health", fix: "See which" });
  if (home && home.orders.unplanned > 0) items.push({ key: "unplanned", colour: RISK_COLOUR.at_risk, word: "Unplanned", text: home.orders.unplanned + " job" + (home.orders.unplanned === 1 ? " is" : "s are") + " not on a machine yet", href: "/planning", fix: "Open the plan" });
  (home?.drafts || []).forEach((d: any) => items.push({ key: "draft" + d.dept, colour: RISK_COLOUR.at_risk, word: "Draft", text: d.n + " draft job" + (d.n === 1 ? "" : "s") + " in " + d.dept + " waiting to be approved", href: "/planning", fix: "Open the plan" }));
  risky.slice(0, 4).forEach((o: any) => items.push({ key: "risk" + o.id, colour: RISK_COLOUR.at_risk, word: "At risk", text: o.no + " for " + o.customer + " may finish late", href: "/orders/" + o.id, fix: "Open the order" }));

  return (
    <div>
      <PageHead title="Overview" sub={new Date().toLocaleDateString("en-ZA", { timeZone: "Africa/Johannesburg", weekday: "long", day: "numeric", month: "long" })}><AsAtStamp at={data.at} onRefresh={reload} /></PageHead>
      <Notice>{err || data.err}</Notice>
      <div className="mb-5 flex flex-wrap gap-2" aria-label="Quick links">
        {[["/orders/new", "New order"], ["/morning", "Morning check"], ["/planning", "Plan"], ["/packing", "Packing"], ["/tablet", "Tablet"], ["/tv", "Floor screen"]].map(([h, l], i) => <Link key={h} href={h} className={"inline-flex min-h-[44px] pointer-coarse:min-h-12 items-center rounded-md px-4 py-2 text-sm font-medium " + (i === 0 ? "bg-primary text-white hover:opacity-90" : "border border-gray-300 bg-white text-gray-800 hover:bg-gray-50")}>{l}</Link>)}
      </div>

      {home?.ready && home.ready.pct !== null && home.ready.pct < 90 && (
        <p className="mb-5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">The app knows {home.ready.pct}% of what it needs, for the {home.ready.products} product{home.ready.products === 1 ? "" : "s"} on order or made lately. {can("ax.admin") ? <Link href="/masters/ready" className="font-semibold underline">See what is missing</Link> : "An administrator can fill in the rest."}</p>
      )}

      <section aria-label="Needs attention" className="mb-5">
        <h2 className="mb-2 text-xs font-semibold text-muted-foreground">Needs attention</h2>
        {items.length === 0 ? <p className="rounded border border-green-300 bg-green-50 p-3 text-sm text-green-800">Nothing needs attention right now: no late orders, no long stops, no material shortages.</p> : (
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white shadow-sm">
            {items.map((i) => <li key={i.key} className="flex flex-wrap items-center gap-3 p-2.5 text-sm"><span className="inline-flex w-24 shrink-0 items-center gap-1.5 text-xs font-medium" style={{ color: i.colour }}><span className="inline-block h-2 w-2 rounded-full" style={{ background: i.colour }} />{i.word}</span><span className="min-w-0 flex-1">{i.text}</span><Link href={i.href} className="inline-flex min-h-[44px] pointer-coarse:min-h-12 shrink-0 items-center text-primary underline">{i.fix}</Link></li>)}
          </ul>
        )}
      </section>

      <Advanced><RoleView figures={orders} home={home} shortages={shortages} lost={lost} rej={rej} /><Trends /></Advanced>

      <h2 className="mb-2 text-xs font-semibold text-muted-foreground">Orders</h2>
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile href="/orders" label="Open orders" value={orders ? orders.open : dash} />
        <Tile href="/orders?status=late" label="Late" value={orders ? lateN : dash} sub="Will not make the due date" tone={lateN ? "bad" : orders ? "good" : undefined} />
        <Tile href="/orders" label="At risk" value={orders ? riskN : dash} sub="Close to the due date" tone={riskN ? "warn" : undefined} />
        <Tile href="/planning" label="Unplanned jobs" value={home ? home.orders.unplanned : dash} sub="Not on a machine yet" tone={home && home.orders.unplanned ? "warn" : undefined} />
      </div>

      <h2 className="mb-2 text-xs font-semibold text-muted-foreground">The floor today</h2>
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile href="/tv" label="Machines running" value={m ? m.running : dash} sub={m ? "of " + m.total + " machines" : undefined} />
        <Tile href="/tv" label="Stopped" value={m ? m.stopped : dash} sub={m && m.paused ? m.paused + " more paused" : "With a stop reason running"} tone={m && m.stopped ? "warn" : undefined} />
        <Tile href="/masters/machines" label="Down" value={m ? m.down : dash} sub="Marked as broken" tone={m && m.down ? "bad" : undefined} />
        <Tile href="/reports/uptime" label="Uptime today" value={upPct === null || noTime ? dash : upPct + "%"} sub={(noTime ? "No working time yet today. " : "") + (upTarget ? "Target " + upTarget.value + "%" : "No target set")} tone={noTime ? undefined : toneFor(upPct, upTarget)} />
        <Tile href="/reports/output" label="Output today" value={outM === null ? dash : fmtM(Math.round(outM))} sub="Metres recorded on the tablets" />
        <Tile href="/reports/lost-time" label="Lost time today" value={lost ? minutesText(lost.totalMin) : dash} sub={lost && money ? fmtRand(lost.totalCost) + " on " + lost.counted : undefined} tone={lost && lost.totalMin ? "warn" : undefined} />
        {home?.changeovers?.n ? <Tile href="/reports/changeovers" label="Changeover, this week" value={home.changeovers.avg + " min"} sub={"Average of " + home.changeovers.n + (home.changeovers.target ? ". Target " + home.changeovers.target + " min (est.)" : "")} tone={home.changeovers.target && home.changeovers.avg > home.changeovers.target * 1.5 ? "bad" : home.changeovers.target && home.changeovers.avg > home.changeovers.target ? "warn" : undefined} /> : null}
        <Tile href="/reports/rejects" label="Rejects today" value={rej ? fmtNum(rej.totalKg, 1) + " kg" : dash} sub={rej?.weekly.capKg ? "Weekly target " + rej.weekly.capKg + " kg a machine" : knitTarget ? "Knitting target " + knitTarget.value + "%" : undefined} />
        <Tile href="/packing" label="Packed today" value={home ? fmtM(Math.round(home.packedToday.metres)) : dash} sub={home ? home.packedToday.units + " units" : undefined} />
      </div>

      <h2 className="mb-2 text-xs font-semibold text-muted-foreground">Stock and despatch</h2>
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile href="/dispatch" label="Despatches today" value={disp ? sentToday.length : dash} sub={disp ? fmtM(Math.round(sentToday.reduce((s: number, d: any) => s + (d.metres || 0), 0))) : undefined} />
        <Tile href="/materials" label="Raw materials low" value={home ? home.rawBelowMin : dash} sub="Below the reorder level" tone={home && home.rawBelowMin ? "warn" : undefined} />
        <Tile href="/materials?tab=shortages" label="Short for planned jobs" value={shortages ? shortages.shortages.length : dash} sub="Materials" tone={shortages && shortages.shortages.length ? "bad" : undefined} />
        <Tile href="/stock" label="Slow-moving finished stock" value={fin ? fin.totals.slow : dash} sub={fin ? "Products not moved for " + fin.slowDays + " days" : undefined} tone={fin && fin.totals.slow ? "warn" : undefined} />
      </div>

      {mode === "advanced" && home && home.uptime.depts.length > 0 && (
        <Card title="This week by department"><p className="mb-2 text-xs text-gray-500">Uptime over the last 7 days{upTarget ? " against the " + upTarget.value + "% target" : ""}.</p>
          <ul className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">{home.uptime.depts.map((d: any) => <li key={d.dept} className="flex justify-between border-b border-gray-100 py-1"><span>{d.name}</span><span className="tabular-nums">{d.pct}%</span></li>)}</ul>
        </Card>
      )}
      <p className="mt-3 text-xs text-gray-500">This page refreshes every 30 seconds. Last refreshed at {fmtHM(data.at)}.</p>
    </div>
  );
}
