import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { useConfirm } from "@/components/confirm";
import { Btn, Field, Notice, inputCls } from "@/components/erp";
import { axApi, send, fmtM, fmtDateTime, minutesText, RiskPill, dueDay } from "../shared";
import { Advanced } from "../mode";
import { MOVABLE, finishVsDue, type PJob } from "./axis";
import { RATE_SRC } from "./Gantt";

type Cap = { code: string; name: string; heads: number; status: "ok" | "down"; minutes: number };

/** Keeps Tab inside the panel, closes on Escape, and returns focus to what opened it. */
export function useTrap(ref: React.RefObject<HTMLElement | null>, onClose: () => void) {
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null, el = ref.current;
    el?.querySelector<HTMLElement>("button, a, input, select")?.focus();
    const key = (e: KeyboardEvent) => {
      if ((e.target as Element | null)?.closest?.('[role="alertdialog"]')) return;
      if (e.key === "Escape") { onClose(); return; }
      if (e.key !== "Tab" || !el) return;
      const f = [...el.querySelectorAll<HTMLElement>("button:not([disabled]), a[href], input:not([disabled]), select:not([disabled])")]; if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); prev?.focus?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

export default function JobPanel({ job, pack, canEdit, onClose, onDone }: { job: PJob; pack: number; canEdit: boolean; onClose: () => void; onDone: (msg: string) => void }) {
  const ref = useRef<HTMLDivElement>(null); useTrap(ref, onClose); const { ask: sure, dialog } = useConfirm();
  const [caps, setCaps] = useState<Cap[] | null>(null), [capErr, setCapErr] = useState("");
  const [target, setTarget] = useState(""), [keep, setKeep] = useState(""), [heads, setHeads] = useState(String(job.heads));
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [ask, setAsk] = useState<"" | "unassign" | "cancel">("");
  const [chg, setChg] = useState<{ minutes: number; n: number; from: "history" | "usual"; after: string } | null>(null);
  useEffect(() => { setChg(null); if (job.kind === "main" && job.machine) axApi<typeof chg>("/plan/jobs/" + job.id + "/changeover").then(setChg).catch(() => { /* the panel works without it */ }); }, [job.id, job.machine, job.plannedStart]); // eslint-disable-line react-hooks/exhaustive-deps
  const movable = MOVABLE.includes(job.status), f = finishVsDue(job, pack);

  useEffect(() => { setCaps(null); setCapErr(""); setErr(""); setAsk(""); setHeads(String(job.heads)); setTarget("");
    if (movable && canEdit) axApi<Cap[]>("/plan/jobs/" + job.id + "/machines").then(setCaps).catch((e) => setCapErr(e.message));
  }, [job.id, job.status]); // eslint-disable-line react-hooks/exhaustive-deps

  // One place for every change: disables the buttons, shows the plain-English error, and asks again when the server wants a confirmation (HTTP 409).
  const run = async (path: string, method: "POST" | "PUT", body: Record<string, unknown>, done: string) => {
    setBusy(true); setErr("");
    try {
      try { await axApi(path, send(method, body)); }
      catch (e: any) { if (e.body?.needsConfirm && await sure({ title: "Go ahead?", body: e.message, confirm: "Go ahead", cancel: "Stop" })) await axApi(path, send(method, { ...body, confirm: true, force: true })); else throw e; }
      onDone(done);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const p = "/plan/jobs/" + job.id;
  const chosen = caps?.find((c) => c.code === target);

  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-label={"Job " + job.no} className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[400px] flex-col border-l border-gray-300 bg-white shadow-2xl">
      {dialog}
      <div className="flex items-start justify-between gap-2 border-b border-gray-200 p-3">
        <div><div className="text-xs text-gray-500">{job.draft ? "Draft job" : job.kind === "prep" ? "Prep job: " + job.prepType : "Job"} {job.no}</div><h2 className="text-base font-semibold">{job.customer || "No customer"}</h2><div className="text-sm text-gray-700">{job.productName}</div></div>
        <button type="button" className="rounded border border-gray-300 px-2 py-1 text-sm hover:bg-gray-50" onClick={onClose} aria-label="Close panel">Close</button>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto p-3 text-sm">
        <div className="flex flex-wrap items-center gap-2"><RiskPill risk={job.risk} /><span className="rounded bg-gray-100 px-2 py-0.5 text-xs capitalize">{job.status}</span></div>
        <p className="text-xs font-medium text-gray-700">{f.line}</p>
        <dl className="grid grid-cols-[7rem_1fr] gap-x-2 gap-y-1 text-xs">
          <dt className="text-gray-500">Order</dt><dd>{job.orderNo || "None"}</dd>
          <dt className="text-gray-500">Metres</dt><dd>{fmtM(job.metres)}{job.producedM > 0 ? ", made " + fmtM(job.producedM) + " (" + job.pct + "%)" : ""}</dd>
          <dt className="text-gray-500">Machine</dt><dd>{job.machine || "Not on a machine"}, {job.heads} {job.heads === 1 ? "head" : "heads"}</dd>
          <dt className="text-gray-500">Starts</dt><dd>{fmtDateTime(job.plannedStart) || "Not planned"}</dd>
          {chg && <><dt className="text-gray-500">Changeover</dt><dd>{chg.minutes} min before it, after {chg.after}: {chg.from === "history" ? "from the last " + chg.n + " like it" : "the usual figure (est.)"}</dd></>}
          <dt className="text-gray-500">Finishes</dt><dd>{fmtDateTime(job.plannedEnd) || "Not planned"}</dd>
          <dt className="text-gray-500">Due</dt><dd>{job.dueIso ? dueDay(job.dueIso) : "No due date"}</dd>
          {job.rateMpm !== null && <><dt className="text-gray-500">Rate</dt><dd>{job.rateMpm} m/min a head, {RATE_SRC[job.rateSource] || job.rateSource}</dd></>}
        </dl>
        <div className="flex flex-wrap gap-2"><Link href={"/planning/job/" + job.id} className="rounded bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:opacity-90">Open job card</Link><Link href={"/planning/job/" + job.id + "/print"} className="rounded border border-gray-300 px-3 py-1.5 text-sm font-medium hover:bg-gray-50">Print</Link>{job.orderId ? <Link href={"/orders/" + job.orderId} className="rounded border border-gray-300 px-3 py-1.5 text-sm font-medium hover:bg-gray-50">Open order</Link> : null}</div>
        <Notice>{err}</Notice>
        {!canEdit ? <p className="rounded bg-gray-50 p-2 text-xs text-gray-600">You can look at this job but not change it. Ask the department head.</p>
          : !movable ? <p className="rounded bg-gray-50 p-2 text-xs text-gray-600">A job that is {job.status} is changed on the tablet at the machine, not here. {job.status === "running" || job.status === "stopped" ? "" : "It cannot be moved."}</p> : (
          <div className="space-y-4 border-t border-gray-200 pt-3">
            <div>
              <Field label="Move to another machine">
                <select className={inputCls} value={target} onChange={(e) => setTarget(e.target.value)} disabled={!caps}>
                  <option value="">{caps ? "Choose a machine" : capErr ? "Could not load machines" : "Loading machines..."}</option>
                  {caps?.map((c) => <option key={c.code} value={c.code} disabled={c.status === "down"}>{c.code}{c.code === job.machine ? " (here now)" : ""} · {c.heads} {c.heads === 1 ? "head" : "heads"} · {minutesText(c.minutes)}{c.status === "down" ? " · down, cannot take work" : ""}</option>)}
                </select>
              </Field>
              {capErr && <p className="mt-1 text-xs text-red-700">{capErr}</p>}
              <Btn className="mt-1.5" disabled={busy || !target || target === job.machine} onClick={() => run(p + "/assign", "POST", { machine: target, heads: Math.min(job.heads, chosen?.heads || job.heads) }, job.no + " moved to " + target + ".")}>Move here</Btn>
              <p className="mt-1 text-xs text-gray-500">Only machines that can do this step are listed. It goes to the end of that machine's list. You can also drag the tile onto another machine row.</p>
            </div>
            <div>
              <div className="mb-0.5 text-xs font-medium text-gray-500">Order on this machine</div>
              <div className="flex gap-2"><Btn kind="plain" disabled={busy || !job.machine} onClick={() => run(p + "/move", "POST", { dir: "up" }, job.no + " moved earlier.")}>Earlier</Btn><Btn kind="plain" disabled={busy || !job.machine} onClick={() => run(p + "/move", "POST", { dir: "down" }, job.no + " moved later.")}>Later</Btn></div>
              <p className="mt-1 text-xs text-gray-500">The start time follows the order of the jobs, so a start time cannot be typed in. Move the job up or down instead.</p>
            </div>
            {job.kind === "main" && <Advanced><div>
              <Field label="Heads to use"><input className={inputCls} type="number" min={1} max={chosen?.heads || caps?.find((c) => c.code === job.machine)?.heads || undefined} value={heads} onChange={(e) => setHeads(e.target.value)} /></Field>
              <Btn className="mt-1.5" kind="plain" disabled={busy || !heads || Number(heads) === job.heads || Number(heads) < 1} onClick={() => run(p, "PUT", { heads: Number(heads) }, "Heads changed to " + heads + ".")}>Change heads</Btn>
            </div></Advanced>}
            {job.kind === "main" && <Advanced><div>
              <Field label="Split across machines: metres to keep on this job"><input className={inputCls} type="number" min={1} max={job.metres - 1} value={keep} onChange={(e) => setKeep(e.target.value)} placeholder={"less than " + job.metres} /></Field>
              <Btn className="mt-1.5" kind="plain" disabled={busy || !keep} onClick={() => run(p + "/split", "POST", { metres: Number(keep) }, "Split done: the rest is a new job in the queue. Put it on another machine.")}>Split</Btn>
            </div></Advanced>}
            <div className="flex flex-wrap gap-2 border-t border-gray-100 pt-3">
              {job.machine && job.kind === "main" && (ask === "unassign" ? <span className="flex items-center gap-2 text-xs">Take off {job.machine}?<Btn kind="danger" disabled={busy} onClick={() => run(p + "/unassign", "POST", {}, job.no + " is back in the queue.")}>Yes, unassign</Btn><Btn kind="plain" onClick={() => setAsk("")}>No</Btn></span> : <Btn kind="plain" disabled={busy} onClick={() => setAsk("unassign")}>Unassign</Btn>)}
              {ask === "cancel" ? <span className="flex items-center gap-2 text-xs">Cancel {job.no}? This cannot be undone.<Btn kind="danger" disabled={busy} onClick={() => run(p + "/cancel", "POST", {}, job.no + " cancelled.")}>Yes, cancel job</Btn><Btn kind="plain" onClick={() => setAsk("")}>No</Btn></span> : <Btn kind="danger" disabled={busy} onClick={() => setAsk("cancel")}>Cancel job</Btn>}
            </div>
          </div>)}
      </div>
    </div>
  );
}
