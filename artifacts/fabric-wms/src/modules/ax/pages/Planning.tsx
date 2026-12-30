import { useMemo, useRef, useState } from "react";
import { PageHead, Btn, Notice } from "@/components/erp";
import { axApi, send, usePoll, useLookups, useQueryParam, DeptButtons, Stat, fmtHM, RISK_COLOUR, RISK_WORD } from "../shared";
import type { Job } from "../types";
import { normJob, loadPct, type Board, type PJob } from "../planning/axis";
import Gantt from "../planning/Gantt";
import JobPanel from "../planning/JobPanel";
import Swaps from "../planning/Swaps";
import Queue from "../planning/Queue";
import Draft, { type DraftResult } from "../planning/Draft";
import DraftPreview from "../planning/DraftPreview";
import ListView from "../planning/ListView";
import Stops from "../planning/Stops";
import Assign from "../planning/Assign";
import { Advanced } from "../mode";

const ago = (at: string, now: string) => { const m = Math.max(0, Math.round((Date.parse(now) - Date.parse(at)) / 60000)); return m < 1 ? "just now" : m < 90 ? m + " min ago" : Math.round(m / 60) + " hours ago"; };
const seg = "rounded-md border px-3 py-1.5 text-sm font-medium ";
const on = "border-primary bg-primary text-white", off = "border-gray-300 bg-white text-gray-700 hover:bg-gray-50";

function Legend() {
  const chip = (style: React.CSSProperties, label: string) => <span className="inline-flex items-center gap-1.5"><span className="inline-block h-4 w-7 rounded" style={style} aria-hidden="true" />{label}</span>;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-700" aria-label="Legend">
      {(["on_track", "at_risk", "late", "no_date"] as const).map((r) => <span key={r} className="inline-flex items-center gap-1.5"><span className="inline-block h-4 w-7 rounded border-2" style={{ borderColor: RISK_COLOUR[r], background: RISK_COLOUR[r] + "1f" }} aria-hidden="true" />{RISK_WORD[r]}</span>)}
      {chip({ border: "2px dotted #555", background: "repeating-linear-gradient(135deg,transparent 0 5px,#5553 5px 7px)" }, "Draft (dotted)")}
      {chip({ border: "1px solid #555", height: 10 }, "Prep job (warping, winding)")}
      {chip({ border: "2px solid #2f875c", background: "linear-gradient(90deg,#2f875c66 40%,#2f875c1f 40%)" }, "Running: filled to metres made")}
      <span className="inline-flex items-center gap-1.5"><span className="rounded bg-red-600 px-1 text-xs font-bold text-white">■ Stop</span>Stopped</span>
      {chip({ background: "repeating-linear-gradient(45deg,rgba(220,38,38,.25) 0 4px,rgba(220,38,38,.06) 4px 8px)" }, "Machine down")}
      {chip({ background: "repeating-linear-gradient(135deg,#cbd5e1 0 6px,#94a3b8 6px 12px)", border: "2px solid #334155" }, "Planned stop (service, shutdown)")}
      {chip({ background: "repeating-linear-gradient(135deg,#fcd34d 0 4px,#b45309 4px 8px)", border: "2px solid #92400e" }, "Changeover (strip under the job)")}
      {chip({ background: "rgba(15,23,42,.1)" }, "Not working time")}
    </div>
  );
}

export default function Planning() {
  const { lookups, deptName } = useLookups();
  const [dept, setDept] = useQueryParam("dept"), [view, setView] = useQueryParam("view", "gantt"), [zoom, setZoom] = useQueryParam("zoom", "day");
  const { data, err, reload } = usePoll<Board>(() => axApi("/plan/board" + (dept ? "?dept=" + encodeURIComponent(dept) : "")), 60000, [dept]);
  const [open, setOpen] = useState<number | null>(null), [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null), [showQueue, setShowQueue] = useState(false);
  const [hideOverride, setHideOverride] = useState<boolean | null>(null), [draftRes, setDraftRes] = useState<DraftResult | null>(null), [busy, setBusy] = useState(false), [previewing, setPreviewing] = useState(false);
  const queueRef = useRef<HTMLElement>(null);
  const board = data && data.dept === dept ? data : null;
  const pack = Number(lookups?.settings.packLeadDays ?? 1), buf = Number(lookups?.settings.bufferDays ?? 1);
  const today = board ? new Date(board.now).toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" }) : "";
  const jobs = useMemo(() => (board ? board.jobs.map((j: Job) => normJob(j, today, pack, buf)) : []), [board, today, pack, buf]);
  const queue = useMemo(() => (board ? board.queue.map((j: Job) => normJob(j, today, pack, buf)) : []), [board, today, pack, buf]);
  const hideIdle = hideOverride ?? dept === "";
  const scope = board?.scope || [], canIn = (d: string) => scope.length === 0 || scope.includes(d);
  const live = jobs.filter((j) => j.kind === "main" && !["done", "cancelled"].includes(j.status));
  const drafts = jobs.filter((j) => j.draft);
  const lateN = live.filter((j) => j.risk === "late").length, waiting = queue.filter((j) => j.kind === "main").length;
  const planAnswer = !board ? undefined : [lateN ? lateN + (lateN === 1 ? " job" : " jobs") + " will finish late." : "Nothing planned will finish late.", waiting ? waiting + (waiting === 1 ? " job is" : " jobs are") + " not on a machine yet." : "", drafts.length ? drafts.length + " drafted, waiting for approval." : ""].filter(Boolean).join(" ");
  const depts = lookups?.departments || [];

  const done = (text: string) => { setMsg({ kind: "ok", text }); reload(); };
  const fail = (e: any) => setMsg({ kind: "error", text: e.message || String(e) });
  const select = (j: PJob) => setOpen(j.id);
  const moveTo = async (id: number, machine: string, before: number | null) => { try { await axApi("/plan/jobs/" + id + "/assign", send("POST", { machine, ...(before ? { before } : {}) })); done("Job moved to " + machine + "."); } catch (e) { fail(e); } };
  const makeDraft = async () => { setBusy(true); setMsg(null); try { const r = await axApi<DraftResult>("/plan/draft", send("POST", { dept })); setDraftRes(r); done("Draft plan made: " + r.placed + " jobs placed. Check the dotted tiles, then approve."); } catch (e) { fail(e); } finally { setBusy(false); } };
  const addPlan = () => { setShowQueue(true); setTimeout(() => { queueRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); queueRef.current?.focus(); }, 50); };
  const setDeptKeep = (k: string) => { setDept(k); setOpen(null); setDraftRes(null); setHideOverride(null); };
  const openJob = jobs.find((j) => j.id === open) || queue.find((j) => j.id === open) || null;

  return (
    <div>
      <PageHead title="Planning" sub="Every machine against time. Hover a tile for the detail, click it to change it." answer={planAnswer} tone={lateN ? "bad" : queue.length || drafts.length ? "warn" : "good"}>
        {board && <span className="text-xs text-gray-500" aria-live="polite">As at {fmtHM(board.now)}{board.planAt ? ", plan worked out " + ago(board.planAt, board.now) : ""}</span>}
        <Btn kind="plain" onClick={reload}>Refresh</Btn>
      </PageHead>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <DeptButtons value={dept} onChange={setDeptKeep} departments={depts} />
        <Btn onClick={addPlan}>Add plan</Btn>
        <Btn kind="plain" disabled={!dept || busy || !board || !canIn(dept)} onClick={() => setPreviewing(true)} title={dept ? "Propose machines and times for every unplanned job in " + deptName(dept) : "Choose a department first"}>{busy ? "Drafting..." : "Draft plan" + (dept ? ": " + deptName(dept) : "")}</Btn>
        {!dept && <span className="text-xs text-gray-500">Choose a department to draft its plan.</span>}
      </div>
      {previewing && dept && <DraftPreview dept={dept} deptName={deptName(dept)} onClose={() => setPreviewing(false)} onMake={async () => { await makeDraft(); setPreviewing(false); }} />}
      <Notice>{err && !board ? err : ""}</Notice>
      {msg && <div role="status" className="relative"><Notice kind={msg.kind}>{msg.text}</Notice></div>}
      {!board ? (err ? null : <div className="rounded-xl border border-gray-200 bg-white shadow-sm p-8 text-center text-sm text-gray-500" role="status">Loading the board...</div>) : (<>
        {err && <Notice>{"The latest refresh failed (" + err + "). You are looking at the board as at " + fmtHM(board.now) + "."}</Notice>}
        <div className="mb-3 flex flex-col gap-2 xl:flex-row"><div className="grid flex-1 grid-cols-2 gap-2 md:grid-cols-5">
          <Stat label="Jobs on the board" value={live.length} />
          <Stat label="Late" value={live.filter((j) => j.risk === "late").length} tone={live.some((j) => j.risk === "late") ? "bad" : "good"} />
          <Stat label="At risk" value={live.filter((j) => j.risk === "at_risk").length} tone={live.some((j) => j.risk === "at_risk") ? "warn" : "good"} />
          <Stat label="Unplanned" value={queue.length} sub={queue.length ? "waiting for a machine" : undefined} />
          <Stat label="Draft jobs" value={drafts.filter((d) => d.kind === "main").length} sub="waiting for approval" />
        </div>
        <div className="rounded-xl border border-gray-200 bg-white shadow-sm p-3 xl:w-[460px]" aria-label="Machine load for the next two weeks">
          <div className="mb-1 text-xs text-gray-500">Machine load, next 2 weeks (planned machine time against working time, est.)</div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
            {(dept ? depts.filter((d) => d.key === dept) : depts).map((d) => { const p = loadPct(board, d.key, jobs.filter((j) => !j.draft || dept === d.key)); return (
              <div key={d.key} className="min-w-[9rem] flex-1">
                <div className="flex justify-between text-xs"><span className="font-medium">{d.name}</span><span className={p !== null && p > 100 ? "font-semibold text-red-700" : ""}>{p === null ? "No machines" : p + "%" + (p > 100 ? " (overloaded)" : "")}</span></div>
                <div className="mt-0.5 h-2 overflow-hidden rounded bg-gray-100" role="img" aria-label={d.name + " load " + (p ?? 0) + " percent"}><div className="h-full" style={{ width: Math.min(100, p || 0) + "%", background: p !== null && p > 100 ? "#cc0000" : d.colour }} /></div>
              </div>); })}
          </div>
        </div></div>
        {dept && <div className="mb-3"><Draft dept={dept} deptName={deptName(dept)} drafts={drafts} result={draftRes} onDone={(m) => { setDraftRes(null); done(m); }} onOpen={select} /></div>}
        {showQueue && <div className="mb-3"><Queue ref={queueRef} queue={queue} all={jobs} now={board.now} canEdit={dept ? canIn(dept) : scope.length === 0} onDone={done} onOpen={select} /></div>}
        <Advanced><div className="mb-3 space-y-2">
          <Swaps dept={dept} planAt={board.planAt} onOpen={setOpen} />
          <details className="rounded-xl border border-gray-200 bg-white shadow-sm"><summary className="flex min-h-[40px] cursor-pointer items-center px-3 py-2 text-sm font-medium">Planned stops: services and shutdowns ({(board.blocks || []).filter((b) => !dept || board.machines.find((m) => m.code === b.machine)?.dept === dept).length} on the board)</summary><div className="border-t border-gray-100 p-3"><Stops machines={board.machines} dept={dept} canEdit={dept ? canIn(dept) : scope.length === 0} onChange={reload} /></div></details>
          <details className="rounded-xl border border-gray-200 bg-white shadow-sm"><summary className="flex min-h-[40px] cursor-pointer items-center px-3 py-2 text-sm font-medium">Who runs which machines this shift</summary><div className="border-t border-gray-100 p-3"><Assign machines={board.machines.filter((m) => !dept || m.dept === dept)} canEdit={dept ? canIn(dept) : scope.length === 0} /></div></details>
        </div></Advanced>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <div className="inline-flex gap-1" role="group" aria-label="View"><button type="button" aria-pressed={view !== "list"} className={seg + (view !== "list" ? on : off)} onClick={() => setView("gantt")}>Gantt</button><button type="button" aria-pressed={view === "list"} className={seg + (view === "list" ? on : off)} onClick={() => setView("list")}>Department view (list)</button></div>
          {view !== "list" && <div className="inline-flex gap-1" role="group" aria-label="Zoom"><button type="button" aria-pressed={zoom !== "week"} className={seg + (zoom !== "week" ? on : off)} onClick={() => setZoom("day")}>Day</button><button type="button" aria-pressed={zoom === "week"} className={seg + (zoom === "week" ? on : off)} onClick={() => setZoom("week")}>Week</button></div>}
          <button type="button" aria-expanded={showQueue} className={seg + (showQueue ? on : off)} onClick={() => (showQueue ? setShowQueue(false) : addPlan())}>Unplanned jobs ({queue.length})</button>
          <label className="inline-flex items-center gap-1.5 text-sm"><input type="checkbox" checked={hideIdle} onChange={(e) => setHideOverride(e.target.checked)} />Hide idle machines</label>
        </div>
        <div className="mb-2"><Legend /></div>
        {view === "list" ? <ListView board={board} jobs={jobs} hideIdle={hideIdle} onSelect={select} /> : <Gantt board={board} jobs={jobs} pack={pack} zoom={zoom === "week" ? "week" : "day"} hideIdle={hideIdle} selectedId={open} canDrag={dept ? canIn(dept) : scope.length === 0} onSelect={select} onDrop={moveTo} />}
        <p className="mt-1 text-xs text-gray-500">Drag a tile onto another machine row to move it (it goes ahead of the first job that starts after where you drop it). Running and finished jobs cannot be dragged.</p>
      </>)}
      {openJob && <JobPanel job={openJob} pack={pack} canEdit={canIn(openJob.dept)} onClose={() => setOpen(null)} onDone={(m) => { setOpen(null); done(m); }} />}
    </div>
  );
}
