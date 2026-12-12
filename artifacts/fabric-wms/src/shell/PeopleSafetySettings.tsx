import { useState } from "react";
import { Link } from "wouter";
import { Btn, Card, Notice, inputCls, useLoad } from "@/components/erp";
import { rootApi, send } from "@/lib/erpApi";

// Settings, Induction checklist: the steps every new starter goes through and the day each is due after the start date. The checklist itself (who has done what) is on People, Induction.
export function InductionTemplate() {
  const d = useLoad<any>(() => rootApi("/workforce/induction"), []);
  const [rows, setRows] = useState<{ id?: number; label: string; dayOffset: number }[] | null>(null); const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const list = rows || (d.data ? d.data.template.filter((t: any) => t.active).map((t: any) => ({ id: t.id, label: t.label, dayOffset: t.dayOffset })) : []);
  const save = async () => { setErr(""); setOk(""); try { await rootApi("/workforce/induction/template", send("PUT", { items: list })); setOk("Saved. New starters get this list; people already on a checklist keep theirs."); setRows(null); d.reload(); } catch (e: any) { setErr(e.message); } };
  return (
    <Card title="Induction and probation checklist">
      <p className="mb-2 text-xs text-gray-600">Each step has a day: the number of days after the start date by which it should be done. Probation reviews are steps like any other. The window of recent starters shown on People, Induction is set in Business rules, People.</p>
      <Notice>{err}</Notice>{ok && <Notice kind="ok">{ok}</Notice>}
      <div className="space-y-1">{list.map((r: any, i: number) => (
        <div key={r.id || "n" + i} className="flex items-center gap-2" data-testid="induction-template-row">
          <input className={inputCls} value={r.label} onChange={(e) => setRows(list.map((x: any, j: number) => (j === i ? { ...x, label: e.target.value } : x)))} aria-label={"Step " + (i + 1)} />
          <input className={inputCls + " !w-20"} type="number" min={0} max={365} value={r.dayOffset} onChange={(e) => setRows(list.map((x: any, j: number) => (j === i ? { ...x, dayOffset: Number(e.target.value) } : x)))} aria-label={"Day for step " + (i + 1)} />
          <button className="text-xs underline" onClick={() => setRows(list.filter((_: any, j: number) => j !== i))}>Remove</button>
        </div>))}</div>
      <div className="mt-2 flex gap-2"><Btn kind="plain" onClick={() => setRows([...list, { label: "", dayOffset: 0 }])}>Add a step</Btn><Btn onClick={save} data-testid="induction-template-save">Save</Btn></div>
    </Card>
  );
}

// Settings, Meters and carbon factors: where utilities are set up. The page that does the work is in Management so the person entering readings never needs Settings.
export function UtilitiesSetup() {
  return (
    <Card title="Meters, readings and carbon factors">
      <p className="mb-2 text-sm text-gray-700">Meters (electricity, water, gas, diesel, coal, steam), sub-meters by area, the monthly readings or bill usage, waste streams and the carbon factors are all on one page, so there is only one place to look.</p>
      <p className="text-sm"><Link href="~/mgmt/utilities/capture" className="text-primary underline" data-testid="utilities-setup-link">Open meters, readings and carbon factors</Link></p>
      <p className="mt-2 text-xs text-gray-600">Carbon factors start as placeholders and every carbon figure is flagged until each factor is marked checked with a source and a date. The team bonus, the customer portal and the training and induction windows are in Business rules.</p>
    </Card>
  );
}
