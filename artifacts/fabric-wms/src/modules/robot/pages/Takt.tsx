import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { api } from "../lib/api";
import { fmtDay, num, todayStr, uid, type Config } from "../lib/calc";
import { emptyRef, fetchRef, saveSkill, type RefData } from "@/lib/ref";
import { usePermissions } from "@/lib/permissions";

type Op = { id: string; name: string; seconds: string; cycles: number[]; operator: string; date: string; operationId?: string; machineTypeId?: string; source?: string };
type TaktDoc = { garments: Record<string, Op[]>; rev?: number };

const inp = "h-8 w-full rounded border border-gray-300 bg-white px-2 text-sm";
const red = "#006600";
const MAX_CYCLES = 10;

export default function Takt() {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [doc, setDoc] = useState<TaktDoc>({ garments: {} });
  const [gid, setGid] = useState("");
  // The revision of the document as loaded, and the garments this person has edited since, so a save only sends their own changes.
  const rev = useRef(0);
  const changed = useRef<Set<string>>(new Set());
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const { isAdmin } = usePermissions();
  const [ref, setRef] = useState<RefData>(emptyRef());
  const [newMt, setNewMt] = useState<Record<string, string>>({});
  const [suggest, setSuggest] = useState<{ operatorId: string; operationId: string; operatorName: string; opName: string; measured: number; standard: number; level: number; current: number } | null>(null);

  // Stopwatch state
  const [timing, setTiming] = useState("");
  const [operator, setOperator] = useState("");
  const [cycles, setCycles] = useState<number[]>([]);
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const startRef = useRef(0);

  useEffect(() => {
    Promise.all([api<Config>("/config"), api<TaktDoc>("/takt"), fetchRef().catch(() => emptyRef())])
      .then(async (r) => {
        let takt = r[1];
        let refData = r[2];
        setCfg(r[0]);
        if (r[0].garments.length) setGid(r[0].garments[0].id);
        // One-off migration: link time-study operations that are not yet in the operations library.
        const unlinked = Object.values((takt && takt.garments) || {}).some((list) => (list || []).some((o) => !o.operationId && o.name && o.name.trim()));
        if (unlinked) {
          try {
            const m = await api<{ linked: number; created: number; doc: TaktDoc }>("/takt/link", { method: "POST" });
            console.info("[takt] linked " + m.linked + " operations to the library, " + m.created + " added to the library");
            takt = m.doc;
            refData = await fetchRef().catch(() => refData);
            setMsg("Linked " + m.linked + " operations to the operations library (" + m.created + " new). Names and times are unchanged.");
          } catch (e: any) {
            setErr("Could not link operations to the library: " + e.message);
          }
        }
        setDoc({ garments: (takt && takt.garments) || {} });
        rev.current = (takt && takt.rev) || 0;
        changed.current = new Set();
        setRef(refData);
      })
      .catch((e) => setErr(e.message));
  }, []);

  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => setElapsed((performance.now() - startRef.current) / 1000), 100);
    return () => window.clearInterval(t);
  }, [running]);

  if (!cfg) return <div className="p-6 text-sm text-gray-500">{err || "Loading"}</div>;

  const ops = doc.garments[gid] || [];
  const setOps = (next: Op[]) => {
    changed.current.add(gid);
    setDoc({ garments: { ...doc.garments, [gid]: next } });
  };
  // Typing a new time replaces a benchmark estimate, so the row stops being marked as one.
  const upd = (id: string, k: keyof Op, v: any) => setOps(ops.map((o) => (o.id === id ? { ...o, [k]: v, ...(k === "seconds" ? { source: undefined } : {}) } : o)));
  const benchmarkCount = ops.filter((o) => o.source === "benchmark").length;

  const garment = cfg.garments.find((x) => x.id === gid);
  const lc = (v: string) => (v || "").trim().toLowerCase();
  const mtName = (id?: string) => (ref.machineTypes.find((m) => m.id === id) || { name: "" }).name;
  const activeOperators = ref.operators.filter((o) => o.active);

  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= ops.length) return;
    const next = ops.slice();
    const t = next[i];
    next[i] = next[j];
    next[j] = t;
    setOps(next);
  };

  // Typing a name that matches the library links the row to it; anything else stays unlinked until it is added.
  const setName = (id: string, name: string) => {
    const hit = ref.operations.find((x) => lc(x.name) === lc(name));
    setOps(ops.map((o) => (o.id === id ? { ...o, name, operationId: hit ? hit.id : undefined, machineTypeId: hit ? hit.machineTypeId : o.machineTypeId } : o)));
  };

  const addToLibrary = async (o: Op) => {
    setErr("");
    try {
      const r = await api<{ operation: { id: string; name: string; machineTypeId: string; category: string }; created: boolean }>("/ext/library/operation", {
        method: "POST",
        body: JSON.stringify({ name: o.name, machineTypeId: newMt[o.id] || "" }),
      });
      setRef((p) => ({ ...p, operations: p.operations.some((x) => x.id === r.operation.id) ? p.operations : [...p.operations, r.operation] }));
      setOps(ops.map((x) => (x.id === o.id ? { ...x, name: r.operation.name, operationId: r.operation.id, machineTypeId: r.operation.machineTypeId } : x)));
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const total = ops.reduce((a, o) => a + num(o.seconds), 0);
  const slowest = ops.reduce((a, o) => (num(o.seconds) > num(a ? a.seconds : 0) ? o : a), null as Op | null);
  const maxPerHour = slowest && num(slowest.seconds) > 0 ? Math.floor(3600 / num(slowest.seconds)) : 0;

  const save = async () => {
    setMsg("");
    setErr("");
    try {
      const out = await api<{ rev?: number; merged?: boolean; doc?: TaktDoc }>("/takt", {
        method: "PUT",
        body: JSON.stringify({ garments: doc.garments, changed: Array.from(changed.current), baseRev: rev.current }),
      });
      setMsg(out && out.merged ? "Saved. Another person saved changes to other garments; they are now on your screen." : "Saved");
      // The server links any typed operation to the library and merges other people's saves, so take its copy of the document.
      const fresh = out && out.doc ? out.doc : await api<TaktDoc>("/takt");
      setDoc({ garments: (fresh && fresh.garments) || {} });
      rev.current = (out && out.rev) || (fresh && fresh.rev) || 0;
      changed.current = new Set();
      setRef(await fetchRef().catch(() => ref));
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const startStop = () => {
    if (!running) {
      startRef.current = performance.now();
      setElapsed(0);
      setRunning(true);
      return;
    }
    const secs = Math.round(((performance.now() - startRef.current) / 1000) * 10) / 10;
    setRunning(false);
    setCycles((c) => (c.length < MAX_CYCLES ? [...c, secs] : c));
  };

  const avg = cycles.length ? cycles.reduce((a, b) => a + b, 0) / cycles.length : 0;

  const useAverage = () => {
    if (!timing || !cycles.length) return;
    const target = ops.find((o) => o.id === timing);
    const measured = Math.round(avg * 10) / 10;
    const standard = target ? num(target.seconds) : 0;
    const who = ref.operators.find((x) => lc(x.name) === lc(operator));
    if (isAdmin && target && target.operationId && who && standard > 0 && measured > 0) {
      const ratio = standard / measured;
      const level = ratio >= 0.95 ? 4 : ratio >= 0.8 ? 3 : ratio >= 0.6 ? 2 : 1;
      const current = (ref.skills.levels[who.id] || {})[target.operationId] || 0;
      setSuggest({ operatorId: who.id, operationId: target.operationId, operatorName: who.name, opName: target.name, measured, standard, level, current });
    } else {
      setSuggest(null);
    }
    setOps(
      ops.map((o) =>
        o.id === timing ? { ...o, seconds: String(measured), cycles, operator, date: todayStr(), source: undefined } : o,
      ),
    );
    setTiming("");
    setCycles([]);
    setElapsed(0);
    setRunning(false);
  };

  const applySuggestion = async () => {
    if (!suggest) return;
    try {
      await saveSkill(suggest.operatorId, suggest.operationId, suggest.level);
      setRef(await fetchRef().catch(() => ref));
      setMsg("Skill level " + suggest.level + " saved for " + suggest.operatorName + " on " + suggest.opName + ".");
    } catch (e: any) {
      setErr(e.message);
    }
    setSuggest(null);
  };

  const timingOp = ops.find((o) => o.id === timing);

  return (
    <div className="max-w-5xl p-4 md:p-6">
      <h1 className="mb-1 text-xl font-semibold">Takt times</h1>
      <div className="text-sm text-gray-700">Time study of each operation. Total = garment SMV.</div>
      <div className="mb-3 text-xs text-gray-500">Type a time, or use the timer: up to 10 cycles, the average becomes the takt time. Row order is the sewing sequence used by line balancing.</div>
      {err && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}
      {msg && <div className="mb-3 rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">{msg}</div>}

      {isAdmin && Object.values(doc.garments).every((list) => !list || list.length === 0) && (
        <div className="mb-3 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          No time studies yet. Load the factory data, or benchmark times for any garment type without a study, in <Link href="~/settings#load" className="underline">Settings, Data</Link>.
        </div>
      )}
      {isAdmin && Object.values(doc.garments).some((list) => list && list.length > 0) && (
        <div className="mb-3 text-xs text-gray-500">Garment types with no time study can be filled with benchmark times in <Link href="~/settings#load" className="underline">Settings, Data</Link>.</div>
      )}
      {benchmarkCount > 0 && (
        <div className="mb-3 rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
          {benchmarkCount} of these times are benchmark estimates from industry ranges, not measured at BMA. Type or time an operation to replace its estimate.
        </div>
      )}

      {cfg.garments.length === 0 && <div className="text-sm text-gray-500">Add garment types in Settings first.</div>}
      {cfg.garments.length > 0 && (
        <>
          <label className="mb-3 block max-w-xs text-xs text-gray-600">
            Garment type
            <select className={inp} value={gid} onChange={(e) => { setGid(e.target.value); setTiming(""); setCycles([]); }}>
              {cfg.garments.map((g) => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          </label>

          <datalist id="lib-ops">
            {ref.operations.map((x) => <option key={x.id} value={x.name} />)}
          </datalist>
          <datalist id="lib-operators">
            {activeOperators.map((x) => <option key={x.id} value={x.name} />)}
          </datalist>
          <div className="mb-3 overflow-x-auto rounded border border-gray-200 bg-white p-3">
            <div className="min-w-[760px]">
              <div className="mb-1 grid grid-cols-[44px_1fr_110px_70px_60px_130px_96px] gap-1 text-xs text-gray-500">
                <span>Seq</span>
                <span>Operation (library)</span>
                <span>Takt (seconds)</span>
                <span>SMV (min)</span>
                <span>Cycles</span>
                <span>Last timed</span>
                <span></span>
              </div>
              <div className="space-y-1">
                {ops.map((o, i) => (
                  <div key={o.id}>
                    <div className="grid grid-cols-[44px_1fr_110px_70px_60px_130px_96px] items-center gap-1">
                      <span className="flex flex-col leading-none">
                        <button className="text-gray-400 hover:text-gray-900 disabled:opacity-20" disabled={i === 0} title="Move up" onClick={() => move(i, -1)}>▲</button>
                        <button className="text-gray-400 hover:text-gray-900 disabled:opacity-20" disabled={i === ops.length - 1} title="Move down" onClick={() => move(i, 1)}>▼</button>
                      </span>
                      <span>
                        <input className={inp} list="lib-ops" placeholder="e.g. Bar tack" value={o.name} onChange={(e) => setName(o.id, e.target.value)} />
                        <span className="block text-[11px] text-gray-500">
                          {i + 1}. {o.operationId ? (o.machineTypeId ? mtName(o.machineTypeId) : "In library, no machine type") : "Not in the library yet"}
                          {o.source === "benchmark" && <span className="ml-1 rounded bg-amber-100 px-1 text-amber-800">benchmark</span>}
                          {o.source === "Argento study" && <span className="ml-1 rounded bg-green-100 px-1 text-green-800">Factory study</span>}
                        </span>
                      </span>
                      <input className={inp} type="number" step="0.1" value={o.seconds} onChange={(e) => upd(o.id, "seconds", e.target.value)} />
                      <span className="text-sm text-gray-600">{num(o.seconds) > 0 ? (num(o.seconds) / 60).toFixed(2) : ""}</span>
                      <span className="text-sm text-gray-600">{o.cycles.length}</span>
                      <span className="text-xs text-gray-600">{o.date ? fmtDay(o.date) : ""}{o.operator ? " " + o.operator : ""}</span>
                      <span className="flex gap-2">
                        <button className="text-xs" style={{ color: red }} onClick={() => { setTiming(o.id); setCycles([]); setElapsed(0); setRunning(false); setSuggest(null); }}>Time it</button>
                        <button className="text-gray-400 hover:text-red-700" onClick={() => setOps(ops.filter((x) => x.id !== o.id))}>x</button>
                      </span>
                    </div>
                    {!o.operationId && o.name.trim() && (
                      <div className="ml-[48px] mt-1 flex items-center gap-2 text-xs">
                        <select className="h-7 rounded border border-gray-300 bg-white px-1 text-xs" value={newMt[o.id] || ""} onChange={(e) => setNewMt({ ...newMt, [o.id]: e.target.value })}>
                          <option value="">Machine type</option>
                          {ref.machineTypes.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                        </select>
                        <button className="underline" style={{ color: red }} onClick={() => addToLibrary(o)}>Add "{o.name.trim()}" to library</button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <button className="mt-2 text-xs" style={{ color: red }} onClick={() => setOps([...ops, { id: uid(), name: "", seconds: "", cycles: [], operator: "", date: "" }])}>
                + Add operation
              </button>
            </div>
          </div>

          {suggest && (
            <div className="mb-3 rounded border border-amber-300 bg-amber-50 p-3 text-sm">
              Measured {suggest.measured.toFixed(1)} s against standard {suggest.standard.toFixed(1)} s. Suggest skill level {suggest.level} for {suggest.operatorName}
              {suggest.current ? " (now level " + suggest.current + ")" : ""}?
              <span className="ml-3 inline-flex gap-3">
                <button className="rounded px-3 py-1 text-xs text-white" style={{ background: red }} onClick={applySuggestion}>Save level {suggest.level}</button>
                <button className="text-xs underline" onClick={() => setSuggest(null)}>Ignore</button>
              </span>
            </div>
          )}

          {timingOp && (
            <div className="mb-3 rounded-lg border-2 bg-white p-4" style={{ borderColor: red }}>
              <div className="mb-2 text-sm font-semibold">Timing: {timingOp.name || "operation"}</div>
              <label className="mb-3 block max-w-xs text-xs text-gray-600">
                Operator
                <input className={inp} list="lib-operators" placeholder="Pick an operator or type a name" value={operator} onChange={(e) => setOperator(e.target.value)} />
              </label>
              <div className="mb-2 text-5xl font-semibold tabular-nums">{elapsed.toFixed(1)} s</div>
              <button
                className="mb-3 rounded px-6 py-3 text-lg text-white disabled:opacity-40"
                style={{ background: running ? "#374151" : red }}
                disabled={!running && cycles.length >= MAX_CYCLES}
                onClick={startStop}
              >
                {running ? "Stop" : cycles.length >= MAX_CYCLES ? "10 cycles done" : "Start"}
              </button>
              <div className="mb-2 text-sm text-gray-700">
                Cycles ({cycles.length} of {MAX_CYCLES}): {cycles.length ? cycles.map((c) => c.toFixed(1)).join(", ") : "none yet"}
              </div>
              <div className="mb-3 text-sm">Average: <b>{cycles.length ? avg.toFixed(1) : "0.0"} s</b></div>
              <div className="flex gap-3">
                <button className="rounded px-4 py-2 text-sm text-white disabled:opacity-40" style={{ background: red }} disabled={!cycles.length || running} onClick={useAverage}>
                  Use average as takt time
                </button>
                <button className="rounded border border-gray-300 px-4 py-2 text-sm" disabled={!cycles.length || running} onClick={() => setCycles(cycles.slice(0, -1))}>
                  Remove last cycle
                </button>
                <button className="rounded border border-gray-300 px-4 py-2 text-sm" onClick={() => { setTiming(""); setCycles([]); setRunning(false); }}>
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="mb-4 rounded border border-gray-200 bg-white p-3 text-sm">
            <div>Total takt time: <b>{total.toFixed(1)} s</b> ({(total / 60).toFixed(2)} min per garment)</div>
            {slowest && num(slowest.seconds) > 0 && (
              <div>
                Slowest operation: <b>{slowest.name || "unnamed"}</b> at {num(slowest.seconds).toFixed(1)} s, which allows about {maxPerHour} garments per hour
                {garment && num(garment.target) > 0 ? " (hourly target " + garment.target + ")" : ""}.
              </div>
            )}
          </div>

          <button className="rounded px-4 py-2 text-sm text-white" style={{ background: red }} onClick={save}>Save takt times</button>
        </>
      )}
    </div>
  );
}
