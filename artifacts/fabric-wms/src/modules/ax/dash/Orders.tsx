import { Link } from "wouter";
import type { OrdersFigures } from "@workspace/production-calc/antex";
import { dueDay, fmtM, fmtNum, saDayOf, todaySA, toneFor } from "../shared";
import { HBars } from "../reports/kit";
import { DashPage, Insights, Kpi, KpiGrid, Panel, get, pct, plural, type InsightItem } from "./kit";

// Orders view: what is open, what is late, what is due soon, and what is waiting to become an order.
// The order figures are counted by the server (the same sums as the Orders tiles); shipped comes from the dispatch notes of the last 7 days.
async function load() {
  const [sum, otif, dispatch, inbox] = await Promise.all([get<OrdersFigures>("/orders/summary"), get<any>("/orders/otif"), get<any[]>("/dispatch?limit=60"), get<any>("/inbox?status=new")]);
  if (!sum) throw new Error("The open orders did not come back from the server.");
  return { sum, otif, dispatch, inbox };
}

const STAGE: Record<string, string> = { waiting: "Waiting to be planned", planned: "Planned", running: "In production", packed: "Packed, awaiting despatch", dispatched: "Despatched" };
const addDays = (day: string, n: number) => { const d = new Date(day + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const STEP: Record<string, string> = { cord: "cord", prep: "preparation", main: "the machines", finishing: "finishing", packing: "packing", dispatch: "despatch" };

export default function Orders() {
  return (
    <DashPage title="Orders dashboard" sub="Open orders, what is late, and what is coming due." load={load}>
      {(d) => {
        const today = todaySA(); const o = d.sum;
        const since = addDays(today, -6);
        const shippedM = d.dispatch ? d.dispatch.filter((n) => n.kind !== "transfer" && (n.day || saDayOf(n.createdAt)) >= since).reduce((a, n) => a + (n.metres || 0), 0) : null;
        const waitingReq = d.inbox ? (d.inbox.rows || []).filter((r: any) => r.status === "new") : null;
        const otifPct = d.otif && d.otif.orders ? d.otif.totalPct : null;
        const stageCount = Object.keys(STAGE).filter((k) => k !== "dispatched").map((k) => ({ key: k, n: o.stages[k]?.n ?? 0, metres: o.stages[k]?.m ?? 0 }));
        const worstCust = d.otif ? [...(d.otif.rows || [])].filter((r: any) => r.orders >= 3 && r.otifPct !== null).sort((a: any, b: any) => a.otifPct - b.otifPct)[0] : null;
        const lateStep = (x: { lateStep: string | null }) => (x.lateStep ? STEP[x.lateStep] || x.lateStep : "");

        const ins: InsightItem[] = [];
        if (o.late) ins.push({ tone: "bad", text: `${plural(o.late, "order")} late. ${o.lateList[0].no} for ${o.lateList[0].customer} was due ${dueDay(o.lateList[0].due)}` + (lateStep(o.lateList[0]) ? `, stuck at ${lateStep(o.lateList[0])}.` : "."), href: "/orders?status=late" });
        else ins.push({ tone: "good", text: "No open orders are late.", href: "/orders" });
        if (o.atRisk) ins.push({ tone: "warn", text: `${plural(o.atRisk, "order")} at risk of missing the due date, starting with ${o.riskList[0].no} for ${o.riskList[0].customer}.`, href: "/orders" });
        if (o.thisWeek.n) ins.push({ tone: o.thisWeek.notOnTrack ? "warn" : "good", text: `${plural(o.thisWeek.n, "order")} due this week (${fmtM(o.thisWeek.m)})` + (o.thisWeek.notOnTrack ? `, ${o.thisWeek.notOnTrack} not yet on track.` : ", all on track."), href: "/orders" });
        if (o.nextWeek.n) ins.push({ tone: "info", text: `${plural(o.nextWeek.n, "order")} due next week, ${fmtM(o.nextWeek.m)} in total.`, href: "/orders" });
        if (o.noDue.n) ins.push({ tone: "warn", text: `${plural(o.noDue.n, "open order")} ha${o.noDue.n === 1 ? "s" : "ve"} no due date, starting with ${o.noDue.first}, so lateness cannot be tracked.`, href: "/orders" });
        if (waitingReq && waitingReq.length) ins.push({ tone: waitingReq.length >= 5 ? "bad" : "warn", text: `${plural(waitingReq.length, "order request")} waiting in the inbox to be checked and saved.`, href: "/inbox" });
        if (otifPct !== null) ins.push({ tone: toneFor(otifPct, d.otif?.target) ?? "info", text: `On-time and in-full delivery is ${pct(otifPct)} over ${d.otif.days} days (${plural(d.otif.orders, "order")}).` + (worstCust ? ` ${worstCust.customer} is lowest at ${pct(worstCust.otifPct)}.` : ""), href: "/orders" });
        if (shippedM !== null) ins.push({ tone: o.created7.m > shippedM * 1.25 ? "warn" : "info", text: `${plural(o.created7.n, "order")} created in the last 7 days (${fmtM(o.created7.m)}) against ${fmtM(shippedM)} shipped.` + (o.created7.m > shippedM * 1.25 ? " New work is arriving faster than it leaves." : ""), href: "/dispatch" });

        return (
          <>
            <KpiGrid cols={6}>
              <Kpi label="Open orders" value={o.open} sub={fmtM(o.openM) + " ordered"} href="/orders" />
              <Kpi label="Late" value={o.late} sub={o.atRisk + " more at risk"} tone={o.late ? "bad" : "good"} href="/orders?status=late" />
              <Kpi label="Due this week" value={o.thisWeek.n} sub={o.nextWeek.n + " next week"} tone={o.thisWeek.notOnTrack ? "warn" : undefined} href="/orders" />
              <Kpi label={"On time in full, " + (d.otif?.days ?? 180) + " days"} value={otifPct === null ? "-" : pct(otifPct)} tone={toneFor(otifPct, d.otif?.target)} href="/orders" />
              <Kpi label="Created, 7 days" value={o.created7.n} sub={shippedM === null ? undefined : fmtM(shippedM) + " shipped"} href="/orders" />
              <Kpi label="Inbox requests" value={waitingReq ? waitingReq.length : "-"} sub={o.noDue.n + " orders without a due date"} tone={waitingReq && waitingReq.length ? "warn" : "good"} href="/inbox" />
            </KpiGrid>

            <Insights items={ins} />

            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title="Open orders by stage" sub="Number of orders at each stage, with the metres ordered.">
                <HBars rows={stageCount.map((s) => ({ label: STAGE[s.key], value: s.n, text: s.n + " (" + fmtNum(s.metres) + " m)", colour: "#1b4b88" }))} labelW={170} />
              </Panel>
              <Panel title="Top customers by open metres" sub="Ordered metres not yet packed.">
                {o.customers.length ? <HBars rows={o.customers.map((c) => ({ label: c.customer, value: c.m, text: fmtM(c.m), colour: "#006600" }))} labelW={150} /> : <p className="py-6 text-center text-sm text-gray-500">No open orders.</p>}
              </Panel>
            </div>

            <Panel className="mt-5" title="What is late" sub="Oldest due date first. The late step is where the order is stuck.">
              {o.late === 0 ? <p className="py-4 text-center text-sm text-gray-500">Nothing is late.</p> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr className="border-b text-left text-xs text-gray-500"><th className="py-1.5 pr-3 font-medium">Order</th><th className="px-2 font-medium">Customer</th><th className="px-2 font-medium">Due</th><th className="px-2 font-medium">Late step</th><th className="px-2 text-right font-medium">Progress</th></tr></thead>
                    <tbody>
                      {o.lateList.slice(0, 8).map((o) => (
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
                  {o.late > 8 && <p className="mt-2 text-xs text-gray-500">{o.late - 8} more. <Link href="/orders?status=late" className="text-primary underline">See all late orders</Link></p>}
                </div>
              )}
            </Panel>
          </>
        );
      }}
    </DashPage>
  );
}
