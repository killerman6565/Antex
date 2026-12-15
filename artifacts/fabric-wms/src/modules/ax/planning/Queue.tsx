import { forwardRef, useState } from "react";
import { Btn, Notice, inputCls } from "@/components/erp";
import { axApi, send, fmtM, fmtDateTime, minutesText, dueDay } from "../shared";
import { freeFrom, type PJob } from "./axis";

type Cap = { code: string; name: string; heads: number; status: "ok" | "down"; minutes: number };

function Row({ j, all, now, canEdit, onDone, onOpen }: { j: PJob; all: PJob[]; now: string; canEdit: boolean; onDone: (m: string) => void; onOpen: (j: PJob) => void }) {
  const [caps, setCaps] = useState<Cap[] | null>(null), [pick, setPick] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  // Machines that can do the job, earliest free first; a machine marked down is left out.
  const load = async () => { const c = (await axApi<Cap[]>("/plan/jobs/" + j.id + "/machines")).filter((m) => m.status !== "down").map((m) => ({ ...m, free: freeFrom(m.code, all, now) })).sort((a, b) => Date.parse(a.free) - Date.parse(b.free)); setCaps(c); return c as (Cap & { free: string })[]; };
  const free = (c: Cap) => (c as Cap & { free: string }).free;
  const assign = async (code: string, heads: number) => {
    setBusy(true); setErr("");
    try { await axApi("/plan/jobs/" + j.id + "/assign", send("POST", { machine: code, heads: Math.min(j.heads, heads) })); onDone(j.no + " put on " + code + "."); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const quick = async () => { setBusy(true); setErr(""); try { const c = caps || await load(); if (!c.length) throw new Error("No machine can take this job right now."); await assign(c[0].code, c[0].heads); } catch (e: any) { setErr(e.message); setBusy(false); } };
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-gray-100 py-2 text-sm last:border-0" draggable={canEdit} onDragStart={(e) => { (window as any).__axDrag = j.id; e.dataTransfer.setData("text/plain", String(j.id)); }}>
      <button type="button" className="font-semibold text-primary underline-offset-2 hover:underline" onClick={() => onOpen(j)}>{j.no}</button>
      <span className="min-w-[8rem] flex-1">{j.customer}<span className="block text-xs text-gray-500">{j.productName}</span></span>
      <span className="text-xs">{fmtM(j.metres)}<span className="block text-gray-500">{j.dueIso ? "Due " + dueDay(j.dueIso) : "No due date"}</span></span>
      {canEdit && <span className="flex flex-wrap items-center gap-1.5">
        {caps ? <><select aria-label={"Machine for " + j.no} className={inputCls + " !w-auto"} value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Choose a machine</option>{caps.map((c, i) => <option key={c.code} value={c.code}>{c.code}{i === 0 ? " (suggested)" : ""} · free {fmtDateTime(free(c))} · {minutesText(c.minutes)}</option>)}</select>
          <Btn disabled={busy || !pick} onClick={() => assign(pick, caps.find((c) => c.code === pick)?.heads || 1)}>Add</Btn></>
          : <Btn kind="plain" disabled={busy} onClick={() => { setBusy(true); load().catch((e) => setErr(e.message)).finally(() => setBusy(false)); }}>Choose machine</Btn>}
        <Btn disabled={busy} onClick={quick} title="Puts it on the capable machine that is free soonest">Quick add to plan</Btn>
      </span>}
      {err && <span className="basis-full text-xs text-red-700">{err}</span>}
    </li>
  );
}

const Queue = forwardRef<HTMLElement, { queue: PJob[]; all: PJob[]; now: string; canEdit: boolean; onDone: (m: string) => void; onOpen: (j: PJob) => void }>(function Queue({ queue, all, now, canEdit, onDone, onOpen }, ref) {
  return (
    <section ref={ref} tabIndex={-1} aria-label="Unplanned jobs" className="rounded-xl border border-gray-200 bg-white shadow-sm p-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
      <h2 className="text-sm font-semibold">Unplanned jobs ({queue.length})</h2>
      <p className="mb-1 text-xs text-gray-500">Jobs with no machine yet. Add one to the plan here, drag it onto a machine row, or use Draft plan for the whole department.</p>
      {queue.length === 0 ? <p className="py-3 text-sm text-gray-600">Everything is on a machine. New orders appear here.</p> : <ul>{queue.map((j) => <Row key={j.id} j={j} all={all} now={now} canEdit={canEdit} onDone={onDone} onOpen={onOpen} />)}</ul>}
    </section>
  );
});
export default Queue;
