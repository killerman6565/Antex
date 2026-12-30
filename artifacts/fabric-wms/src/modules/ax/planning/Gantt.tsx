import { useMemo, useState } from "react";
import { fmtM, fmtDateTime, fmtNum, RISK_COLOUR, RISK_WORD, dueDay } from "../shared";
import { GLYPH, MOVABLE, finishVsDue, makeAxis, rowBackground, stack, timeAtX, xOf, shortDay, type Board, type BMachine, type PJob } from "./axis";
import { addDays, saDay } from "@workspace/production-calc/antex";

const LABEL_W = 190, SUB_H = 38;
export const RATE_SRC: Record<string, string> = { measured: "measured on this factory's runs", product: "the product's own speed (est.)", default: "the department's default speed (est.)" };

function tileStyle(j: PJob): React.CSSProperties {
  const c = RISK_COLOUR[j.risk], prep = j.kind === "prep";
  const hatch = j.draft ? ", repeating-linear-gradient(135deg, transparent 0 5px, " + c + "33 5px 7px)" : "";
  return { background: "linear-gradient(" + c + "1f," + c + "1f)" + hatch, borderColor: c, borderStyle: j.draft ? "dotted" : "solid", borderWidth: prep ? 1 : 2, opacity: j.status === "done" ? 0.55 : 1 };
}

export function JobHover({ j, pack, all, x, y }: { j: PJob; pack: number; all: PJob[]; x: number; y: number }) {
  const f = finishVsDue(j, pack), others = all.filter((o) => o.orderId && o.orderId === j.orderId && o.id !== j.id && o.kind === "main");
  const left = Math.min(x, window.innerWidth - 340), top = y + 150 > window.innerHeight ? Math.max(8, y - 230) : y;
  return (
    <div role="tooltip" id="tile-hover" className="pointer-events-none fixed z-50 w-80 rounded-lg border border-gray-300 bg-white p-3 text-xs shadow-xl" style={{ left, top }}>
      <div className="flex items-center justify-between gap-2"><span className="text-sm font-semibold">{j.customer || "No customer"}</span><span className="rounded-full border px-2 py-0.5 font-medium" style={{ borderColor: RISK_COLOUR[j.risk], color: RISK_COLOUR[j.risk] }}>{GLYPH[j.risk]} {j.draft ? "Draft, " : ""}{RISK_WORD[j.risk]}</span></div>
      <div className="mt-1 text-gray-600">{j.orderNo ? "Order " + j.orderNo + " · " : ""}Job {j.no}{j.kind === "prep" ? " · " + (j.prepType || "Prep") : ""}</div>
      <div className="mt-1 font-medium">{j.productName}</div><div className="text-gray-500">{j.productCode}</div>
      <dl className="mt-2 grid grid-cols-[6.5rem_1fr] gap-x-2 gap-y-0.5">
        <dt className="text-gray-500">Metres</dt><dd>{fmtM(j.metres)}{j.producedM > 0 ? ", made " + fmtM(j.producedM) + " (" + j.pct + "%)" : ""}</dd>
        {j.rateMpm !== null && <><dt className="text-gray-500">Rate</dt><dd>{fmtNum(j.rateMpm, 2)} m/min a head, {RATE_SRC[j.rateSource] || j.rateSource}</dd></>}
        <dt className="text-gray-500">Machine</dt><dd>{j.machine || "None"}, {j.heads} {j.heads === 1 ? "head" : "heads"}</dd>
        <dt className="text-gray-500">Planned start</dt><dd>{fmtDateTime(j.plannedStart)}</dd>
        <dt className="text-gray-500">Planned finish</dt><dd>{fmtDateTime(j.plannedEnd)}</dd>
        <dt className="text-gray-500">Due</dt><dd>{j.dueIso ? dueDay(j.dueIso) : "No due date"}</dd>
        <dt className="text-gray-500">Status</dt><dd className="capitalize">{j.status}</dd>
      </dl>
      <p className="mt-2 rounded bg-gray-50 p-1.5 font-medium" style={{ color: RISK_COLOUR[j.risk] }}>{f.line}</p>
      {others.length > 0 && <div className="mt-2 border-t border-gray-100 pt-1.5 text-gray-600">Other jobs on this order: {others.slice(0, 4).map((o) => o.productCode + " (" + fmtM(o.metres) + ")").join(", ")}{others.length > 4 ? " and " + (others.length - 4) + " more" : ""}</div>}
    </div>
  );
}

type Props = {
  board: Board; jobs: PJob[]; pack: number; zoom: "day" | "week"; hideIdle: boolean; selectedId: number | null; canDrag: boolean;
  onSelect: (j: PJob) => void; onDrop: (jobId: number, machine: string, beforeId: number | null) => void; hotDept?: string;
};

export default function Gantt({ board, jobs, pack, zoom, hideIdle, selectedId, canDrag, onSelect, onDrop }: Props) {
  const [hover, setHover] = useState<{ j: PJob; x: number; y: number } | null>(null);
  const [over, setOver] = useState("");
  const axis = useMemo(() => makeAxis(new Date(board.now), jobs, zoom === "day" ? 112 : 56), [board.now, jobs, zoom]);
  const width = axis.days * axis.dayW, nowX = xOf(axis, board.now), today = saDay(new Date(board.now));
  const byMachine = useMemo(() => { const m = new Map<string, PJob[]>(); for (const j of jobs) if (j.machine && j.plannedStart) (m.get(j.machine) || m.set(j.machine, []).get(j.machine)!).push(j); return m; }, [jobs]);
  const rows = board.machines.filter((m) => !hideIdle || m.status === "down" || byMachine.has(m.code));
  const depts = [...new Set(rows.map((m) => m.dept))];
  const days = Array.from({ length: axis.days }, (_, i) => addDays(saDay(new Date(axis.startSA)), i));
  const dragId = () => Number((window as any).__axDrag || 0);

  const dropOn = (e: React.DragEvent, m: BMachine) => {
    e.preventDefault(); setOver(""); const id = Number(e.dataTransfer.getData("text/plain")) || dragId(); if (!id) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect(), t = timeAtX(axis, e.clientX - rect.left).getTime();
    const next = (byMachine.get(m.code) || []).filter((j) => j.id !== id && j.kind === "main" && MOVABLE.includes(j.status) && Date.parse(j.plannedStart!) > t).sort((a, b) => Date.parse(a.plannedStart!) - Date.parse(b.plannedStart!))[0];
    onDrop(id, m.code, next ? next.id : null);
  };

  if (!rows.length) return <div className="rounded-xl border border-gray-200 bg-white shadow-sm p-6 text-center text-sm text-gray-600">Nothing is planned here yet. Machines with no jobs are hidden: untick "Hide idle machines" to see them.</div>;

  return (
    <div className="relative overflow-auto rounded border border-gray-300 bg-white" style={{ maxHeight: "calc(100vh - 210px)", minHeight: 360 }} data-testid="gantt" onScroll={() => setHover(null)}>
      <div className="relative" style={{ width: LABEL_W + width }}>
        <div className="sticky top-0 z-30 flex border-b border-gray-300 bg-gray-50">
          <div className="sticky left-0 z-40 flex items-end border-r border-gray-300 bg-gray-50 px-2 pb-1 text-xs font-semibold text-gray-600" style={{ width: LABEL_W, minWidth: LABEL_W }}>Machine</div>
          <div className="relative flex" style={{ width }}>
            {days.map((d, i) => { const dow = (axis.startDow + i) % 7, weekend = dow === 0 || dow === 6, isToday = d === today; return (
              <div key={d} className={"border-r border-gray-200 py-1 text-center text-xs leading-tight " + (weekend ? "bg-gray-100 text-gray-500" : "text-gray-700") + (isToday ? " bg-green-50 font-bold text-green-800" : "")} style={{ width: axis.dayW, minWidth: axis.dayW }}>
                {zoom === "day" ? <>{shortDay(d)}</> : <><div className="text-xs uppercase text-muted-foreground">{dow === 1 || i === 0 ? new Date(d + "T00:00:00Z").toLocaleDateString("en-ZA", { timeZone: "UTC", month: "short" }) : ""}</div>{Number(d.slice(8))}</>}
              </div>); })}
          </div>
        </div>
        {depts.map((dk) => { const cal = board.calendar[dk]; return (
          <div key={dk}>
            {(board.dept === "" || depts.length > 1) && <div className="sticky left-0 z-10 flex items-center gap-2 border-b border-gray-200 px-2 py-1 text-xs font-bold text-white" style={{ background: cal?.colour || "#555", width: LABEL_W + width }}><span className="sticky left-2">{cal?.name || dk}</span></div>}
            {rows.filter((m) => m.dept === dk).map((m) => {
              const mj = byMachine.get(m.code) || [], st = stack(mj), h = st.rows * SUB_H + 6, down = m.status === "down";
              return (
                <div key={m.code} className="flex border-b border-gray-100" style={{ height: h }}>
                  <div className={"sticky left-0 z-20 flex flex-col justify-center border-r border-gray-300 px-2 " + (down ? "bg-red-50" : "bg-white")} style={{ width: LABEL_W, minWidth: LABEL_W }}>
                    <div className="flex items-center gap-1 text-xs font-semibold">{m.code}{m.kind === "prep" && <span className="rounded bg-gray-200 px-1 text-xs font-medium text-gray-700">prep</span>}{down && <span className="rounded bg-red-600 px-1 text-xs font-medium text-white">Down</span>}</div>
                    <div className="truncate text-xs text-gray-500" title={m.name}>{m.name}</div>
                  </div>
                  <div className={"relative " + (over === m.code ? "ring-2 ring-inset ring-primary" : "")} style={{ width, ...rowBackground(axis, cal || { minutesPerDay: 552, workDays: 5, dayStart: "07:00" }, zoom === "day") }}
                    onDragOver={(e) => { if (canDrag) { e.preventDefault(); setOver(m.code); } }} onDragLeave={() => setOver("")} onDrop={(e) => canDrag && dropOn(e, m)}>
                    {down && <div className="absolute inset-0 flex items-center px-3 text-xs font-medium text-red-800" style={{ background: "repeating-linear-gradient(45deg,rgba(220,38,38,.14) 0 6px,rgba(220,38,38,.04) 6px 12px)" }}>Marked down: no work is planned here until it is working again.</div>}
                    {(board.blocks || []).filter((b) => b.machine === m.code).map((b) => { const bl = Math.max(0, xOf(axis, b.startsAt)), br = Math.min(width, xOf(axis, b.endsAt)); if (br <= bl) return null; const word = b.kind === "service" ? "Service" : b.kind === "shutdown" ? "Shutdown" : "Planned stop"; return (
                      <div key={"blk" + b.id} className="absolute inset-y-0 z-[5] flex items-center overflow-hidden border-x-2 border-slate-700 px-1 text-xs font-bold text-slate-900" style={{ left: bl, width: Math.max(6, br - bl), background: "repeating-linear-gradient(135deg,#cbd5e1 0 6px,#94a3b8 6px 12px)" }} title={word + (b.note ? ": " + b.note : "") + " (" + fmtDateTime(b.startsAt) + " to " + fmtDateTime(b.endsAt) + "). No work is planned on this machine then."} role="img" aria-label={word + " on " + m.code + (b.note ? ", " + b.note : "")}><span className="truncate">⛭ {word}{b.note ? ": " + b.note : ""}</span></div>); })}
                    {(board.changeovers || []).filter((c) => c.machine === m.code).map((c) => { const cl = Math.max(0, xOf(axis, c.startsAt)), cr = Math.min(width, xOf(axis, c.endsAt)); if (cr <= cl) return null; const say = (c.going ? "Changeover going on since " : "Changeover from ") + fmtDateTime(c.startsAt) + (c.going ? "" : " to " + fmtDateTime(c.endsAt)); return (
                      <div key={"chg" + c.id} className="absolute bottom-0 z-[6] h-2.5 border-x-2 border-amber-800" style={{ left: cl, width: Math.max(6, cr - cl), background: "repeating-linear-gradient(135deg,#fcd34d 0 4px,#b45309 4px 8px)" }} title={say} role="img" aria-label={say + " on " + m.code} />); })}
                    {mj.map((j) => {
                      const left = Math.max(0, xOf(axis, j.plannedStart!)), right = Math.min(width, xOf(axis, j.plannedEnd || j.plannedStart!)), w = Math.max(8, right - left), prep = j.kind === "prep";
                      const movable = canDrag && MOVABLE.includes(j.status), c = RISK_COLOUR[j.risk], top = (st.sub.get(j.id) || 0) * SUB_H + (prep ? 14 : 4), label = [j.customer, fmtM(j.metres)].filter(Boolean).join(" · ");
                      return (
                        <button key={j.id} type="button" draggable={movable} aria-describedby={hover?.j.id === j.id ? "tile-hover" : undefined}
                          aria-label={(j.draft ? "Draft " : "") + j.no + ", " + j.customer + ", " + j.productName + ", " + fmtM(j.metres) + ", " + RISK_WORD[j.risk] + (j.status === "stopped" ? ", stopped" : "")}
                          onDragStart={(e) => { (window as any).__axDrag = j.id; e.dataTransfer.setData("text/plain", String(j.id)); e.dataTransfer.effectAllowed = "move"; setHover(null); }} onDragEnd={() => { (window as any).__axDrag = 0; setOver(""); }}
                          onMouseEnter={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover({ j, x: Math.max(8, r.left), y: r.bottom + 4 }); }} onMouseLeave={() => setHover(null)}
                          onFocus={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover({ j, x: Math.max(8, r.left), y: r.bottom + 4 }); }} onBlur={() => setHover(null)}
                          onClick={() => onSelect(j)}
                          className={"absolute overflow-hidden rounded text-left text-xs leading-tight text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 " + (movable ? "cursor-grab" : "cursor-pointer") + (selectedId === j.id ? " ring-2 ring-gray-900" : "")}
                          style={{ ...tileStyle(j), left, width: w, top, height: prep ? 20 : SUB_H - 6 }}>
                          {j.status === "running" || j.status === "stopped" ? <span className="absolute inset-y-0 left-0" style={{ width: j.pct + "%", background: c + "55" }} aria-hidden="true" /> : null}
                          <span className="relative flex h-full items-center gap-1 px-1">
                            <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white" style={{ background: c }} aria-hidden="true">{GLYPH[j.risk]}</span>
                            {prep && <span className="shrink-0 rounded bg-gray-700 px-1 text-xs font-bold uppercase text-white">{(j.prepType || "prep").slice(0, 4)}</span>}
                            {j.status === "stopped" && <span className="shrink-0 rounded bg-red-600 px-1 text-xs font-bold uppercase text-white">■ Stop</span>}
                            {j.status === "running" && <span className="shrink-0 text-xs" aria-hidden="true">▶</span>}
                            <span className="min-w-0 flex-1 truncate"><span className="font-semibold">{label}</span>{!prep && <span className="block truncate text-gray-600">{j.productCode}{j.heads > 1 ? " · " + j.heads + " heads" : ""}</span>}</span>
                          </span>
                        </button>);
                    })}
                  </div>
                </div>);
            })}
          </div>); })}
        <div className="pointer-events-none absolute z-20 w-0.5 bg-red-500" style={{ left: LABEL_W + nowX, top: 0, bottom: 0 }} aria-hidden="true"><span className="sticky top-8 -ml-3 block rounded bg-red-500 px-1 text-xs font-bold text-white">Now</span></div>
      </div>
      {hover && <JobHover j={hover.j} pack={pack} all={jobs} x={hover.x} y={hover.y} />}
    </div>
  );
}
