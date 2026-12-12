import { useState } from "react";
import { useLocation } from "wouter";
import { Btn, Card, Notice, Table, useLoad } from "@/components/erp";
import { axApi, Stat, fmtDateTime, ago } from "../shared";
import { Advanced } from "../mode";
import { KIND_WORD, limitText, type Hold } from "./api";
import { PlaceHoldDialog, ReleaseDialog } from "./HoldDialogs";
import { Trend } from "./Trend";

type Ov = { days: number; openHolds: number; oldestHoldHours: number; openNcrs: number; overdueActions: number; firstPassPct: number | null; madeM: number; rejectedM: number; rejectedKg: number; rejectsByCause: { reason: string; kg: number; n: number }[]; complaintsThisMonth: number; checksOutOfLimitWeek: number; checksThisWeek: number; series: { name: string; productCode: string; n: number; bad: number }[] };

export function OverviewTab({ go }: { go: (t: string) => void }) {
  const { data: o, err } = useLoad<Ov>(() => axApi("/quality/overview"), []);
  const [pick, setPick] = useState<{ name: string; product: string } | null>(null);
  if (err) return <Notice>{err}</Notice>;
  if (!o) return <p className="text-sm text-gray-500">Loading...</p>;
  const max = Math.max(1, ...o.rejectsByCause.map((r) => r.kg));
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-6">
        <button type="button" className="text-left" onClick={() => go("holds")}><Stat label="Open holds" value={o.openHolds} tone={o.openHolds ? "bad" : "good"} sub={o.openHolds ? "oldest " + o.oldestHoldHours + " h" : "none"} /></button>
        <button type="button" className="text-left" onClick={() => go("ncr")}><Stat label="Open non-conformances" value={o.openNcrs} tone={o.openNcrs ? "warn" : "good"} /></button>
        <button type="button" className="text-left" onClick={() => go("ncr")}><Stat label="Overdue actions" value={o.overdueActions} tone={o.overdueActions ? "bad" : "good"} /></button>
        <Stat label={"First-pass quality, " + o.days + " days"} value={o.firstPassPct === null ? "no output" : o.firstPassPct + "%"} tone={o.firstPassPct === null ? undefined : o.firstPassPct >= 99.5 ? "good" : o.firstPassPct >= 98 ? "warn" : "bad"} sub="metres not rejected" />
        <button type="button" className="text-left" onClick={() => go("complaints")}><Stat label="Complaints this month" value={o.complaintsThisMonth} tone={o.complaintsThisMonth ? "warn" : "good"} /></button>
        <button type="button" className="text-left" onClick={() => go("checks")}><Stat label="Checks out of limit, 7 days" value={o.checksOutOfLimitWeek} tone={o.checksOutOfLimitWeek ? "bad" : "good"} sub={"of " + o.checksThisWeek + " checks"} /></button>
      </div>
      <Card title={"Rejects by cause, last " + o.days + " days"}>
        {!o.rejectsByCause.length ? <p className="text-sm text-gray-500">No rejects recorded.</p> : <ul className="space-y-1.5">{o.rejectsByCause.map((r) => <li key={r.reason} className="flex items-center gap-2 text-sm"><span className="w-40 shrink-0 truncate">{r.reason}</span><span className="h-4 rounded bg-primary" style={{ width: Math.max(2, (r.kg / max) * 60) + "%" }} /><span className="tabular-nums">{r.kg} kg</span></li>)}</ul>}
        <p className="mt-2 text-xs text-gray-500">Total {o.rejectedKg} kg, about {o.rejectedM} m of {o.madeM} m made. First-pass counts a reject or rework as a miss; a reject without a weight per metre counts as zero metres.</p>
      </Card>
      <Advanced>
        <Card title="Checks by product (last 30 days): pick one for the trend">
          <Table head={["Check", "Product", "Readings", "Out of limit"]} empty="No readings yet.">{o.series.map((s, i) => <tr key={i} className="cursor-pointer border-t hover:bg-gray-50" onClick={() => setPick({ name: s.name, product: s.productCode })}><td className="px-3 py-1.5">{s.name}</td><td>{s.productCode || "department plan"}</td><td>{s.n}</td><td className={s.bad ? "font-semibold text-red-700" : ""}>{s.bad}</td></tr>)}</Table>
          {pick && <div className="mt-3"><div className="mb-1 text-sm font-medium">{pick.name} {pick.product && "for " + pick.product}</div><Trend name={pick.name} product={pick.product} /></div>}
        </Card>
      </Advanced>
    </div>
  );
}

export function HoldsTab() {
  const { data, err, reload } = useLoad<Hold[]>(() => axApi("/quality/holds?status=all"), []);
  const [open, setOpen] = useState(true), [place, setPlace] = useState(false), [rel, setRel] = useState<Hold | null>(null), [, go] = useLocation();
  const rows = (data || []).filter((h) => (open ? h.status === "held" : h.status !== "held"));
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2"><Btn kind="danger" onClick={() => setPlace(true)}>Place a hold</Btn>
        <div className="inline-flex rounded border border-gray-300" role="group" aria-label="Show"><button type="button" aria-pressed={open} className={"px-3 py-1.5 text-sm " + (open ? "bg-primary text-white" : "")} onClick={() => setOpen(true)}>Open</button><button type="button" aria-pressed={!open} className={"px-3 py-1.5 text-sm " + (!open ? "bg-primary text-white" : "")} onClick={() => setOpen(false)}>Released or scrapped</button></div></div>
      <Notice>{err}</Notice>
      <Table head={["What", "Kind", "Why", "Held by", "Age", open ? "" : "Outcome"]} empty={data ? (open ? "Nothing is on hold." : "No released holds yet.") : "Loading..."}>
        {rows.map((h) => <tr key={h.id} className="border-t"><td className="px-3 py-1.5"><button type="button" className="font-medium text-primary underline" onClick={() => go("/trace/" + encodeURIComponent(h.label || ""))}>{h.label || "#" + h.targetId}</button></td><td>{KIND_WORD[h.kind]}</td><td>{h.reason}</td><td>{h.heldBy}</td><td>{h.status === "held" ? ago(h.heldAt) : fmtDateTime(h.heldAt)}</td><td>{h.status === "held" ? <Btn kind="plain" onClick={() => setRel(h)}>Release or scrap</Btn> : (h.status === "scrapped" ? "Scrapped" : "Released") + ": " + h.releaseNote}</td></tr>)}
      </Table>
      {place && <PlaceHoldDialog onClose={() => setPlace(false)} onDone={reload} />}
      {rel && <ReleaseDialog id={rel.id} label={rel.label || "hold"} onClose={() => setRel(null)} onDone={reload} />}
    </div>
  );
}

type Reading = { id: number; at: string; name: string; unit: string; min: number | null; max: number | null; value: number; inLimit: boolean; operator: string; machine: string; jobNo: string };
export function ChecksTab() {
  const [bad, setBad] = useState(false);
  const { data, err } = useLoad<Reading[]>(() => axApi("/quality/readings" + (bad ? "?out=1" : "")), [bad]);
  return (
    <div>
      <label className="mb-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={bad} onChange={(e) => setBad(e.target.checked)} /> Only readings outside the limits</label>
      <Notice>{err}</Notice>
      <Table head={["When", "Check", "Reading", "Limits", "Result", "Job", "Machine", "Who"]} empty={data ? "No readings yet. Numeric checks appear on the tablet in Advanced mode." : "Loading..."}>
        {(data || []).map((r) => <tr key={r.id} className="border-t"><td className="px-3 py-1.5">{fmtDateTime(r.at)}</td><td>{r.name}</td><td className="tabular-nums">{r.value} {r.unit}</td><td>{limitText({ min: r.min, max: r.max, unit: r.unit })}</td><td className={r.inLimit ? "text-green-800" : "font-semibold text-red-700"}>{r.inLimit ? "✔ Pass" : "✕ Out of limits"}</td><td>{r.jobNo}</td><td>{r.machine}</td><td>{r.operator}</td></tr>)}
      </Table>
    </div>
  );
}
