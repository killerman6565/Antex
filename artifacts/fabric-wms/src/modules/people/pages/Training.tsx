import { useState } from "react";
import { PageHead, Table, Notice, Card, Btn, inputCls, useLoad, fmtDate } from "@/components/erp";
import { rootApi, send } from "@/lib/erpApi";

type Cand = { id: string; name: string; current: number; why: string; onPlan: boolean };
type Sug = { operationId: string; name: string; machineType: string; capable: number; openJobs: number; openUnits: number; planned: boolean; candidates: Cand[] };
type Item = { id: number; operatorId: string; operator: string; operationId: string; operation: string; fromLevel: number; targetLevel: number; due: string; status: string; source: string; note: string; overdue: boolean; newLevel: number | null; doneAt: string | null };
// The skills the next four weeks of work need, against who has them. A suggestion becomes a plan item with one press; finishing an item raises the person's level on the skills matrix.
export default function Training() {
  const d = useLoad<{ horizonDays: number; suggestions: Sug[]; plan: Item[]; done: Item[] }>(() => rootApi("/workforce/training"), []);
  const [err, setErr] = useState(""); const [lv, setLv] = useState<Record<number, string>>({});
  const act = async (fn: () => Promise<unknown>) => { setErr(""); try { await fn(); d.reload(); } catch (e: any) { setErr(e.message); } };
  const x = d.data;
  return (
    <div className="p-4 md:p-6" data-testid="training-page">
      <PageHead title="Training plan" sub={"Built from the gaps: operations that the next " + (x ? x.horizonDays : 28) + " days of jobs need and fewer than two people can run. Finishing a plan item raises the level on the skills matrix."} />
      <Notice>{err || d.err}</Notice>
      <Card title="Suggested from the gaps" className="mb-4">
        <Table head={["Operation", "Capable now", "Open jobs", "Who could learn it", ""]} empty="No gaps for the next four weeks of work.">
          {(x ? x.suggestions : []).map((s) => (
            <tr key={s.operationId} className="border-t border-gray-100" data-testid="train-suggestion">
              <td className="p-2 font-medium">{s.name}<div className="text-xs font-normal text-gray-500">{s.machineType}</div></td><td className="p-2">{s.capable}</td><td className="p-2">{s.openJobs} ({s.openUnits.toLocaleString("en-ZA")} units)</td>
              <td className="p-2 text-xs">{s.candidates.length ? s.candidates.map((c) => <div key={c.id} className="mb-1 flex items-center gap-2"><span>{c.name}: {c.why}</span>{c.onPlan ? <span className="rounded bg-green-100 px-2 py-0.5 text-green-800">On the plan</span> : <Btn kind="plain" className="!px-2 !py-0.5 text-xs" onClick={() => act(() => rootApi("/workforce/training", send("POST", { operatorId: c.id, operationId: s.operationId, targetLevel: 3, source: "gap", note: "From the skill gap" })))} data-testid="train-add">Add to plan</Btn>}</div>) : <span className="text-gray-500">No obvious candidate: hire or choose someone by hand.</span>}</td>
              <td className="p-2 text-xs">{s.planned && <span className="rounded bg-green-100 px-2 py-0.5 text-green-800">On the plan</span>}</td>
            </tr>
          ))}
        </Table>
      </Card>
      <Card title="On the plan">
        <Table head={["Who", "Operation", "Level", "Due", "Note", ""]} empty="Nothing planned.">
          {(x ? x.plan : []).map((p) => (
            <tr key={p.id} className={"border-t border-gray-100 " + (p.overdue ? "bg-red-50" : "")} data-testid="train-item">
              <td className="p-2">{p.operator}</td><td className="p-2">{p.operation}</td><td className="p-2">{p.fromLevel} to {p.targetLevel}</td><td className={"p-2 text-xs " + (p.overdue ? "font-medium text-red-700" : "")}>{fmtDate(p.due)}{p.overdue ? " (late)" : ""}</td><td className="p-2 text-xs">{p.note}</td>
              <td className="p-2 text-xs"><span className="mr-1">Level reached</span><select className={inputCls + " !w-16 !inline-block"} value={lv[p.id] || String(p.targetLevel)} onChange={(e) => setLv({ ...lv, [p.id]: e.target.value })} aria-label="Level reached">{[1, 2, 3, 4].map((n) => <option key={n}>{n}</option>)}</select> <Btn className="!px-2 !py-0.5 text-xs" onClick={() => act(() => rootApi("/workforce/training/" + p.id + "/done", send("POST", { newLevel: Number(lv[p.id] || p.targetLevel) })))} data-testid="train-done">Done</Btn> <button className="ml-1 underline" onClick={() => act(() => rootApi("/workforce/training/" + p.id + "/cancel", send("POST", {})))}>Cancel</button></td>
            </tr>
          ))}
        </Table>
      </Card>
      {x && x.done.length > 0 && <Card title="Finished recently" className="mt-4"><Table head={["Who", "Operation", "Reached", "When"]}>{x.done.map((p) => <tr key={p.id} className="border-t border-gray-100"><td className="p-2">{p.operator}</td><td className="p-2">{p.operation}</td><td className="p-2">level {p.newLevel}</td><td className="p-2 text-xs">{p.doneAt ? fmtDate(p.doneAt) : ""}</td></tr>)}</Table></Card>}
    </div>
  );
}
