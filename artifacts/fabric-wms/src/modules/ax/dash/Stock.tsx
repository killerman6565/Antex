import { fmtM, fmtNum, fmtRand, saDayOf, todaySA } from "../shared";
import { HBars } from "../reports/kit";
import { DashPage, Insights, Kpi, KpiGrid, Panel, get, pct, plural, type InsightItem } from "./kit";

// Stock view: raw material cover and what to order, yarn waste, finished stock, packing and dispatch, purchase orders.
// Every source is read tolerantly: a missing one hides its tile and sentence instead of showing a made-up number.
async function load() {
  const [cover, fin, waste, home, disp, ready, pos, lk] = await Promise.all([
    get<any>("/materials/cover"), get<any>("/finished/summary"), get<any>("/materials/waste"), get<any>("/home"),
    get<any[]>("/dispatch"), get<any[]>("/dispatch/ready-orders"), get<any[]>("/purchasing/pos"), get<any>("/lookups"),
  ]);
  if (![cover, fin, waste, home, disp, ready, pos].some(Boolean)) throw new Error("No numbers came back from the server.");
  return { cover, fin, waste, home, disp, ready, pos, lk };
}

const dayText = (s?: string | null) => (s ? String(s).slice(0, 10) : "");

export default function Stock() {
  return (
    <DashPage title="Stock dashboard" sub="Raw material cover, finished stock, packing, dispatch and purchase orders." load={load}>
      {(d) => {
        const today = todaySA(); const weekAgo = new Date(Date.now() - 6 * 864e5).toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
        const rows: any[] = d.cover?.rows || [];
        const withCover = rows.filter((r) => r.coverDays !== null && r.coverDays !== undefined).sort((a, b) => a.coverDays - b.coverDays);
        const out = rows.filter((r) => r.state === "out"); const now = rows.filter((r) => r.state === "order_now"); const soon = rows.filter((r) => r.state === "soon");
        const onHandKg = rows.reduce((a, r) => a + (r.onHand || 0), 0); const noUse = rows.filter((r) => r.state === "no_use").length;
        const tot = d.fin?.totals; const prods: any[] = d.fin?.byProduct || []; const below = prods.filter((p) => p.state === "below" || (p.min !== null && p.min !== undefined && p.onHandM < p.min));
        const slow = prods.filter((p) => p.slow).sort((a, b) => b.ageDays - a.ageDays); const oldest = [...prods].sort((a, b) => (b.ageDays || 0) - (a.ageDays || 0))[0];
        const wTarget: number | null = d.lk?.targets?.[""]?.waste_pct?.value ?? null; const wasteKg = d.waste?.loggedKg; const issued = d.waste?.issuedKg;
        const wastePct = issued > 0 && wasteKg !== undefined ? (wasteKg / issued) * 100 : null;
        const sentThisWeek = (d.disp || []).filter((x: any) => saDayOf(x.createdAt) >= weekAgo);
        const toShip = (d.ready || []).filter((o: any) => o.readyM - o.dispatchedM > 0); const shipLate = toShip.filter((o: any) => o.due && dayText(o.due) < today);
        const open = (d.pos || []).filter((p: any) => ["draft", "sent", "part"].includes(p.status)); const overdue = open.filter((p: any) => p.status !== "draft" && p.expected && dayText(p.expected) < today);
        const packed = d.home?.packedToday; const needOrder = out.length + now.length;

        const insights: InsightItem[] = [];
        if (out.length) insights.push({ tone: "bad", text: `${plural(out.length, "material")} out of stock: ${out.slice(0, 3).map((r) => r.code).join(", ")}${out.length > 3 ? " and more" : ""}.`, href: "/materials" });
        for (const r of now.slice(0, 2)) insights.push({ tone: "bad", text: `${r.code} has ${fmtNum(r.coverDays, 1)} days of cover and needs ordering now` + (r.suggestKg ? `: suggest ${fmtNum(r.suggestKg, 0)} kg` : "") + (r.orderBy ? `, order by ${dayText(r.orderBy)}.` : "."), href: "/materials" });
        if (now.length > 2) insights.push({ tone: "bad", text: `${plural(now.length - 2, "more material")} need ordering now.`, href: "/materials" });
        if (soon.length) insights.push({ tone: "warn", text: `${plural(soon.length, "material")} will need ordering soon: ${soon.slice(0, 3).map((r) => r.code).join(", ")}.`, href: "/materials" });
        if (overdue.length) insights.push({ tone: "bad", text: `${plural(overdue.length, "purchase order")} overdue: ${overdue.slice(0, 3).map((p: any) => p.no + " (" + p.supplier + ", due " + dayText(p.expected) + ")").join(", ")}.`, href: "/purchasing" });
        if (shipLate.length) insights.push({ tone: "bad", text: `${plural(shipLate.length, "order")} ready to ship are already past their due date, the oldest is ${shipLate[0].no} for ${shipLate[0].customer}.`, href: "/dispatch" });
        else if (toShip.length) insights.push({ tone: "warn", text: `${plural(toShip.length, "order")} fully or partly packed and waiting to ship, ${fmtM(toShip.reduce((a: number, o: any) => a + o.readyM - o.dispatchedM, 0))} in all.`, href: "/dispatch" });
        if (below.length) insights.push({ tone: "warn", text: `${plural(below.length, "product")} below the minimum finished stock: ${below.slice(0, 3).map((p) => p.code).join(", ")}.`, href: "/stock" });
        if (slow.length) insights.push({ tone: "warn", text: `${plural(slow.length, "product")} on the shelf longer than ${d.fin.slowDays} days. ${slow[0].code} is oldest at ${slow[0].ageDays} days.`, href: "/stock" });
        else if (oldest?.ageDays) insights.push({ tone: "info", text: `Nothing is slow moving. The oldest finished stock is ${oldest.code} at ${oldest.ageDays} days.`, href: "/stock" });
        if (wastePct !== null && wTarget !== null) insights.push({ tone: wastePct > wTarget ? "bad" : "good", text: `Yarn waste is ${pct(wastePct, 1)} of yarn issued against a ${wTarget}% target.`, href: "/reports/waste" });
        else if (wasteKg) insights.push({ tone: "info", text: `${fmtNum(wasteKg, 0)} kg of yarn waste logged over 4 weeks. There is no yarn issued to measure it against yet.`, href: "/reports/waste" });
        if (!needOrder && !soon.length && rows.length) insights.push({ tone: "good", text: noUse === rows.length ? "No material has recent use, so there is no cover to worry about yet." : "No raw material is out or due for ordering.", href: "/materials" });

        const barRows = withCover.slice(0, 8).map((r) => ({ label: r.code, value: r.coverDays, text: fmtNum(r.coverDays, 1) + " days", colour: r.state === "ok" ? "#006600" : r.state === "soon" ? "#d97706" : "#CC0000" }));
        const custRows = (d.fin?.byCustomer || []).slice(0, 8).map((c: any) => ({ label: c.customer, value: c.metres, text: fmtM(c.metres) + (c.value ? ", " + fmtRand(c.value) : ""), colour: "#2563eb" }));

        return (
          <>
            <KpiGrid cols={6}>
              {d.cover && <Kpi label="Raw material on hand" value={fmtNum(onHandKg, 0) + " kg"} sub={plural(rows.length, "material") + (withCover.length ? ", lowest cover " + fmtNum(withCover[0].coverDays, 1) + " days" : "")} href="/materials" />}
              {d.cover && <Kpi label="Need ordering" value={needOrder} sub={out.length + " out, " + soon.length + " more soon"} tone={out.length ? "bad" : needOrder ? "warn" : "good"} href="/materials" />}
              {wastePct !== null ? <Kpi label="Yarn waste" value={pct(wastePct, 1)} target={wTarget !== null ? wTarget + "%" : undefined} tone={wTarget !== null ? (wastePct > wTarget ? "bad" : "good") : undefined} href="/reports/waste" /> : wasteKg !== undefined ? <Kpi label="Yarn waste, 4 weeks" value={fmtNum(wasteKg, 0) + " kg"} href="/reports/waste" /> : null}
              {tot && <Kpi label="Finished stock" value={fmtM(tot.metres)} sub={fmtRand(tot.value) + ", " + tot.belowMin + " below minimum, " + tot.slow + " slow"} tone={tot.belowMin ? "warn" : undefined} href="/stock" />}
              {(packed || d.ready) && <Kpi label="Packed today" value={packed ? fmtM(packed.metres) : "-"} sub={d.ready ? plural(toShip.length, "order") + " ready to ship, " + plural(sentThisWeek.length, "dispatch", "dispatches") + " this week" : undefined} href="/dispatch" />}
              {d.pos && <Kpi label="Open purchase orders" value={open.length} sub={overdue.length + " overdue"} tone={overdue.length ? "bad" : "good"} href="/purchasing" />}
            </KpiGrid>

            <Insights items={insights} />

            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title="Lowest days of cover" sub="Raw material by days left at the last 28 days of use.">
                {barRows.length ? <HBars rows={barRows} labelW={150} /> : <p className="py-6 text-center text-sm text-gray-500">{rows.length ? `Nothing has been issued lately, so ${plural(noUse, "material")} show no cover figure.` : "No raw materials recorded yet."}</p>}
              </Panel>
              <Panel title="Finished stock by customer" sub="Metres on the shelf, with value where a price is set.">
                {custRows.length ? <HBars rows={custRows} labelW={140} /> : <p className="py-6 text-center text-sm text-gray-500">No finished stock recorded yet.</p>}
              </Panel>
            </div>
          </>
        );
      }}
    </DashPage>
  );
}
