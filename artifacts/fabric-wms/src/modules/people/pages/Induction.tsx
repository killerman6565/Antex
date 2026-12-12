import { useState } from "react";
import { PageHead, Notice, Card, useLoad, fmtDate } from "@/components/erp";
import { rootApi, send } from "@/lib/erpApi";

type Person = { operatorId: string; name: string; startDate: string; day: number; probationEnds: string; total: number; done: number; overdue: number; nextDue: string; items: { templateId: number; label: string; due: string; done: boolean; doneBy: string; late: boolean }[] };
// A checklist for each new starter, with a review date at each stage up to the end of probation. The steps come from one template; tick each when it has been done.
export default function Induction() {
  const d = useLoad<{ people: Person[]; newStarters: number; overdueItems: number }>(() => rootApi("/workforce/induction"), []);
  const [open, setOpen] = useState(""); const [err, setErr] = useState("");
  const tick = async (op: string, tid: number, undo: boolean) => { setErr(""); try { await rootApi("/workforce/induction/" + op + "/" + tid + "/tick", send("POST", { undo })); d.reload(); } catch (e: any) { setErr(e.message); } };
  const x = d.data;
  return (
    <div className="p-4 md:p-6" data-testid="induction-page">
      <PageHead title="Induction and probation" sub="Every operator who started in the last 120 days, with the checklist for their first three months. Overdue steps come first." />
      <Notice>{err || d.err}</Notice>
      {x && <p className="mb-3 text-sm text-gray-700">{x.newStarters} new starters, {x.overdueItems} steps overdue.</p>}
      <div className="space-y-2">
        {(x ? x.people : []).map((p) => (
          <Card key={p.operatorId}>
            <button className="flex w-full flex-wrap items-center justify-between gap-2 text-left" onClick={() => setOpen(open === p.operatorId ? "" : p.operatorId)} aria-expanded={open === p.operatorId} data-testid="induction-person">
              <span><span className="font-medium">{p.name}</span> <span className="text-xs text-gray-500">started {fmtDate(p.startDate)}, day {p.day}, probation ends {fmtDate(p.probationEnds)}</span></span>
              <span className="flex items-center gap-2 text-xs"><span className="w-32 rounded bg-gray-200"><span className="block h-2 rounded bg-green-600" style={{ width: Math.round((p.done / Math.max(1, p.total)) * 100) + "%" }} /></span>{p.done} of {p.total}{p.overdue > 0 && <span className="rounded-full bg-red-600 px-2 py-0.5 text-white">{p.overdue} overdue</span>}</span>
            </button>
            {open === p.operatorId && <ul className="mt-2 divide-y divide-gray-100">{p.items.map((i) => <li key={i.templateId} className="flex min-h-[40px] items-center gap-3 py-1 text-sm"><input type="checkbox" className="h-5 w-5" checked={i.done} onChange={() => tick(p.operatorId, i.templateId, i.done)} aria-label={i.label} data-testid="induction-item" /><span className={i.done ? "text-gray-500 line-through" : ""}>{i.label}</span><span className={"ml-auto text-xs " + (i.late ? "font-medium text-red-700" : "text-gray-500")}>{i.done ? "done" + (i.doneBy ? " by " + i.doneBy : "") : "due " + fmtDate(i.due)}</span></li>)}</ul>}
          </Card>
        ))}
        {x && x.people.length === 0 && <p className="rounded bg-white p-4 text-sm text-gray-600">No one has started in the last 120 days.</p>}
      </div>
    </div>
  );
}
