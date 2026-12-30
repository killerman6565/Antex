import { useState } from "react";
import { Btn, Card, Notice, Table, inputCls, useLoad } from "@/components/erp";
import { axApi, fmtDateTime, fmtNum, send } from "../shared";
import type { Lookups } from "../types";
import { Modal } from "../reports/kit";
import { Est, useSaver } from "./common";

// Settings with their units and a line of help, then the admin tab: sample data, data export and the backup note.
type Info = { label: string; unit?: string; help: string; kind?: "number" | "size" | "list" | "text" };
const INFO: Record<string, Info> = {
  yearlyRunningCost: { label: "Yearly running cost", unit: "rand, without yarn", help: "What it costs to run the machines for a year, leaving out materials. The minute rate is worked out from this: see Reports, value of efficiency." },
  rateEfficiencyPct: { label: "Efficiency in the minute rate", unit: "%", help: "The efficiency the yearly cost is spread over." },
  weeksPerYear: { label: "Weeks a year", unit: "weeks", help: "Working weeks in a year, used in the minute rate and in what an efficiency point is worth." },
  planEfficiencyPct: { label: "Plan efficiency", unit: "%", help: "How much of a machine's time the plan counts on, when it works out how long a job takes." },
  yarnAllowancePct: { label: "Yarn allowance", unit: "%", help: "Extra yarn added to what a job needs, for waste. Used for raw material allocation and shortages." },
  yarnWasteTargetPct: { label: "Yarn waste target", unit: "% of yarn issued", help: "The waste the factory aims to stay under. The yarn waste report marks departments above it." },
  coverWindowDays: { label: "Days of cover window", unit: "days", help: "How many days back the average yarn use is taken from, for days of cover and reorder suggestions." },
  closeShortPct: { label: "Close short tolerance", unit: "%", help: "How far short of the ordered metres a line may go out and still count as sent in full. An order that is finished this way leaves the open list." },
  weightTolerancePct: { label: "Weight tolerance", unit: "%", help: "How far a packed weight may be from the expected weight before packing warns the packer." },
  minRunsForMeasured: { label: "Runs before a measured speed is used", unit: "runs", help: "A product's measured speed replaces the listed speed once it has this many finished runs." },
  packLeadDays: { label: "Packing time", unit: "days", help: "Days kept between a job finishing and the order's due date, for packing and dispatch." },
  bufferDays: { label: "Safety buffer", unit: "days", help: "A job that finishes within this many days of the due date shows as at risk." },
  beamYieldM: { label: "Metres from one beam", unit: "metres", help: "How much one yarn beam makes. Decides how many beams a knitting job needs." },
  prepMinutes: { label: "Preparation time", unit: "minutes", help: "Time to prepare a job (warping, beams) before the machine starts." },
  rejectCapKgWeek: { label: "Weekly reject cap", unit: "kg a machine", help: "A machine with more rejects than this from Monday to Sunday turns red on the reject report." },
  knitRejectTargetPct: { label: "Knitting reject target", unit: "% of kg", help: "The reject rate knitting aims to stay under." },
  overrunWarnPct: { label: "Overproduction warning", unit: "%", help: "An order line made or packed this far over the ordered metres is flagged." },
  slowDays: { label: "Slow-moving after", unit: "days", help: "Finished stock that has not moved for this long is called slow moving." },
  labelSize: { label: "Label size", help: "The sticker size loaded in the label printer. Every label prints to this size.", kind: "size" },
  locations: { label: "Stock locations", help: "Where stock can be kept. One on each line. The first is the default for new raw material.", kind: "list" },
  stockOrderCustomer: { label: "Customer name for stock orders", help: "Orders made to fill the shelves, not for a customer, are filed under this name.", kind: "text" },
};
const ORDER = Object.keys(INFO);
const SIZES = [["100x50", "100 x 50 mm"], ["100x150", "100 x 150 mm"], ["50x25", "50 x 25 mm"]];

export function Settings({ lk, reloadLk }: { lk: Lookups; reloadLk: () => void }) {
  const st = lk.settings;
  return (
    <div>
      <p className="mb-3 text-sm text-gray-600">Numbers the system works with. Values marked est. are guesses until someone confirms them. Typing a different value and saving also confirms it.</p>
      <div className="space-y-3">{ORDER.filter((k) => k in st).map((k) => <SettingRow key={k + JSON.stringify(st[k])} k={k} v={st[k]} info={INFO[k]} onSaved={reloadLk} />)}</div>
      <h3 className="mb-1 mt-5 text-sm font-semibold">The minute rate by department</h3>
      <p className="mb-3 text-sm text-gray-600">Leave empty to share the factory's minute rate. With a figure here, the department's ticked machines get a rate of their own. A machine that is not ticked has no rate, so its lost time shows in minutes only.</p>
      <div className="space-y-2">{lk.departments.map((d) => { const ms = lk.machines.filter((m) => m.dept === d.key && m.kind === "production" && m.active); return <DeptCost key={d.key + String(d.yearlyCost)} dept={d} ticked={ms.filter((m) => m.inRate).length} machines={ms.length} onSaved={reloadLk} />; })}</div>
    </div>
  );
}
function DeptCost({ dept, ticked, machines, onSaved }: { dept: Lookups["departments"][number]; ticked: number; machines: number; onSaved: () => void }) {
  const [val, setVal] = useState(dept.yearlyCost ? String(dept.yearlyCost) : ""); const s = useSaver();
  const save = () => s.run(async () => { await axApi("/departments/" + dept.key, send("PUT", { yearlyCost: val.trim() === "" ? null : Number(val.replace(/[ ,]/g, "")) })); onSaved(); });
  const tick = (inRate: boolean) => s.run(async () => { await axApi("/departments/" + dept.key, send("PUT", { inRate })); onSaved(); });
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 bg-white shadow-sm p-3">
      <label htmlFor={"cost-" + dept.key} className="min-w-[10rem] flex-1 text-sm font-medium">{dept.name}</label>
      <input id={"cost-" + dept.key} className={inputCls + " !w-40"} inputMode="decimal" value={val} onChange={(e) => setVal(e.target.value)} placeholder="Shared" /><span className="text-xs text-gray-500">rand a year</span>
      <Btn type="button" kind="plain" disabled={s.busy || val === (dept.yearlyCost ? String(dept.yearlyCost) : "")} onClick={save}>{s.busy ? "Saving..." : "Save"}</Btn>
      <span className="text-xs text-gray-600">{ticked} of {machines} machines in the rate</span>
      {machines > 0 && <Btn type="button" kind="plain" disabled={s.busy} onClick={() => tick(ticked < machines)}>{ticked < machines ? "Tick all" : "Untick all"}</Btn>}
      {s.err && <p className="w-full text-xs text-red-700" role="alert">{s.err}</p>}
    </div>
  );
}
function SettingRow({ k, v, info, onSaved }: { k: string; v: any; info: Info; onSaved: () => void }) {
  const obj = v && typeof v === "object" && !Array.isArray(v); const est = obj && v.est === true;
  const cur = info.kind === "list" ? (v as string[]).join("\n") : obj ? v.value : v;
  const [val, setVal] = useState(String(cur ?? "")); const s = useSaver(); const [ok, setOk] = useState(false);
  const send1 = (value: unknown) => s.run(async () => { await axApi("/settings/" + k, send("PUT", { value })); setOk(true); onSaved(); });
  const save = () => {
    if (info.kind === "list") { const l = val.split("\n").map((x) => x.trim()).filter(Boolean); if (!l.length) return s.setErr("Keep at least one location."); return send1(l); }
    if (info.kind === "text" || info.kind === "size") { if (!val.trim()) return s.setErr("This cannot be empty."); return send1(val.trim()); }
    const n = Number(val.replace(",", ".")); if (!Number.isFinite(n) || n < 0 || (val.trim() === "")) return s.setErr("Enter a number.");
    return send1(obj ? { value: n, est: false } : n);
  };
  return (
    <div className="rounded-xl border border-gray-200 bg-white shadow-sm p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-[16rem] flex-1"><label htmlFor={"set-" + k} className="text-sm font-medium">{info.label}{est && <Est />}</label><p className="text-xs text-gray-500">{info.help}</p></div>
        <div className="flex items-center gap-2">
          {info.kind === "list" ? <textarea id={"set-" + k} className={inputCls + " !w-64"} rows={4} value={val} onChange={(e) => { setOk(false); setVal(e.target.value); }} />
            : info.kind === "size" ? <select id={"set-" + k} className={inputCls + " !w-40"} value={val} onChange={(e) => { setOk(false); setVal(e.target.value); }}>{SIZES.map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select>
            : <input id={"set-" + k} className={inputCls + " !w-36"} inputMode={info.kind === "text" ? "text" : "decimal"} value={val} onChange={(e) => { setOk(false); setVal(e.target.value); }} />}
          {info.unit && <span className="text-xs text-gray-500">{info.unit}</span>}
          <Btn type="button" kind="plain" disabled={s.busy || String(cur ?? "") === val} onClick={save}>{s.busy ? "Saving..." : "Save"}</Btn>
          {est && <Btn type="button" kind="plain" disabled={s.busy} onClick={() => send1({ value: v.value, est: false })}>Confirm {fmtNum(v.value)}</Btn>}
          {ok && !s.err && <span className="text-xs text-green-700" role="status">Saved</span>}
        </div>
      </div>
      {s.err && <p className="mt-1 text-xs text-red-700" role="alert">{s.err}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- admin: sample data, export, backup
export function Admin() {
  const status = useLoad<{ loaded: boolean; at: string | null; orders: number }>(() => axApi("/admin/sample/status"), []);
  const tables = useLoad<{ table: string; rows: number }[]>(() => axApi("/admin/export"), []);
  const [ask, setAsk] = useState<"load" | "clear" | null>(null);
  return (
    <div className="space-y-5">
      <Card title="Sample data">
        <Notice>{status.err}</Notice>
        <p className="text-sm">Sample data is <strong>demo data</strong>: made-up customers (Sample customer A to F), orders, runs, stops, rejects, packed stock, raw material and a delivery note. It is there so every screen has something to show. It is not real and must not be used for real figures.</p>
        <p className="mt-2 text-sm">{status.data ? (status.data.loaded ? "Sample data is loaded: " + status.data.orders + " sample orders, loaded " + fmtDateTime(status.data.at) + "." : "Sample data is not loaded.") : "Checking..."}</p>
        <div className="mt-3 flex flex-wrap gap-2"><Btn type="button" kind="plain" disabled={!status.data || status.data.loaded} onClick={() => setAsk("load")}>Load sample data</Btn><Btn type="button" kind="danger" disabled={!status.data || !status.data.loaded} onClick={() => setAsk("clear")}>Clear sample data</Btn></div>
        <p className="mt-2 text-xs text-gray-500">Clearing removes everything marked as sample and puts back any weights and speeds the sample filled in. Antex's own orders and masters are not touched.</p>
      </Card>
      <Card title="Data export">
        <p className="mb-3 text-sm text-gray-600">The data belongs to Antex. Every table can be downloaded as a CSV file that opens in Excel, at any time.</p>
        <Notice>{tables.err}</Notice>
        {!tables.data && !tables.err ? <p className="text-sm text-gray-500" role="status">Loading...</p> : (
          <Table head={["Table", "Rows", ""]}>{(tables.data || []).map((t) => <tr key={t.table} className="border-t border-gray-100"><td className="p-2">{t.table.replace(/_/g, " ")}</td><td className="p-2 text-right tabular-nums">{fmtNum(t.rows)}</td><td className="p-2 text-right"><a className="text-primary underline" href={"/api/ax/admin/export/" + t.table + ".csv"} download>Download CSV</a></td></tr>)}</Table>
        )}
        <p className="mt-3"><a className="inline-block rounded bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:opacity-90" href="/api/ax/admin/export-all.json" download>Download everything as one JSON file</a></p>
      </Card>
      <Card title="Backup">
        <p className="text-sm">Keep a copy of your own. Download the JSON file above once a week and store it on an Antex computer. It holds every table, so the data can be rebuilt from it. How the hosted database itself is backed up is a question for BMA, who built the system.</p>
      </Card>
      {ask && <SampleConfirm what={ask} onClose={() => setAsk(null)} onDone={() => { status.reload(); tables.reload(); }} />}
    </div>
  );
}
function SampleConfirm({ what, onClose, onDone }: { what: "load" | "clear"; onClose: () => void; onDone: () => void }) {
  const phrase = what === "clear" ? "CLEAR SAMPLE DATA" : "LOAD SAMPLE DATA"; const [t, setT] = useState(""); const s = useSaver(); const [ok, setOk] = useState(false);
  const go = () => s.run(async () => { await axApi("/admin/sample/" + what, send("POST")); setOk(true); onDone(); });
  if (ok) return <Modal title={what === "clear" ? "Sample data cleared" : "Sample data loaded"} onClose={onClose}><p className="text-sm">Done.</p><div className="mt-4 flex justify-end"><Btn type="button" kind="plain" onClick={onClose}>Close</Btn></div></Modal>;
  return (
    <Modal title={what === "clear" ? "Clear the sample data" : "Load the sample data"} onClose={onClose}>
      <Notice>{s.err}</Notice>
      <p className="text-sm">{what === "clear" ? "This deletes every sample customer, order, job, run, stop, reject, packed unit, raw material lot and delivery note. It cannot be undone." : "This adds made-up orders, runs, stops, rejects, stock and raw material. Do not load it on a system that is being used for real work."}</p>
      <label className="mt-3 block text-sm">Type <strong>{phrase}</strong> to go on<input className={inputCls + " mt-1"} value={t} onChange={(e) => setT(e.target.value)} autoComplete="off" /></label>
      <div className="mt-4 flex justify-end gap-2"><Btn type="button" kind="plain" onClick={onClose}>Cancel</Btn><Btn type="button" kind={what === "clear" ? "danger" : "primary"} disabled={s.busy || t.trim().toUpperCase() !== phrase} onClick={go}>{s.busy ? "Working..." : what === "clear" ? "Clear sample data" : "Load sample data"}</Btn></div>
    </Modal>
  );
}
