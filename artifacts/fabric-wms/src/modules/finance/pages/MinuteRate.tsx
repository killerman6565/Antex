import { useState } from "react";
import { Link } from "wouter";
import { rootApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Card, Btn, Field, inputCls, useLoad, fmtMoney } from "@/components/erp";
import { Lightbulb, TriangleAlert } from "lucide-react";

// The factory minute rate: what a minute of the factory's time costs, worked out once and used everywhere a minute is valued in rand. The cost categories are the same list the Bills in
// screen allocates to, so a bill moves the rate. Bills only ever recommend: a category follows the bills only when you tick it.
const rr = (v: number | null | undefined, dp = 3) => (v === null || v === undefined ? "not measured" : "R " + Number(v).toLocaleString("en-ZA", { minimumFractionDigits: dp, maximumFractionDigits: dp }));
const rm = (v: number | null | undefined) => (v === null || v === undefined ? "none" : "R " + Math.round(v).toLocaleString("en-ZA"));
const USED_IN: [string, string, string][] = [
  ["Costing calculator", "~/costing", "the CMT cost of every proposal is SMV x this rate"], ["After-costing", "/aftercost", "what a job really cost against what was quoted"],
  ["Loss tree", "~/robot/dashboard", "lost minutes valued in rand"], ["Downtime", "~/maintenance/downtime", "what breakdowns cost"], ["Waste in rand", "~/daily/waste", "lost minutes and rejects in rand"],
  ["Quality cost", "~/quality", "the extended cost of poor quality"], ["Job money card", "~/sales/orders", "revenue per minute against this rate on every sales order"],
];

export default function MinuteRate() {
  const d = useLoad<any>(() => rootApi("/costing/rate"), []);
  const [err, setErr] = useState(""); const [ok, setOk] = useState(""); const [nf, setNf] = useState({ name: "", group: "Overheads", source: "bills" });
  const run = async (fn: () => Promise<any>, msg: string) => { setErr(""); setOk(""); try { await fn(); d.reload(); setOk(msg); } catch (e: any) { setErr(e.message); } };
  const x = d.data; const lines: any[] = x ? x.lines : []; const groups = Array.from(new Set(lines.map((l) => l.group)));
  const put = (id: string, body: any) => run(() => rootApi("/costing/rate/lines/" + id, send("PUT", body)), "Saved.");
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Factory minute rate" sub="What a minute of the factory's time costs. One answer, used by costing, after-costing, the loss tree and every rand value in the app.">
        <Link href="~/settings#costing" className="text-sm text-primary underline">Costing settings (capacity)</Link></PageHead>
      <Notice>{err || d.err}</Notice><Notice kind="ok">{ok}</Notice>
      {x && <>
        <div className="mb-4 grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))" }} data-testid="rate-tiles">
          <div className="rounded border border-green-700/40 bg-green-50/40 p-3"><div className="text-[11px]  text-gray-500">Planned rate per minute</div><div className="text-3xl font-semibold tabular-nums" data-testid="rate-planned">{rr(x.rate)}</div><div className="text-xs text-gray-500">{rm(x.monthlyCost)} a month over {x.productiveMinutes.toLocaleString("en-ZA")} productive minutes</div></div>
          <div className="rounded border border-gray-200 bg-white p-3"><div className="text-[11px]  text-gray-500">Measured cost per earned minute</div><div className="text-3xl font-semibold tabular-nums" data-testid="rate-measured">{rr(x.measured.rate)}</div><div className="text-xs text-gray-500">{x.measured.efficiencyActualPct !== null ? "at the " + x.measured.efficiencyActualPct + "% efficiency really achieved (the rate assumes " + x.measured.efficiencyPlannedPct + "%), over the last " + x.measured.monthsOfData + " whole month" + (x.measured.monthsOfData === 1 ? "" : "s") : "no production data yet"}</div></div>
          <div className="rounded border border-gray-200 bg-white p-3"><div className="text-[11px]  text-gray-500">Not earned back</div><div className={"text-3xl font-semibold tabular-nums " + (x.measured.gapPct !== null && x.measured.gapPct > 10 ? "text-red-700" : "")}>{x.measured.gapPct === null ? "not measured" : (x.measured.gapPct > 0 ? "+" : "") + x.measured.gapPct + "%"}</div><div className="text-xs text-gray-500">{x.measured.unabsorbedPerMonth !== null && x.measured.unabsorbedPerMonth > 0 ? "about " + rm(x.measured.unabsorbedPerMonth) + " a month paid for and not earned" : "measured against planned"}</div></div>
          <div className="rounded border border-gray-200 bg-white p-3"><div className="text-[11px]  text-gray-500">Capacity behind it</div><div className="text-sm">{x.capacity.operators} operators, {x.capacity.daysPerMonth} days, {x.capacity.hoursPerDay} h, {x.capacity.efficiency}% planned efficiency</div><div className="text-xs text-gray-500">worked out from the shift timetable, the operators list and the lines</div></div>
        </div>

        {x.recommendations.length > 0 && <Card title="What the data suggests (nothing here is applied by itself)" className="mb-4"><ul className="space-y-1.5 text-sm" data-testid="rate-recommendations">{x.recommendations.map((r: any, i: number) => <li key={i} className="flex gap-2">{r.kind === "gap" || r.kind === "excluded_but_paid" ? <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden /> : <Lightbulb className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden />}<span>{r.text}</span></li>)}</ul></Card>}

        <Card title={"Cost categories (bills averaged over the last " + x.months + " whole months)"} className="mb-4">
          <div className="overflow-x-auto"><table className="w-full text-sm" data-testid="rate-lines"><thead><tr className="text-left text-xs  text-gray-500"><th className="p-2">Category</th><th className="p-2 text-right">Typed a month</th><th className="p-2 text-right">Bills say</th><th className="p-2">Follow the bills</th><th className="p-2">In the rate</th><th className="p-2 text-right">Used a month</th></tr></thead>
            <tbody>{groups.map((g) => [<tr key={"g" + g} className="bg-gray-50"><td colSpan={6} className="p-2 text-xs font-semibold  text-gray-600">{g}</td></tr>, ...lines.filter((l) => l.group === g).map((l) => (
              <tr key={l.id} className="border-t border-gray-100" data-testid="rate-line" data-line={l.id}>
                <td className="p-2">{l.name}{l.custom && <span className="ml-1 rounded bg-blue-100 px-1 text-[11px] text-blue-800">yours</span>}</td>
                <td className="p-2 text-right"><input aria-label={"Typed amount for " + l.name} type="number" className={inputCls + " !w-28 text-right"} defaultValue={l.amount} onBlur={(e) => { if (e.target.value !== String(l.amount)) put(l.id, { amount: e.target.value }); }} /></td>
                <td className="p-2 text-right tabular-nums">{l.billsMonthly === null ? <span className="text-gray-400">no bills</span> : <span title={l.billsMonths + " of " + x.months + " months have a bill"}>{rm(l.billsMonthly)}{l.differsPct !== null && Math.abs(l.differsPct) >= 10 && <span className={"ml-1 text-xs " + (l.differsPct > 0 ? "text-red-700" : "text-green-700")}>{l.differsPct > 0 ? "+" : ""}{l.differsPct}%</span>}<span className="ml-1 text-xs text-gray-400">({l.billsMonths}/{x.months})</span></span>}</td>
                <td className="p-2"><input type="checkbox" className="h-5 w-5" aria-label={"Follow the bills for " + l.name} checked={l.source === "bills"} onChange={(e) => put(l.id, { source: e.target.checked ? "bills" : "typed" })} /></td>
                <td className="p-2"><input type="checkbox" className="h-5 w-5" aria-label={"Include " + l.name + " in the rate"} checked={l.include !== false} onChange={(e) => put(l.id, { include: e.target.checked })} /></td>
                <td className="p-2 text-right font-medium tabular-nums">{rm(l.effectiveMonthly)}{l.usingBills && <span className="ml-1 text-xs text-green-700">bills</span>}</td>
              </tr>))])}
            </tbody></table></div>
          <div className="mt-3 flex flex-wrap items-end gap-3 border-t border-gray-100 pt-3">
            <Field label="Add a cost category" className="w-64"><input aria-label="New category name" className={inputCls} value={nf.name} onChange={(e) => setNf({ ...nf, name: e.target.value })} placeholder="For example Cleaning contract" /></Field>
            <Field label="Group" className="w-48"><select aria-label="New category group" className={inputCls} value={nf.group} onChange={(e) => setNf({ ...nf, group: e.target.value })}>{["Overheads", "Rental", "Utilities", "Salaries and wages"].map((g) => <option key={g}>{g}</option>)}</select></Field>
            <Field label="Amount comes from" className="w-44"><select aria-label="New category source" className={inputCls} value={nf.source} onChange={(e) => setNf({ ...nf, source: e.target.value })}><option value="bills">The bills</option><option value="typed">What I type</option></select></Field>
            <Btn onClick={() => run(async () => { await rootApi("/costing/rate/lines", send("POST", nf)); setNf({ ...nf, name: "" }); }, "Added. It is now in the Bills in allocation list and in the rate.")} disabled={!nf.name.trim()}>Add category</Btn>
            <Field label="Months of bills averaged" className="w-32"><select aria-label="Months of bills" className={inputCls} value={x.months} onChange={(e) => run(() => rootApi("/costing/rate/policy", send("PUT", { months: Number(e.target.value) })), "Saved.")}>{[1, 2, 3, 6, 12].map((m) => <option key={m}>{m}</option>)}</select></Field>
          </div>
        </Card>

        <Card title="Where this rate is used" className="mb-4"><ul className="grid gap-1 text-sm md:grid-cols-2">{USED_IN.map(([t, h, w]) => <li key={t}><Link href={h} className="font-medium text-primary underline">{t}</Link> <span className="text-gray-600">{w}</span></li>)}</ul></Card>
        <p className="text-xs text-gray-500">Wages are typed (or later read from payroll); every other category can follow the bills allocated to it on Invoicing, Bills in. Tick Follow the bills only where the bills cover a normal month: a yearly insurance bill averaged over three months understates the cost.</p>
      </>}
    </div>
  );
}

void fmtMoney;
