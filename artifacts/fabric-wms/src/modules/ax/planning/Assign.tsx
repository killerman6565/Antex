import { useState } from "react";
import { Btn, Field, Notice, inputCls, useLoad } from "@/components/erp";
import { axApi, send, todaySA } from "../shared";
import type { BMachine } from "./axis";

// Who runs which machines on a shift. The tablet shows these as "My machines" when the operator signs in. One operator can have several machines; a machine has one operator.
type Person = { clock: string; name: string };
type Row = { machine: string; operator: string; name: string | null };
const addDay = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

export default function Assign({ machines, canEdit }: { machines: BMachine[]; canEdit: boolean }) {
  const [day, setDay] = useState(todaySA()); const [shift, setShift] = useState("day"); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  const people = useLoad<Person[]>(() => axApi("/floor/people"), []);
  const { data, err, reload } = useLoad<{ rows: Row[] }>(() => axApi("/care/assignments?day=" + day + "&shift=" + shift), [day, shift]);
  const rows = data?.rows || []; const by = new Map(rows.map((r) => [r.machine, r.operator]));
  const list = machines.filter((m) => m.kind !== "packing");
  const set = async (machine: string, operator: string) => { setBusy(true); setMsg(""); try { await axApi("/care/assignments", send("PUT", { day, shift, machine, operator })); reload(); } catch (e: any) { setMsg(e.message || "Could not save."); } finally { setBusy(false); } };
  const copy = async () => { setBusy(true); setMsg(""); try { const r = await axApi<{ copied: number }>("/care/assignments/copy", send("POST", { from: addDay(day, -1), to: day, shift })); setMsg(r.copied ? "Copied " + r.copied + " from the day before." : "Nothing to copy from the day before."); reload(); } catch (e: any) { setMsg(e.message || "Could not copy."); } finally { setBusy(false); } };
  const perOp = new Map<string, string[]>(); for (const r of rows) (perOp.get(r.operator) || perOp.set(r.operator, []).get(r.operator)!).push(r.machine);
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <Field label="Date"><input type="date" className={inputCls} value={day} onChange={(e) => setDay(e.target.value || todaySA())} /></Field>
        <Field label="Shift"><select className={inputCls} value={shift} onChange={(e) => setShift(e.target.value)}><option value="day">Day</option><option value="night">Night</option></select></Field>
        {canEdit && <Btn kind="plain" disabled={busy} onClick={() => void copy()}>Copy from the day before</Btn>}
      </div>
      <Notice>{err || msg}</Notice>
      {perOp.size > 0 && <div className="mb-3 text-sm text-gray-700">{[...perOp.entries()].map(([op, ms]) => { const n = rows.find((r) => r.operator === op)?.name; return <div key={op}><b>{n || op}</b> ({op}): {ms.join(", ")}</div>; })}</div>}
      <div className="grid max-h-80 gap-x-4 gap-y-1 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
        {list.map((m) => (
          <label key={m.code} className="flex items-center justify-between gap-2 text-sm"><span className="w-24 font-medium">{m.code}</span>
            <select className={inputCls} disabled={!canEdit || busy || !people.data} value={by.get(m.code) || ""} onChange={(e) => void set(m.code, e.target.value)} aria-label={"Operator for " + m.code}>
              <option value="">No one</option>{(people.data || []).map((p) => <option key={p.clock} value={p.clock}>{p.name} ({p.clock})</option>)}
            </select></label>
        ))}
      </div>
      {!list.length && <div className="text-sm text-gray-600">No machines to assign.</div>}
    </div>
  );
}
