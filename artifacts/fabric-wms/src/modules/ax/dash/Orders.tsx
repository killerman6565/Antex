import { Link } from "wouter";
import { dueDay, fmtM, fmtNum, saDayOf, todaySA } from "../shared";
import { HBars } from "../reports/kit";
import { DashPage, Insights, Kpi, KpiGrid, Panel, get, pct, plural, type InsightItem } from "./kit";

// Orders view: what is open, what is late, what is due soon, and what is waiting to become an order.
// Open orders carry the risk and stage; created and shipped figures come from all orders and dispatch notes of the last 7 days.
async function load() {
  const [open, all, otif, dispatch, inbox] = await Promise.all([
    get<any[]>("/orders?status=open&limit=5000"), get<any[]>("/orders?limit=1000"), get<any>("/orders/otif"), get<any[]>("/dispatch"), get<any>("/inbox"),
  ]);
  if (!open) throw new Error("The open orders did not come back from the server.");
  return { open, all, otif, dispatch, inbox };
}

const STAGE: Record<string, string> = { waiting: "Waiting to be planned", planned: "Planned", running: "In production", packed: "Packed, awaiting dispatch", dispatched: "Dispatched" };
const addDays = (day: string, n: number) => { const d = new Date(day + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const STEP: Record<string, string> = { prep: "preparation", main: "production", finishing: "finishing", packing: "packing", dispatch: "dispatch" };

export default function Orders() {
  return (
    <DashPage title="Orders dashboard" sub="Open orders, what is late, and what is coming due." load={load}>
      {(d) => {
        const today = todaySA(); const dow = (new Date(today + "T00:00:00Z").getUTCDay() + 6) % 7; // Monday = 0
        const wk0 = addDays(today, -dow); const wk1 = addDays(wk0, 7); const wk2 = addDays(wk0, 14);
        const open = d.open; const late = open.filter((o) => o.risk === "late"); const atRisk = open.filter((o) => o.risk === "at_risk");
        const noDue = open.filter((o) => !o.due); const thisWeek = open.filter((o) => o.due && o.due >= today && o.due < wk1); const nextWeek = open.filter((o) => o.due && o.due >= wk1 && o.due < wk2);
        const since = addDays(today, -6);
        const created = d.all ? d.all.filter((o) => saDayOf(o.createdAt) >= since) : null;
        const createdM = created ? created.reduce((a, o) => a + (o.orderedM || 0), 0) : null;
        const shippedM = d.dispatch ? d.dispatch.filter((n) => saDayOf(n.createdAt) >= since).reduce((a, n) => a + (n.metres || 0), 0) : null;
        const waitingReq = d.inbox ? (d.inbox.rows || []).filter((r: any) => r.status === "new") : null;
        const otifPct = d.otif && d.otif.orders ? d.otif.totalPct : null;
        const lateSorted = [...late].sort((a, b) => String(a.due).localeCompare(String(b.due)));
        const stageCount = Object.keys(STAGE).filter((k) => k !== "dispatched").map((k) => { const m = open.filter((o) => o.stage === k); return { key: k, n: m.length, metres: m.reduce((a, o) => a + (o.orderedM || 0), 0) }; });
        const byCust: Record<string, number> = {};
        open.forEach((o) => { byCust[o.customer] = (byCust[o.customer] || 0) + Math.max(0, (o.orderedM || 0) - (o.packedM || 0)); });
        const top = Object.entries(byCust).sort((a, b) => b[1] - a[1]).slice(0, 6);
        const worstCust = d.otif ? [...(d.otif.rows || [])].filter((r: any) => r.orders >= 3 && r.otifPct !== null).sort((a: any, b: any) => a.otifPct - b.otifPct)[0] : null;
        const lateStep = (o: any) => (o.lateStep ? STEP[o.lateStep] || o.lateStep : "");

        const ins: InsightItem[] = [];
        if (late.length) ins.push({ tone: "bad", text: `${plural(late.length, "order")} late. ${lateSorted[0].no} for ${lateSorted[0].customer} was due ${dueDay(lateSorted[0].due)}` + (lateStep(lateSorted[0]) ? `, stuck at ${lateStep(lateSorted[0])}.` : "."), href: "/orders?late=1" });
        else ins.push({ tone: "good", text: "No open orders are late.", href: "/orders" });
        if (atRisk.length) ins.push({ tone: "warn", text: `${plural(atRisk.length, "order")} at risk of missing the due date, starting with ${atRisk[0].no} for ${atRisk[0].customer}.`, href: "/orders" });
        const dueSoonLate = thisWeek.filter((o) => o.risk !== "on_track");
        if (thisWeek.length) ins.push({ tone: dueSoonLate.length ? "warn" : "good", text: `${plural(thisWeek.length, "order")} due this week (${fmtM(thisWeek.reduce((a, o) => a + (o.orderedM || 0), 0))})` + (dueSoonLate.length ? `, ${dueSoonLate.length} not yet on track.` : ", all on track."), href: "/orders" });
        if (nextWeek.length) ins.push({ tone: "info", text: `${plural(nextWeek.length, "order")} due next week, ${fmtM(nextWeek.reduce((a, o) => a + (o.orderedM || 0), 0))} in total.`, href: "/orders" });
        if (noDue.length) ins.push({ tone: "warn", text: `${plural(noDue.length, "open order")} ha${noDue.length === 1 ? "s" : "ve"} no due date, starting with ${noDue[0].no}, so lateness cannot be tracked.`, href: "/orders" });
        if (waitingReq && waitingReq.length) ins.push({ tone: waitingReq.length >= 5 ? "bad" : "warn", text: `${plural(waitingReq.length, "order request")} waiting in the inbox to be checked and saved.`, href: "/inbox" });
        if (otifPct !== null) ins.push({ tone: otifPct >= 90 ? "good" : otifPct >= 75 ? "warn" : "bad", text: `On-time and in-full delivery is ${pct(otifPct)} over ${d.otif.days} days (${plural(d.otif.orders, "order")}).` + (worstCust ? ` ${worstCust.customer} is lowest at ${pct(worstCust.otifPct)}.` : ""), href: "/orders" });
        if (created && shippedM !== null) ins.push({ tone: createdM! > shippedM * 1.25 ? "warn" : "info", text: `${plural(created.length, "order")} created in the last 7 days (${fmtM(createdM)}) against ${fmtM(shippedM)} shipped.` + (createdM! > shippedM * 1.25 ? " New work is arriving faster than it leaves." : ""), href: "/dispatch" });

        return (
          <>
            <KpiGrid cols={6}>
              <Kpi label="Open orders" value={open.length} sub={fmtM(open.reduce((a, o) => a + (o.orderedM || 0), 0)) + " ordered"} href="/orders" />
              <Kpi label="Late" value={late.length} sub={atRisk.length + " more at risk"} tone={late.length ? "bad" : "good"} href="/orders?late=1" />
              <Kpi label="Due this week" value={thisWeek.length} sub={nextWeek.length + " next week"} tone={dueSoonLate.length ? "warn" : undefined} href="/orders" />
              <Kpi label={"On time in full, " + (d.otif?.days ?? 180) + " days"} value={otifPct === null ? "-" : pct(otifPct)} tone={otifPct === null ? undefined : otifPct >= 90 ? "good" : otifPct >= 75 ? "warn" : "bad"} href="/orders" />
              <Kpi label="Created, 7 days" value={created ? created.length : "-"} sub={shippedM === null ? undefined : fmtM(shippedM) + " shipped"} href="/orders" />
              <Kpi label="Inbox requests" value={waitingReq ? waitingReq.length : "-"} sub={noDue.length + " orders without a due date"} tone={waitingReq && waitingReq.length ? "warn" : "good"} href="/inbox" />
            </KpiGrid>

            <Insights items={ins} />

            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title="Open orders by stage" sub="Number of orders at each stage, with the metres ordered.">
                <HBars rows={stageCount.map((s) => ({ label: STAGE[s.key], value: s.n, text: s.n + " (" + fmtNum(s.metres) + " m)", colour: "#1b4b88" }))} labelW={170} />
              </Panel>
              <Panel title="Top customers by open metres" sub="Ordered metres not yet packed.">
                {top.length ? <HBars rows={top.map(([c, m]) => ({ label: c, value: m, text: fmtM(m), colour: "#006600" }))} labelW={150} /> : <p className="py-6 text-center text-sm text-gray-500">No open orders.</p>}
              </Panel>
            </div>

            <Panel className="mt-5" title="What is late" sub="Oldest due date first. The late step is where the order is stuck.">
              {lateSorted.length === 0 ? <p className="py-4 text-center text-sm text-gray-500">Nothing is late.</p> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr className="border-b text-left text-xs text-gray-500"><th className="py-1.5 pr-3 font-medium">Order</th><th className="px-2 font-medium">Customer</th><th className="px-2 font-medium">Due</th><th className="px-2 font-medium">Late step</th><th className="px-2 text-right font-medium">Progress</th></tr></thead>
                    <tbody>
                      {lateSorted.slice(0, 8).map((o) => (
                        <tr key={o.id} className="border-b border-gray-100 last:border-0">
                          <td className="py-2 pr-3"><Link href={"/orders/" + o.id} className="font-medium text-gray-900 hover:underline">{o.no}</Link></td>
                          <td className="px-2">{o.customer}</td>
                          <td className="px-2 tabular-nums text-red-700">{dueDay(o.due)}</td>
                          <td className="px-2">{lateStep(o) || "-"}</td>
                          <td className="px-2 text-right tabular-nums">{fmtNum(o.producedM)} of {fmtNum(o.orderedM)} m</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {lateSorted.length > 8 && <p className="mt-2 text-xs text-gray-500">{lateSorted.length - 8} more. <Link href="/orders?late=1" className="text-primary underline">See all late orders</Link></p>}
                </div>
              )}
            </Panel>
          </>
        );
      }}
    </DashPage>
  );
}
