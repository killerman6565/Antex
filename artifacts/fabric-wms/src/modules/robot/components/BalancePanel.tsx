import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../lib/api";
import { fmtDay, num, type Config } from "../lib/calc";
import {
  applyMove,
  autoBalance,
  evaluate,
  freeOperators,
  suggestMoves,
  withOperatorMoved,
  type BalanceInput,
  type BalanceResult,
  type Station,
} from "../lib/balance";
import {
  buildOps,
  machinesFrom,
  operatorsFrom,
  presentFor,
  refLineFor,
  reuseStations,
  speedsFrom,
  STATUS_LABEL,
  taktOpsFor,
  WORKING,
  type AttendanceData,
  type SavedBalance,
  type TaktDoc,
  type TaktOp,
} from "../lib/balanceData";
import { SkillCircle } from "./SkillCircle";
import { emptyRef, fetchRef, type RefData } from "@/lib/ref";
import { Lock } from "lucide-react";

const red = "#006600";
const grey = "#9ca3af";
const btn = "rounded border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-40";
const inp = "h-8 w-full rounded border border-gray-300 bg-white px-2 text-sm";
const r1 = (v: number) => Math.round(v * 10) / 10;
const r0 = (v: number) => Math.round(v);
const short = (s: string, n = 22) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

const printCss = [
  "@page { size: A4 landscape; margin: 10mm; }",
  "@media screen { .bal-print { display: none; } }",
  "@media print { .bal-screen { display: none !important; } .bal-print { display: block; } }",
].join(" ");

export type BalancePanelProps = {
  lineId: string;
  date: string;
  garmentRefId?: string;
  qty?: number;
  orderNo?: string;
  /** the job being run: when its style has an operation bulletin, that list is balanced instead of the garment type's time study */
  orderId?: string;
  reloadKey?: number;
  onSaved?: (r: BalanceResult) => void;
  onResult?: (r: BalanceResult | null, hourlyGoal: number) => void;
};

export function StationChart(props: { data: { name: string; capacity: number; bottleneck: boolean }[]; target: number; output: number; outputLabel?: string; width?: number; height?: number; showTip?: boolean }) {
  const chart = (
    <BarChart data={props.data} width={props.width} height={props.height} margin={{ top: 14, right: 96, left: 0, bottom: 4 }}>
      <CartesianGrid strokeDasharray="3 3" vertical={false} />
      <XAxis dataKey="name" tick={{ fontSize: 10 }} angle={-35} textAnchor="end" height={96} interval={0} />
      <YAxis tick={{ fontSize: 11 }} label={{ value: "Units per hour", angle: -90, position: "insideLeft", fontSize: 11 }} />
      {props.showTip === false ? null : <Tooltip formatter={(v: any) => [r1(Number(v)) + " units per hour", "Capacity"]} />}
      <Bar dataKey="capacity" isAnimationActive={false}>
        {props.data.map((d, i) => (
          <Cell key={i} fill={d.bottleneck ? red : grey} />
        ))}
      </Bar>
      {props.target > 0 ? <ReferenceLine y={props.target} stroke="#374151" strokeDasharray="6 4" label={{ value: "Target " + r0(props.target), position: "right", fontSize: 11, fill: "#374151" }} /> : null}
      {props.output > 0 ? <ReferenceLine y={props.output} stroke={red} strokeWidth={2} label={{ value: (props.outputLabel || "Line output") + " " + r0(props.output), position: "right", fontSize: 11, fill: red }} /> : null}
    </BarChart>
  );
  if (props.width) return chart;
  return (
    <div style={{ height: props.height || 330 }}>
      <ResponsiveContainer width="100%" height="100%">{chart}</ResponsiveContainer>
    </div>
  );
}

export function LoadChart(props: { data: { name: string; load: number }[]; pitch: number; width?: number }) {
  const chart = (
    <BarChart data={props.data} width={props.width} height={200} margin={{ top: 14, right: 72, left: 0, bottom: 4 }}>
      <CartesianGrid strokeDasharray="3 3" vertical={false} />
      <XAxis dataKey="name" tick={{ fontSize: 11 }} interval={0} />
      <YAxis tick={{ fontSize: 11 }} label={{ value: "Minutes per unit", angle: -90, position: "insideLeft", fontSize: 11 }} />
      <Tooltip formatter={(v: any) => [Math.round(Number(v) * 100) / 100 + " minutes per unit", "Load"]} />
      <Bar dataKey="load" isAnimationActive={false}>
        {props.data.map((d, i) => (
          <Cell key={i} fill={d.load > props.pitch + 1e-9 ? "#b91c1c" : grey} />
        ))}
      </Bar>
      <ReferenceLine y={props.pitch} stroke="#374151" strokeDasharray="6 4" label={{ value: "Pitch " + Math.round(props.pitch * 100) / 100, position: "right", fontSize: 11, fill: "#374151" }} />
    </BarChart>
  );
  if (props.width) return chart;
  return (
    <div style={{ height: 200 }}>
      <ResponsiveContainer width="100%" height="100%">{chart}</ResponsiveContainer>
    </div>
  );
}

function Tile(props: { label: string; value: string; sub?: string; colour?: string }) {
  return (
    <div className="rounded border border-gray-200 bg-white p-3">
      <div className="text-[11px] text-gray-500">{props.label}</div>
      <div className="text-xl font-semibold" style={{ color: props.colour }}>{props.value}</div>
      {props.sub ? <div className="text-xs text-gray-500">{props.sub}</div> : null}
    </div>
  );
}

export default function BalancePanel(props: BalancePanelProps) {
  const { lineId, date } = props;
  const [cfg, setCfg] = useState<Config | null>(null);
  const [ref, setRef] = useState<RefData>(emptyRef());
  const [takt, setTakt] = useState<TaktDoc>({ garments: {} });
  const [att, setAtt] = useState<AttendanceData | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [mode, setMode] = useState<"flow" | "stages">("flow");
  const [stations, setStations] = useState<Station[]>([]);
  const [qty, setQty] = useState("");
  const [changeover, setChangeover] = useState("20");
  const [hours, setHours] = useState("8");
  const [stageCount, setStageCount] = useState("");
  const [target, setTarget] = useState("");
  const [notes, setNotes] = useState<string[]>([]);
  const [offerStages, setOfferStages] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [savedAt, setSavedAt] = useState("");
  const [dirty, setDirty] = useState(false);
  const [garmentId, setGarmentId] = useState(props.garmentRefId || "");

  useEffect(() => setGarmentId(props.garmentRefId || ""), [props.garmentRefId]);

  // Load everything the balance needs: settings, time study, skills, today's attendance and any saved balance.
  useEffect(() => {
    let live = true;
    setLoaded(false);
    setErr("");
    (async () => {
      try {
        const [c, t, r, a, saved] = await Promise.all([
          api<Config>("/config"),
          api<TaktDoc>("/takt"),
          fetchRef().catch(() => emptyRef()),
          api<AttendanceData>("/ext/attendance?date=" + date),
          api<{ data: SavedBalance | null }>("/ext/balance?date=" + date + "&lineId=" + encodeURIComponent(lineId)),
        ]);
        if (!live) return;
        setCfg(c);
        setTakt({ garments: (t && t.garments) || {} });
        setRef(r);
        setAtt(a);
        const sb = saved.data;
        const gid = props.garmentRefId || (sb && sb.garment ? sb.garment.id : "") || "";
        setGarmentId(gid);
        const line = refLineFor(r, c, lineId);
        const hoursDefault = line && num(line.minutesPerDay) > 0 ? num(line.minutesPerDay) / 60 : 8;
        if (sb && sb.input) {
          setMode(sb.input.mode || "flow");
          setQty(sb.input.qty ? String(sb.input.qty) : props.qty ? String(props.qty) : "");
          setChangeover(String(sb.input.changeoverMin === undefined ? 20 : sb.input.changeoverMin));
          setHours(String(sb.input.hoursPerDay || hoursDefault));
          setStageCount(sb.input.stageCount ? String(sb.input.stageCount) : "");
          setTarget(sb.input.targetPerHour ? String(sb.input.targetPerHour) : "");
          setSavedAt(sb.savedAt || "");
          setStations(sb.input.stations || []);
        } else {
          setHours(String(hoursDefault));
          setQty(props.qty ? String(props.qty) : "");
          setSavedAt("");
          setStations([]);
        }
        setDirty(false);
        setLoaded(true);
      } catch (e: any) {
        if (live) setErr(e.message);
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineId, date, props.reloadKey]);

  const refGarment = ref.garments.find((g) => g.id === garmentId);
  const line = cfg ? refLineFor(ref, cfg, lineId) : undefined;
  const [bulletin, setBulletin] = useState<TaktOp[]>([]);
  useEffect(() => {
    let live = true;
    if (!props.orderId) { setBulletin([]); return; }
    fetch("/api/plm/bulletin/by-order/" + props.orderId).then((r) => (r.ok ? r.json() : { operations: [] })).then((j) => { if (live) setBulletin(Array.isArray(j.operations) ? j.operations : []); }).catch(() => live && setBulletin([]));
    return () => { live = false; };
  }, [props.orderId]);
  const taktOps = bulletin.length ? bulletin : cfg ? taktOpsFor(cfg, takt, refGarment) : [];
  const built = useMemo(() => buildOps(taktOps, ref), [taktOps, ref]);
  const present = useMemo(() => presentFor(att, lineId), [att, lineId]);
  const operators = useMemo(() => operatorsFrom(ref, present), [ref, present]);
  const allowance = line && num(line.allowance) > 0 ? num(line.allowance) : line && line.allowance === "0" ? 0 : 10;
  const smvTotal = built.ops.reduce((a, o) => a + o.smv, 0);
  const eff = line && num(line.efficiency) > 0 ? num(line.efficiency) : 65;
  const simpleHourly = smvTotal > 0 && operators.length > 0 ? Math.round((operators.length * 60 * (eff / 100)) / smvTotal) : 0;

  const input: BalanceInput = useMemo(
    () => ({
      mode,
      ops: built.ops,
      operators,
      stations,
      speeds: speedsFrom(ref),
      allowancePct: allowance,
      targetPerHour: num(target) > 0 ? num(target) : simpleHourly > 0 ? simpleHourly : undefined,
      qty: num(qty) > 0 ? num(qty) : undefined,
      changeoverMin: num(changeover),
      hoursPerDay: num(hours) > 0 ? num(hours) : undefined,
      machinesAvailable: machinesFrom(line),
      lineId: line ? line.id : undefined,
      stageCount: num(stageCount) > 0 ? num(stageCount) : undefined,
    }),
    [mode, built.ops, operators, stations, ref, allowance, target, simpleHourly, qty, changeover, hours, line, stageCount],
  );

  // First time on a day: build the stations and place people so the screen is never empty.
  useEffect(() => {
    if (!loaded || stations.length > 0 || built.ops.length === 0 || operators.length === 0) return;
    const out = autoBalance({ ...input, stations: [] }, input.targetPerHour);
    setStations(out.stations);
    setNotes(out.warnings);
    setOfferStages(out.suggestStages && mode === "flow");
    setDirty(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, built.ops.length, operators.length, stations.length]);

  // Operations or people changed since a saved balance: keep what still fits.
  useEffect(() => {
    if (!loaded || stations.length === 0 || built.ops.length === 0) return;
    const staleOps = built.ops.some((o) => stations.every((s) => s.opIds.indexOf(o.operationId) < 0)) || stations.some((s) => s.opIds.some((id) => !built.ops.some((o) => o.operationId === id)));
    const staleOperators = stations.some((s) => s.operatorIds.some((id) => !operators.some((o) => o.id === id)));
    if (staleOps || staleOperators) {
      const out = reuseStations(stations, input);
      setStations(out.stations);
      if (out.dropped.length) setNotes((n) => n.concat(out.dropped.length + " operator(s) on the saved balance are not present today and were taken off."));
      setDirty(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, built.ops, operators]);

  const result: BalanceResult | null = useMemo(() => (stations.length > 0 && built.ops.length > 0 ? evaluate(input) : null), [input, stations, built.ops.length]);
  const moves = useMemo(() => (result ? suggestMoves(input) : []), [input, result]);
  const free = useMemo(() => freeOperators(input), [input]);

  useEffect(() => {
    if (props.onResult) props.onResult(result, result ? result.balancedTarget : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  const touch = (next: Station[]) => {
    setStations(next);
    setDirty(true);
    setMsg("");
  };
  const moveOp = (operatorId: string, from: string | null, to: string | null) => touch(withOperatorMoved(input, operatorId, from, to).stations);
  const toggleLock = (id: string) => touch(stations.map((s) => (s.id === id ? { ...s, locked: !s.locked } : s)));
  const setStage = (id: string, n: number) => touch(stations.map((s) => (s.id === id ? { ...s, stage: Math.max(1, n || 1) } : s)));
  const doAuto = (m?: "flow" | "stages") => {
    const mm = m || mode;
    const out = autoBalance({ ...input, mode: mm, stations: m ? [] : stations }, input.targetPerHour);
    setNotes(out.warnings);
    setOfferStages(out.suggestStages && mm === "flow");
    touch(out.stations);
  };
  const switchMode = (m: "flow" | "stages") => {
    if (m === mode) return;
    setMode(m);
    const out = autoBalance({ ...input, mode: m, stations: [] }, input.targetPerHour);
    setNotes(out.warnings);
    setOfferStages(false);
    touch(out.stations);
  };
  const reset = () => touch(stations.map((s) => (s.locked ? s : { ...s, operatorIds: (s.lockedOperatorIds || []).slice() })));

  const fromYesterday = async () => {
    setErr("");
    try {
      const prev = await api<{ day: string; data: SavedBalance | null }>("/ext/balance/previous?date=" + date + "&lineId=" + encodeURIComponent(lineId));
      if (!prev.data || !prev.data.input) {
        setMsg("There is no earlier balance for this line.");
        return;
      }
      const out = reuseStations(prev.data.input.stations || [], input);
      setMode(prev.data.input.mode || "flow");
      touch(out.stations);
      setNotes(["Started from the balance of " + fmtDay(prev.day) + "." + (out.dropped.length ? " " + out.dropped.length + " operator(s) are not present today and were taken off." : "")]);
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const save = async () => {
    if (!result) return;
    setErr("");
    try {
      const doc: SavedBalance = {
        input: { mode, stations, qty: input.qty, changeoverMin: input.changeoverMin, hoursPerDay: input.hoursPerDay, stageCount: input.stageCount, targetPerHour: num(target) > 0 ? num(target) : undefined },
        result,
        garment: { id: garmentId, name: refGarment ? refGarment.name : "" },
        orderNo: props.orderNo,
        savedAt: new Date().toISOString(),
      };
      await api("/ext/balance", { method: "PUT", body: JSON.stringify({ date, lineId, data: doc }) });
      setSavedAt(doc.savedAt || "");
      setDirty(false);
      setMsg("Balance saved. Balanced target " + result.balancedTarget + " per hour.");
      if (props.onSaved) props.onSaved(result);
    } catch (e: any) {
      setErr(e.message);
    }
  };

  if (!loaded) return <div className="p-4 text-sm text-gray-500">{err || "Loading balance..."}</div>;

  const lineName = cfg ? (cfg.lines.find((l) => l.id === lineId) || { name: lineId }).name : lineId;
  const bn = result ? result.stations.find((s) => s.id === result.bottleneckId) : undefined;
  const machineName = (id: string) => (ref.machineTypes.find((m) => m.id === id) || { name: id || "No machine type" }).name;
  const opById = (id: string) => built.ops.find((o) => o.operationId === id);
  const unavailable = att ? att.operators.filter((o) => o.homeLineId === lineId && WORKING.indexOf(o.status) < 0) : [];
  const short_ = result ? result.machines.filter((m) => m.short > 0) : [];

  const stageNos = result ? Array.from(new Set(result.stations.map((s) => s.stage))).sort((a, b) => a - b) : [];
  const chartData = (stage?: number) =>
    (result ? result.stations : [])
      .filter((s) => stage === undefined || s.stage === stage)
      .map((s) => ({ name: short(s.name), capacity: r1(s.capacity), bottleneck: s.id === (result ? result.bottleneckId : "") }));
  const tgt = input.targetPerHour || 0;

  const empty =
    built.ops.length === 0 ? (
      <div className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
        Balance needs a time study. {refGarment ? "" : "Pick the garment first. "}Go to <Link href="/takt" className="underline">Takt times</Link>, time each operation and link it to the operations library.
        {built.skipped.length > 0 ? <div className="mt-1 text-xs">Not linked or without a time: {built.skipped.join(", ")}.</div> : null}
      </div>
    ) : operators.length === 0 ? (
      <div className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
        Nobody is on {lineName} yet. Do the Roll call, then share people out in Factory balance (or add someone in the Who is on this line step).
      </div>
    ) : null;

  return (
    <div>
      <style>{printCss}</style>
      <div className="bal-screen">
        {err && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}
        {msg && <div className="mb-3 rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">{msg}</div>}

        <div className="mb-3 flex flex-wrap items-end gap-x-6 gap-y-2 rounded border border-gray-200 bg-white p-3 text-sm">
          <div><div className="text-xs text-gray-500">Line</div><b>{lineName}</b></div>
          <div><div className="text-xs text-gray-500">Date</div><b>{fmtDay(date)}</b></div>
          <div><div className="text-xs text-gray-500">Garment</div><b>{refGarment ? refGarment.name : "Not set"}</b></div>
          <div><div className="text-xs text-gray-500">SMV (minutes per garment)</div><b>{smvTotal > 0 ? (Math.round(smvTotal * 100) / 100).toFixed(2) : "--"}</b></div>
          <div><div className="text-xs text-gray-500">Operators on this line</div><b>{operators.length}</b></div>
          {props.orderNo ? <div><div className="text-xs text-gray-500">Order</div><b>{props.orderNo}</b></div> : null}
          <div className="ml-auto inline-flex overflow-hidden rounded border border-gray-300">
            {(["flow", "stages"] as const).map((m) => (
              <button key={m} className={"px-3 py-1.5 text-sm " + (mode === m ? "text-white" : "bg-white hover:bg-gray-50")} style={mode === m ? { background: red } : undefined} onClick={() => switchMode(m)}>
                {m === "flow" ? "Flow line" : "Stages"}
              </button>
            ))}
          </div>
        </div>

        <div className="mb-3 flex flex-wrap items-end gap-3 text-xs text-gray-600">
          <label>Target per hour<input className={inp + " w-28"} type="number" placeholder={simpleHourly ? String(simpleHourly) : ""} value={target} onChange={(e) => { setTarget(e.target.value); setDirty(true); }} /></label>
          <label>Allowance %<input className={inp + " w-24 bg-gray-50"} type="number" value={allowance} readOnly title="Set per line in Settings" /></label>
          {mode === "stages" && (
            <>
              <label>Order quantity (units)<input className={inp + " w-32"} type="number" value={qty} onChange={(e) => { setQty(e.target.value); setDirty(true); }} /></label>
              <label>Changeover between stages (minutes)<input className={inp + " w-28"} type="number" value={changeover} onChange={(e) => { setChangeover(e.target.value); setDirty(true); }} /></label>
              <label>Working hours per day<input className={inp + " w-24"} type="number" step="0.5" value={hours} onChange={(e) => { setHours(e.target.value); setDirty(true); }} /></label>
              <label>Number of stages<input className={inp + " w-24"} type="number" placeholder="Auto" value={stageCount} onChange={(e) => setStageCount(e.target.value)} /></label>
            </>
          )}
          <span className="pb-1 text-gray-500">{simpleHourly > 0 ? "Default target is the simple goal: " + operators.length + " operators x 60 x " + eff + "% / " + (Math.round(smvTotal * 100) / 100) + " SMV." : ""}</span>
        </div>

        {empty}

        {result && !empty && (
          <>
            <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
              <Tile
                label={mode === "flow" ? "Output per hour" : "Effective output per hour"}
                value={result.complete ? String(r1(result.outputPerHour)) : "0"}
                sub={result.complete ? (tgt > 0 ? "Target " + tgt : undefined) : "Some stations have nobody on them"}
                colour={result.complete && tgt > 0 && result.outputPerHour < tgt ? "#d97706" : undefined}
              />
              <Tile label="Balance efficiency" value={Math.round(result.balanceEfficiency * 100) + "%"} sub={mode === "flow" ? "SMV x output / (placed x 60)" : "Earned hours / paid hours"} colour={result.balanceEfficiency >= 0.85 ? "#15803d" : result.balanceEfficiency < 0.6 ? "#b91c1c" : "#d97706"} />
              <Tile label={mode === "flow" ? "Bottleneck" : "Slowest stage setter"} value={bn ? short(bn.name, 26) : "--"} sub={bn ? r1(bn.capacity) + " units per hour" : undefined} colour={red} />
              <Tile label="Operators spare" value={String(result.operatorsSpare)} sub={result.operatorsPlaced + " placed of " + result.operatorsAvailable} />
              <Tile label="Balanced target" value={result.balancedTarget + " per hour"} sub={"After " + allowance + "% allowance"} />
              {mode === "stages" ? (
                <Tile label="Order time" value={result.complete ? Math.floor(result.totalHours) + " h " + Math.round((result.totalHours % 1) * 60) + " min" : "--"} sub={result.days !== null ? r1(result.days) + " working days" : "Enter the order quantity"} />
              ) : (
                <Tile label="Machines short" value={result.machines.length === 0 || !input.machinesAvailable ? "--" : String(short_.reduce((a, m) => a + m.short, 0))} sub={!input.machinesAvailable ? "Set machine counts on the line in Settings" : short_.map((m) => machineName(m.machineTypeId) + " " + m.short).join(", ") || "None short"} colour={short_.length ? "#b91c1c" : undefined} />
              )}
            </div>

            <div className="mb-3 flex flex-wrap gap-2">
              <button className={btn} style={{ background: red, color: "#fff", borderColor: red }} onClick={() => doAuto()}>Auto-balance</button>
              <button className={btn} onClick={reset}>Reset</button>
              <button className={btn} onClick={fromYesterday}>Start from yesterday's balance</button>
              <button className={btn} onClick={save}>{dirty ? "Save balance" : "Saved"}</button>
              <button className={btn} onClick={() => window.print()}>Print</button>
              {savedAt ? <span className="self-center text-xs text-gray-500">Saved {new Date(savedAt).toLocaleString("en-ZA")}</span> : <span className="self-center text-xs text-amber-700">Not saved yet</span>}
            </div>

            {notes.length > 0 && (
              <div className="mb-3 rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
                {notes.map((n, i) => <div key={i}>{n}</div>)}
                {offerStages && mode === "flow" ? <button className="mt-1 rounded border border-amber-400 bg-white px-2 py-0.5" onClick={() => switchMode("stages")}>Switch to Stages</button> : null}
              </div>
            )}

            {mode === "flow" ? (
              <div className="mb-3 rounded border border-gray-200 bg-white p-3">
                <div className="mb-1 text-sm font-semibold">Capacity of each station (units per hour)</div>
                <StationChart data={chartData()} target={tgt} output={result.complete ? result.outputPerHour : 0} />
              </div>
            ) : (
              stageNos.map((no) => {
                const st = result.stages.find((x) => x.stage === no);
                const loads = result.operators.filter((o) => o.loadByStage[no] !== undefined).map((o) => ({ name: o.name, load: Math.round(o.loadByStage[no] * 1000) / 1000 }));
                return (
                  <div key={no} className="mb-3 rounded border border-gray-200 bg-white p-3">
                    <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2 text-sm">
                      <span className="font-semibold">Stage {no}</span>
                      {st ? <span className="text-xs text-gray-600">Work {Math.round(st.workContent * 100) / 100} min per unit, {st.operatorsActive} operators, pitch {Math.round(st.pitch * 100) / 100}, stage pace {r1(st.pace)} per hour, balance {Math.round(st.balanceEfficiency * 100)}%, {r1(st.sewingHours)} h sewing{no !== stageNos[0] ? " + " + r1(st.changeoverHours * 60) + " min changeover" : ""}</span> : null}
                    </div>
                    <div className="grid gap-3 lg:grid-cols-2">
                      <StationChart data={chartData(no)} target={0} output={st && st.pace > 0 ? st.pace : 0} outputLabel="Stage pace" height={260} />
                      <div>
                        <div className="mb-1 text-xs text-gray-500">Operator load in this stage (minutes per unit). Red is above the pitch.</div>
                        {st ? <LoadChart data={loads} pitch={st.pitch} /> : null}
                      </div>
                    </div>
                  </div>
                );
              })
            )}

            <div className="mb-3 grid gap-3 lg:grid-cols-[1fr_240px]">
              <div className="overflow-x-auto rounded border border-gray-200 bg-white">
                <table className="w-full min-w-[820px] text-sm">
                  <thead>
                    <tr className="bg-gray-50 text-left text-xs text-gray-500">
                      <th className="px-2 py-1">{mode === "stages" ? "Stage" : "Seq"}</th>
                      <th>Operations</th>
                      <th>Machine</th>
                      <th>SMV</th>
                      <th>Needed</th>
                      <th>Operators placed</th>
                      <th>Per hour</th>
                      <th>Load</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.stations.map((se, idx) => {
                      const st = stations.find((x) => x.id === se.id)!;
                      const isBn = se.id === result.bottleneckId;
                      const machines = Array.from(new Set(se.opIds.map((id) => machineName((opById(id) || { machineTypeId: "" }).machineTypeId))));
                      const cands = free
                        .map((o) => ({ o, lv: Math.min(...se.opIds.map((id) => o.skills[id] || 0)) }))
                        .sort((a, b) => b.lv - a.lv || a.o.name.localeCompare(b.o.name));
                      return (
                        <tr key={se.id} className="border-t border-gray-100 align-top" style={isBn ? { background: "rgba(0,102,0,0.06)" } : undefined}>
                          <td className="px-2 py-1.5 text-gray-600">
                            {mode === "stages" ? (
                              <input className="h-7 w-12 rounded border border-gray-300 px-1 text-sm" type="number" min={1} value={se.stage} onChange={(e) => setStage(se.id, parseInt(e.target.value, 10))} />
                            ) : (
                              idx + 1
                            )}
                          </td>
                          <td className="py-1.5 font-medium" style={isBn ? { color: red } : undefined}>{se.name}{isBn ? <span className="ml-1 text-xs">(bottleneck)</span> : null}</td>
                          <td className="py-1.5 text-xs text-gray-600">{machines.join(", ")}</td>
                          <td className="py-1.5">{Math.round(se.smv * 100) / 100}</td>
                          <td className="py-1.5">{r1(se.requiredOperators)}</td>
                          <td className="py-1.5">
                            <div className="flex flex-wrap items-center gap-1">
                              {se.operators.map((m) => (
                                <span key={m.id} className="inline-flex items-center gap-1 rounded-full border border-gray-300 bg-white py-0.5 pl-1.5 pr-0.5 text-xs">
                                  <SkillCircle level={m.level} size={14} />
                                  {m.name}
                                  {st.lockedOperatorIds && st.lockedOperatorIds.indexOf(m.id) >= 0 ? <span title="Placement locked"><Lock className="inline h-3.5 w-3.5" strokeWidth={1.75} aria-hidden /></span> : null}
                                  <select className="w-5 cursor-pointer appearance-none bg-transparent text-center text-gray-500" value="" title={"Move or remove " + m.name} onChange={(e) => { const v = e.target.value; if (v === "__remove") moveOp(m.id, se.id, null); else if (v === "__lock") touch(stations.map((x) => (x.id === se.id ? { ...x, lockedOperatorIds: (x.lockedOperatorIds || []).indexOf(m.id) >= 0 ? (x.lockedOperatorIds || []).filter((i) => i !== m.id) : (x.lockedOperatorIds || []).concat(m.id) } : x))); else if (v) moveOp(m.id, se.id, v); }}>
                                    <option value="">▾</option>
                                    <option disabled>Move to...</option>
                                    {result.stations.filter((x) => x.id !== se.id).map((x) => <option key={x.id} value={x.id}>{short(x.name, 34)}</option>)}
                                    <option value="__lock">Lock or unlock placement</option>
                                    <option value="__remove">Take off the line</option>
                                  </select>
                                </span>
                              ))}
                              {se.operators.length === 0 && <span className="text-xs text-red-700">Nobody placed</span>}
                              {cands.length > 0 && (
                                <select className="h-7 rounded border border-dashed border-gray-300 bg-white px-1 text-xs text-gray-600" value="" onChange={(e) => e.target.value && moveOp(e.target.value, null, se.id)}>
                                  <option value="">+ Add operator</option>
                                  {cands.map((c) => <option key={c.o.id} value={c.o.id}>{c.o.name + " (level " + c.lv + ")"}</option>)}
                                </select>
                              )}
                            </div>
                          </td>
                          <td className="py-1.5 font-medium">{r1(se.capacity)}</td>
                          <td className="py-1.5" style={se.loadPct !== null && se.loadPct > 100 ? { color: "#b91c1c" } : undefined}>{se.loadPct === null ? "--" : Math.round(se.loadPct) + "%"}</td>
                          <td className="py-1.5 pr-2 text-right">
                            <button className="text-xs underline" onClick={() => toggleLock(se.id)}>{se.locked ? "Unlock" : "Lock"}</button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="space-y-3">
                <div className="rounded border border-gray-200 bg-white p-3">
                  <div className="mb-1 text-sm font-semibold">Free operators ({free.length})</div>
                  {free.length === 0 && <div className="text-xs text-gray-500">Everyone present is placed.</div>}
                  <div className="space-y-1">
                    {free.map((o) => {
                      const top = built.ops.filter((x) => (o.skills[x.operationId] || 0) >= 3).sort((a, b) => (o.skills[b.operationId] || 0) - (o.skills[a.operationId] || 0)).slice(0, 3);
                      return (
                        <div key={o.id} className="text-xs">
                          <b>{o.name}</b>
                          <div className="text-gray-500">{top.length ? top.map((x) => x.name).join(", ") : "No skill at level 3 or more here"}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
                {unavailable.length > 0 && (
                  <div className="rounded border border-gray-200 bg-gray-50 p-3">
                    <div className="mb-1 text-sm font-semibold text-gray-500">Not on the line today</div>
                    {unavailable.map((o) => (
                      <div key={o.id} className="text-xs text-gray-400">{o.name} ({STATUS_LABEL[o.status] || o.status})</div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="mb-3 rounded border border-gray-200 bg-white p-3">
              <div className="mb-1 text-sm font-semibold">Suggestions</div>
              {moves.length === 0 ? (
                <div className="text-xs text-gray-500">{result.complete ? "No single move lifts the output. Use Auto-balance to start again, or move people by hand." : "Place an operator on every station first."}</div>
              ) : (
                <div className="space-y-1">
                  {moves.map((m, i) => (
                    <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
                      <span>{m.text}</span>
                      <button className="rounded px-2 py-0.5 text-xs text-white" style={{ background: red }} onClick={() => touch(applyMove(input, m).stations)}>Apply</button>
                    </div>
                  ))}
                </div>
              )}
              {result.warnings.filter((w) => w.kind !== "empty").slice(0, 6).map((w, i) => (
                <div key={i} className="mt-1 text-xs text-amber-800">{w.text}</div>
              ))}
            </div>
          </>
        )}
      </div>

      {result && !empty && (
        <div className="bal-print" style={{ fontFamily: "sans-serif", color: "#111" }}>
          <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "3px solid #006600", paddingBottom: 4, marginBottom: 8 }}>
            <div style={{ fontSize: 18, fontWeight: 700, color: red }}>Line balance: {lineName}</div>
            <div style={{ fontSize: 11 }}>{fmtDay(date)} | {refGarment ? refGarment.name : ""} | SMV {Math.round(smvTotal * 100) / 100} | {props.orderNo ? "Order " + props.orderNo + " | " : ""}{mode === "flow" ? "Flow line" : "Stages"}</div>
          </div>
          <div style={{ display: "flex", gap: 24, fontSize: 12, marginBottom: 6 }}>
            <span>Output <b>{r1(result.outputPerHour)}</b> per hour</span>
            <span>Target <b>{tgt}</b> per hour</span>
            <span>Balanced target <b>{result.balancedTarget}</b> per hour</span>
            <span>Efficiency <b>{Math.round(result.balanceEfficiency * 100)}%</b></span>
            <span>Operators <b>{result.operatorsPlaced}</b> placed, {result.operatorsSpare} spare</span>
            {bn ? <span>Bottleneck <b>{bn.name}</b></span> : null}
          </div>
          {mode === "flow" ? <StationChart data={chartData()} target={tgt} output={result.complete ? result.outputPerHour : 0} width={1040} height={250} showTip={false} /> : null}
          <table style={{ width: "100%", fontSize: 11, borderCollapse: "collapse", marginTop: 6 }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #999" }}>
                <th>{mode === "stages" ? "Stage" : "Seq"}</th><th>Operations</th><th>SMV</th><th>Operators</th><th>Per hour</th>
              </tr>
            </thead>
            <tbody>
              {result.stations.map((se, i) => (
                <tr key={se.id} style={{ borderBottom: "1px solid #ddd", fontWeight: se.id === result.bottleneckId ? 700 : 400 }}>
                  <td>{mode === "stages" ? se.stage : i + 1}</td>
                  <td>{se.name}</td>
                  <td>{Math.round(se.smv * 100) / 100}</td>
                  <td>{se.operators.map((m) => m.name + " (L" + m.level + ")").join(", ") || "-"}</td>
                  <td>{r1(se.capacity)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {free.length > 0 ? <div style={{ fontSize: 11, marginTop: 6 }}>Free: {free.map((o) => o.name).join(", ")}</div> : null}
          {unavailable.length > 0 ? <div style={{ fontSize: 11, color: "#555" }}>Not on the line today: {unavailable.map((o) => o.name + " (" + (STATUS_LABEL[o.status] || o.status) + ")").join(", ")}</div> : null}
        </div>
      )}
    </div>
  );
}
