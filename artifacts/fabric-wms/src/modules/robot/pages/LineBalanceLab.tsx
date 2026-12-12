import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import type { Config } from "../lib/calc";
import { autoBalance, evaluate, operatorLevel, operatorSpeed, placedIds, withOperatorMoved, type BalanceInput, type BalOp, type BalOperator, type Station } from "../lib/balance";
import { buildOps, speedsFrom, taktOpsFor, type TaktDoc } from "../lib/balanceData";
import { STANDARD_SPEEDS, pickBest, scaleToSmv } from "../lib/balanceLab";
import { LoadChart, StationChart } from "../components/BalancePanel";
import { SimpleBalance } from "../components/SimpleBalance";
import { SeatingPlan } from "../components/SeatingPlan";
import { emptyRef, fetchRef, type RefData } from "@/lib/ref";

// Line balance practice tool. It reads the live garments, operation times, operators and skills, but it is not tied to an order, a line or a day and it
// never saves anything to the factory: everything here is for trying balances out, for training and for comparing options. The only thing kept is a
// scenario saved on this device, if someone presses Save scenario.
const red = "#8c1a1a";
const btn = "rounded border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-40";
const primary = "rounded px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40";
const inp = "h-8 rounded border border-gray-300 bg-white px-2 text-sm";
const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;
const STORE = "bma-line-lab";
const LEVEL_COLOUR = ["bg-gray-200 text-gray-800", "bg-red-100 text-red-800", "bg-amber-100 text-amber-800", "bg-green-100 text-green-800", "bg-green-200 text-green-900"];

type Scenario = { name: string; garmentId: string; ops: BalOp[]; team: string[]; stations: Station[]; hours: string; allowance: string; target: string; mode?: "flow" | "stages"; qty?: string; changeover?: string };
const loadScenarios = (): Scenario[] => { try { const v = JSON.parse(window.localStorage.getItem(STORE) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
const saveScenarios = (s: Scenario[]) => { try { window.localStorage.setItem(STORE, JSON.stringify(s.slice(0, 20))); } catch { /* storage can be blocked */ } };

export default function LineBalanceLab() {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [ref, setRef] = useState<RefData>(emptyRef());
  const [takt, setTakt] = useState<TaktDoc>({ garments: {} });
  const [err, setErr] = useState("");
  const [garmentId, setGarmentId] = useState("");
  const [ops, setOps] = useState<BalOp[]>([]);
  const [team, setTeam] = useState<string[]>([]);
  const [stations, setStations] = useState<Station[]>([]);
  const [smvText, setSmvText] = useState("");
  const [hours, setHours] = useState("8");
  const [allowance, setAllowance] = useState("10");
  const [target, setTarget] = useState("");
  const [bestN, setBestN] = useState("10");
  const [mode, setMode] = useState<"flow" | "stages">("flow");
  const [qty, setQty] = useState("500");
  const [changeover, setChangeover] = useState("20");
  const [offerStages, setOfferStages] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  const [addOp, setAddOp] = useState("");
  const [scenarios, setScenarios] = useState<Scenario[]>(loadScenarios);
  const [scenarioName, setScenarioName] = useState("");

  useEffect(() => {
    Promise.all([api<Config>("/config"), api<TaktDoc>("/takt"), fetchRef().catch(() => emptyRef())])
      .then(([c, t, r]) => { setCfg(c); if (c && c.targetBasis === "skills") setUseSkills(true); setTakt({ garments: (t && t.garments) || {} }); setRef(r); })
      .catch((e) => setErr(e.message));
  }, []);

  const realSpeeds = useMemo(() => speedsFrom(ref), [ref]);
  // Skill levels on: each person works at the speed their level gives (the realistic view). Off: everybody works at the time study speed, so the line is
  // the same whoever is on it (the OEE base). The two views are always shown side by side below; this chooses which one the chart and the target follow.
  // It starts from the factory setting (Settings, Production robot): standard speed unless the factory chose skill levels.
  const [useSkills, setUseSkills] = useState(false);
  const [labMode, setLabMode] = useState<"simple" | "advanced">("simple");
  const adv = labMode === "advanced";
  const speeds = useSkills ? realSpeeds : STANDARD_SPEEDS;
  const [baseName, setBaseName] = useState("");
  const pool: BalOperator[] = useMemo(
    () => ref.operators.filter((o) => o.active !== false).map((o) => ({ id: o.id, name: o.name, skills: ref.skills.levels[o.id] || {}, homeLineId: o.homeLineId })).sort((a, b) => a.name.localeCompare(b.name)),
    [ref],
  );
  const operators = useMemo(() => pool.filter((p) => team.indexOf(p.id) >= 0), [pool, team]);
  const garment = ref.garments.find((g) => g.id === garmentId);
  const smvTotal = ops.reduce((a, o) => a + o.smv, 0);
  const noStudy = useMemo(() => (cfg ? ref.garments.filter((g) => buildOps(taktOpsFor(cfg, takt, g), ref).ops.length === 0).map((g) => g.name) : []), [cfg, takt, ref]);
  const opName = (id: string) => (ops.find((o) => o.operationId === id) || { name: id }).name;
  const machineName = (id: string) => (ref.machineTypes.find((m) => m.id === id) || { name: id ? id : "No machine type" }).name;
  const simple = smvTotal > 0 && operators.length > 0 ? Math.round((operators.length * 60 * 0.65) / smvTotal) : 0;

  const input: BalanceInput = useMemo(
    () => ({ mode, ops, operators, stations, speeds, allowancePct: Number(allowance) >= 0 ? Number(allowance) : 10, targetPerHour: Number(target) > 0 ? Number(target) : simple > 0 ? simple : undefined, hoursPerDay: Number(hours) > 0 ? Number(hours) : 8, qty: Number(qty) > 0 ? Number(qty) : undefined, changeoverMin: Number(changeover) >= 0 ? Number(changeover) : 20 }),
    [mode, ops, operators, stations, speeds, allowance, target, simple, hours, qty, changeover],
  );
  const result = useMemo(() => (stations.length > 0 && ops.length > 0 ? evaluate(input) : null), [input, stations.length, ops.length]);
  // The same people on the same operations, both ways.
  const resSkills = useMemo(() => (stations.length > 0 && ops.length > 0 ? evaluate({ ...input, speeds: realSpeeds }) : null), [input, realSpeeds, stations.length, ops.length]);
  const resStd = useMemo(() => (stations.length > 0 && ops.length > 0 ? evaluate({ ...input, speeds: STANDARD_SPEEDS }) : null), [input, stations.length, ops.length]);
  // A saved scenario put beside the balance on screen now (the current state against the best, or last week against this week).
  const baseScenario = scenarios.find((x) => x.name === baseName);
  const baseResult = useMemo(() => {
    if (!baseScenario || !baseScenario.ops.length || !baseScenario.stations.length) return null;
    return evaluate({
      mode: baseScenario.mode || "flow", ops: baseScenario.ops, operators: pool.filter((p) => baseScenario.team.indexOf(p.id) >= 0), stations: baseScenario.stations, speeds,
      allowancePct: Number(baseScenario.allowance) >= 0 ? Number(baseScenario.allowance) : 10, targetPerHour: Number(baseScenario.target) > 0 ? Number(baseScenario.target) : undefined,
      hoursPerDay: Number(baseScenario.hours) > 0 ? Number(baseScenario.hours) : 8, qty: Number(baseScenario.qty) > 0 ? Number(baseScenario.qty) : undefined, changeoverMin: Number(baseScenario.changeover) >= 0 ? Number(baseScenario.changeover) : 20,
    });
  }, [baseScenario, pool, speeds]);

  // Any change to the operations or to who is in the team is balanced again straight away. Hand moves after that are kept until the next such change.
  const rebalance = (nextOps: BalOp[], nextTeam: string[], tgt?: string, m: "flow" | "stages" = mode, sp: Record<number, number> = speeds) => {
    const t = pool.filter((p) => nextTeam.indexOf(p.id) >= 0);
    if (!nextOps.length || !t.length) { setStations([]); setNotes([]); return; }
    const sm = nextOps.reduce((a, o) => a + o.smv, 0);
    const want = Number(tgt ?? target) > 0 ? Number(tgt ?? target) : Math.round((t.length * 60 * 0.65) / sm);
    const out = autoBalance({ mode: m, ops: nextOps, operators: t, stations: [], speeds: sp, allowancePct: Number(allowance) >= 0 ? Number(allowance) : 10, targetPerHour: want > 0 ? want : undefined, qty: Number(qty) > 0 ? Number(qty) : undefined, changeoverMin: Number(changeover) >= 0 ? Number(changeover) : 20, hoursPerDay: Number(hours) > 0 ? Number(hours) : 8 }, want > 0 ? want : undefined);
    setStations(out.stations);
    setNotes(out.warnings);
    setOfferStages(out.suggestStages && m === "flow");
  };
  const changeOps = (next: BalOp[]) => { setOps(next); rebalance(next, team); };
  const changeTeam = (next: string[]) => { setTeam(next); rebalance(ops, next); };

  const chooseGarment = (id: string) => {
    setGarmentId(id);
    const g = ref.garments.find((x) => x.id === id);
    const next = g && cfg ? buildOps(taktOpsFor(cfg, takt, g), ref).ops : [];
    setOps(next);
    setSmvText("");
    rebalance(next, team);
  };
  const applySmv = () => { const n = Number(smvText); if (n > 0) changeOps(scaleToSmv(ops, n)); };
  const editSmv = (id: string, seconds: number) => { if (seconds > 0) changeOps(ops.map((o) => (o.operationId === id ? { ...o, smv: seconds / 60 } : o))); };
  const libraryLeft = ref.operations.filter((o) => ops.every((x) => x.operationId !== o.id));
  const addLibraryOp = () => {
    const lib = ref.operations.find((o) => o.id === addOp);
    if (!lib) return;
    changeOps([...ops, { operationId: lib.id, name: lib.name, machineTypeId: lib.machineTypeId || "", smv: 0.5, seq: ops.length + 1 }]);
    setAddOp("");
  };
  const toggle = (id: string) => changeTeam(team.indexOf(id) >= 0 ? team.filter((x) => x !== id) : [...team, id]);
  const best = () => {
    const n = Math.max(1, Number(bestN) || 1);
    // The best people are the most skilled, whichever view is chosen.
    const ids = pickBest(ops, pool, n, realSpeeds);
    changeTeam(ids);
  };
  const auto = () => rebalance(ops, team);
  const switchMode = (m: "flow" | "stages") => { if (m === mode) return; setMode(m); rebalance(ops, team, undefined, m); };

  // People on a station: add one (the pool person is also added to the team) or take one off.
  const addTo = (stationId: string, personId: string) => {
    if (!personId) return;
    const nextTeam = team.indexOf(personId) >= 0 ? team : [...team, personId];
    const t = pool.filter((p) => nextTeam.indexOf(p.id) >= 0);
    const from = stations.find((s) => s.operatorIds.indexOf(personId) >= 0);
    setTeam(nextTeam);
    setStations(withOperatorMoved({ ...input, operators: t }, personId, from ? from.id : null, stationId).stations);
  };
  const takeOff = (stationId: string, personId: string) => setStations(withOperatorMoved(input, personId, stationId, null).stations);

  const saveScenario = () => {
    const name = scenarioName.trim() || (garment ? garment.name : "Scenario") + " " + new Date().toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" });
    const next = [{ name, garmentId, ops, team, stations, hours, allowance, target, mode, qty, changeover }, ...scenarios.filter((s) => s.name !== name)];
    setScenarios(next); saveScenarios(next); setScenarioName("");
  };
  const openScenario = (s: Scenario) => { setGarmentId(s.garmentId); setOps(s.ops); setTeam(s.team); setStations(s.stations); setHours(s.hours); setAllowance(s.allowance); setTarget(s.target); setMode(s.mode || "flow"); setQty(s.qty || "500"); setChangeover(s.changeover || "20"); setNotes([]); };
  const removeScenario = (name: string) => { const next = scenarios.filter((s) => s.name !== name); setScenarios(next); saveScenarios(next); };

  if (!cfg) return <div className="p-6 text-sm text-gray-500">{err || "Loading..."}</div>;

  const placed = placedIds(stations);
  const spare = operators.filter((o) => !placed.has(o.id));
  const bottleneck = result ? result.stations.find((s) => s.id === result.bottleneckId) : undefined;
  const chart = result ? result.stations.map((s) => ({ name: s.name.length > 22 ? s.name.slice(0, 21) + "…" : s.name, capacity: r1(s.capacity), bottleneck: s.id === result.bottleneckId })) : [];
  const candidatesFor = (s: Station) => {
    const stationOps = s.opIds.map((id) => ops.find((o) => o.operationId === id)).filter(Boolean) as BalOp[];
    return pool
      .filter((p) => s.operatorIds.indexOf(p.id) < 0 && stationOps.length > 0 && stationOps.every((o) => operatorSpeed(o, p, speeds) > 0))
      .sort((a, b) => stationOps.reduce((x, o) => x + operatorSpeed(o, b, speeds), 0) - stationOps.reduce((x, o) => x + operatorSpeed(o, a, speeds), 0));
  };

  return (
    <div className="max-w-7xl space-y-4 p-4 md:p-6" data-testid="line-balance-lab">
      <div>
        <h1 className="text-xl font-semibold">Line balance</h1>
        <p className="mt-1 max-w-3xl text-sm text-gray-600">
          A place to try line balances out. It uses the real garments, operation times, operators and skills, but it is not tied to an order, a line or a day, and nothing here changes the board or today's plan.
          Pick a garment, pick the people (or let it pick the best), then move people between operations to see what that does to the output.
        </p>
      </div>
      {err && <div className="rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}
      <div className="inline-flex overflow-hidden rounded border border-gray-300" data-testid="lab-level" title="Simple: say how many people on each operation. Advanced: named people, skill levels, best people.">
        {([["simple", "Simple: people per operation"], ["advanced", "Advanced: named people and skills"]] as const).map(([k, label]) => (
          <button key={k} className={"px-3 py-1.5 text-sm " + (labMode === k ? "text-white" : "bg-white text-gray-800 hover:bg-gray-50")} style={labMode === k ? { background: red } : undefined} onClick={() => setLabMode(k)} data-testid={"lab-level-" + k}>{label}</button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-3 rounded border border-gray-200 bg-white p-3">
          <div className="text-sm font-semibold">1. The garment</div>
          <div className="flex flex-wrap items-end gap-3 text-xs text-gray-600">
            <label>Garment
              <select className={inp + " block w-56"} value={garmentId} onChange={(e) => chooseGarment(e.target.value)} data-testid="lab-garment">
                <option value="">Choose a garment</option>
                {ref.garments.map((g) => <option key={g.id} value={g.id}>{g.name}{noStudy.indexOf(g.name) >= 0 ? " (no operations yet)" : ""}</option>)}
              </select>
            </label>
            <label>Type the SMV (minutes)
              <span className="flex gap-1"><input className={inp + " w-24"} type="number" step="0.01" min="0" value={smvText} placeholder={smvTotal ? String(r2(smvTotal)) : ""} onChange={(e) => setSmvText(e.target.value)} data-testid="lab-smv" /><button className={btn} onClick={applySmv} disabled={!(Number(smvText) > 0) || !ops.length}>Apply</button></span>
            </label>
            <div><div>SMV now</div><b className="text-sm text-gray-900">{smvTotal ? r2(smvTotal).toFixed(2) : "--"}</b></div>
          </div>
          {garmentId && ops.length === 0 && (
            <div className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
              {garment ? garment.name : "This garment"} has no operation breakdown yet. Add operations below to build one, or ask an administrator to add the starting breakdowns (Settings, Load data, Benchmark time study).
            </div>
          )}
          {noStudy.length > 0 && <div className="text-xs text-gray-500">Garments with no operation breakdown yet: {noStudy.join(", ")}.</div>}

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-gray-500"><th className="py-1 pr-2">#</th><th className="pr-2">Operation</th><th className="pr-2">Machine</th><th className="pr-2 text-right">Seconds</th><th /></tr></thead>
              <tbody>
                {ops.map((o, i) => (
                  <tr key={o.operationId} className="border-t border-gray-100">
                    <td className="py-1 pr-2 text-gray-500">{i + 1}</td>
                    <td className="pr-2">{o.name}</td>
                    <td className="pr-2 text-xs text-gray-600">{machineName(o.machineTypeId)}</td>
                    <td className="pr-2 text-right"><input className={inp + " w-20 text-right"} type="number" min="1" value={Math.round(o.smv * 60 * 10) / 10} onChange={(e) => editSmv(o.operationId, Number(e.target.value))} /></td>
                    <td><button className="text-gray-400 hover:text-red-700" aria-label={"Remove " + o.name} onClick={() => changeOps(ops.filter((x) => x.operationId !== o.operationId).map((x, k) => ({ ...x, seq: k + 1 })))}>x</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select className={inp + " w-60"} value={addOp} onChange={(e) => setAddOp(e.target.value)}>
              <option value="">Add an operation from the library</option>
              {libraryLeft.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
            <button className={btn} onClick={addLibraryOp} disabled={!addOp}>Add</button>
          </div>
        </div>

        {adv && <div className="space-y-3 rounded border border-gray-200 bg-white p-3">
          <div className="text-sm font-semibold">2. The people ({team.length} chosen of {pool.length})</div>
          <div className="flex flex-wrap items-end gap-2 text-xs text-gray-600">
            <label>How many<input className={inp + " block w-20"} type="number" min="1" value={bestN} onChange={(e) => setBestN(e.target.value)} /></label>
            <button className={primary} style={{ background: red }} onClick={best} disabled={!ops.length} data-testid="lab-best">Pick the best people</button>
            <button className={btn} onClick={() => changeTeam(pool.map((p) => p.id))}>Everyone</button>
            <button className={btn} onClick={() => changeTeam([])}>Nobody</button>
          </div>
          <div className="max-h-72 overflow-y-auto rounded border border-gray-100">
            {pool.length === 0 && <div className="p-3 text-sm text-gray-500">No operators in Settings yet.</div>}
            {pool.map((p) => {
              const known = ops.filter((o) => operatorLevel(o, p) > 0).length;
              return (
                <label key={p.id} className="flex items-center gap-2 border-b border-gray-50 px-2 py-1 text-sm hover:bg-gray-50">
                  <input type="checkbox" checked={team.indexOf(p.id) >= 0} onChange={() => toggle(p.id)} />
                  <span className="flex-1 truncate">{p.name}</span>
                  <span className="text-xs text-gray-500">{ops.length ? known + " of " + ops.length + " operations" : ""}</span>
                </label>
              );
            })}
          </div>
          <div className="text-xs text-gray-500">The skills matrix sets each person's speed on each operation: level 1 works at {speeds[1]}% of standard time, level 2 at {speeds[2]}%, level 3 at {speeds[3]}% and level 4 at {speeds[4]}%. Nobody at level 0 can do an operation.</div>
        </div>}
      </div>
      {/* Stays mounted when Advanced is chosen, so the people typed in Simple mode are still there when switching back. */}
      <div className={adv ? "hidden" : ""}><SimpleBalance key={garmentId} ops={ops} garmentId={garmentId} /></div>
      {adv && <>

      <div className="flex flex-wrap items-end gap-3 rounded border border-gray-200 bg-white p-3 text-xs text-gray-600">
        <label>Hours a day<input className={inp + " block w-20"} type="number" min="1" value={hours} onChange={(e) => setHours(e.target.value)} /></label>
        <label>Allowance %<input className={inp + " block w-20"} type="number" min="0" value={allowance} onChange={(e) => setAllowance(e.target.value)} /></label>
        <label>Target per hour<input className={inp + " block w-24"} type="number" min="0" placeholder={simple ? String(simple) : "auto"} value={target} onChange={(e) => setTarget(e.target.value)} /></label>
        <div className="inline-flex overflow-hidden rounded border border-gray-300" data-testid="lab-mode">
          {(["flow", "stages"] as const).map((m) => (
            <button key={m} className={"px-3 py-1.5 text-sm " + (mode === m ? "text-white" : "bg-white text-gray-800 hover:bg-gray-50")} style={mode === m ? { background: red } : undefined} onClick={() => switchMode(m)}>{m === "flow" ? "Flow line" : "Stages"}</button>
          ))}
        </div>
        {mode === "stages" && (
          <>
            <label>Order quantity<input className={inp + " block w-24"} type="number" min="1" value={qty} onChange={(e) => setQty(e.target.value)} /></label>
            <label>Changeover (min)<input className={inp + " block w-24"} type="number" min="0" value={changeover} onChange={(e) => setChangeover(e.target.value)} /></label>
          </>
        )}
        <div className="inline-flex overflow-hidden rounded border border-gray-300" data-testid="lab-skills" title="Skill levels on: each person works at the speed their level gives. Off: everyone at standard speed (the OEE base).">
          {([[true, "Skill levels on"], [false, "Skill levels off"]] as const).map(([v, label]) => (
            <button key={label} className={"px-3 py-1.5 text-sm " + (useSkills === v ? "text-white" : "bg-white text-gray-800 hover:bg-gray-50")} style={useSkills === v ? { background: red } : undefined}
              onClick={() => { if (useSkills === v) return; setUseSkills(v); rebalance(ops, team, undefined, mode, v ? realSpeeds : STANDARD_SPEEDS); }} data-testid={v ? "lab-skills-on" : "lab-skills-off"}>{label}</button>
          ))}
        </div>
        <button className={primary} style={{ background: red }} onClick={auto} disabled={!ops.length || !team.length} data-testid="lab-auto">Balance automatically</button>
        <span className="ml-auto flex flex-wrap items-end gap-2">
          <input className={inp + " w-40"} placeholder="Scenario name" value={scenarioName} onChange={(e) => setScenarioName(e.target.value)} />
          <button className={btn} onClick={saveScenario} disabled={!stations.length}>Save scenario</button>
          {scenarios.length > 0 && (
            <select className={inp + " w-44"} value="" onChange={(e) => { const s = scenarios.find((x) => x.name === e.target.value); if (s) openScenario(s); }}>
              <option value="">Open a saved scenario</option>
              {scenarios.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
            </select>
          )}
          {scenarios.length > 0 && (
            <select className={inp + " w-48"} value={baseName} onChange={(e) => setBaseName(e.target.value)} data-testid="lab-compare">
              <option value="">Compare with a scenario</option>
              {scenarios.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
            </select>
          )}
        </span>
      </div>
      {scenarios.length > 0 && (
        <div className="flex flex-wrap gap-2 text-xs text-gray-500">
          Saved on this device:
          {scenarios.map((s) => <span key={s.name} className="rounded border border-gray-200 bg-white px-2 py-0.5">{s.name} <button className="ml-1 text-gray-400 hover:text-red-700" aria-label={"Delete " + s.name} onClick={() => removeScenario(s.name)}>x</button></span>)}
        </div>
      )}

      {notes.length > 0 && (
        <div className="rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
          {notes.map((n) => <div key={n}>{n}</div>)}
          {offerStages && mode === "flow" && <button className="mt-1 rounded border border-amber-400 bg-white px-2 py-0.5 text-sm" onClick={() => switchMode("stages")} data-testid="lab-offer-stages">Switch to Stages</button>}
        </div>
      )}

      {!result ? (
        <div className="rounded border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500">Choose a garment and some people to see the balance.</div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5" data-testid="lab-tiles">
            {[
              [mode === "flow" ? "Output an hour" : "Effective output an hour", r1(result.complete ? result.outputPerHour : 0).toString(), result.complete ? (mode === "flow" ? "slowest operation sets the pace" : "whole order, changeovers included") : "cannot run: an operation has nobody"],
              ["Balanced target", String(result.balancedTarget), "after the " + allowance + "% allowance"],
              ["Balance efficiency", Math.round(result.balanceEfficiency * 100) + "%", "how evenly the work is shared"],
              ["People placed", result.operatorsPlaced + " of " + result.operatorsAvailable, spare.length ? spare.length + " not placed" : "everyone placed"],
              mode === "stages"
                ? ["Order time", result.complete ? Math.floor(result.totalHours) + " h " + Math.round((result.totalHours % 1) * 60) + " min" : "-", result.days !== null ? r1(result.days) + " working days" : "enter the quantity"]
                : ["Bottleneck", bottleneck ? bottleneck.name : "-", bottleneck ? r1(bottleneck.capacity) + " an hour" : ""],
            ].map(([k, v, s]) => (
              <div key={k} className="rounded border border-gray-200 bg-white p-3"><div className="text-xs text-gray-500">{k}</div><div className="text-lg font-semibold">{v}</div><div className="text-xs text-gray-500">{s}</div></div>
            ))}
          </div>

          {resStd && resSkills && (
            <div className="rounded border border-gray-200 bg-white p-3" data-testid="lab-both">
              <div className="mb-1 text-sm font-semibold">The same people, two ways</div>
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-gray-500"><th className="py-1 pr-2"></th><th className={"pr-2 text-right " + (!useSkills ? "font-semibold text-gray-900" : "")}>At standard speed (OEE base)</th><th className={"text-right " + (useSkills ? "font-semibold text-gray-900" : "")}>With their skill levels</th></tr></thead>
                <tbody>
                  {([
                    ["Output an hour", (x: typeof resStd) => (x.complete ? r1(x.outputPerHour).toString() : "0")],
                    ["Balanced target", (x: typeof resStd) => String(x.balancedTarget)],
                    ["Balance efficiency", (x: typeof resStd) => Math.round(x.balanceEfficiency * 100) + "%"],
                    ["Held back by", (x: typeof resStd) => { const b = x.stations.find((y) => y.id === x.bottleneckId); return b ? b.name : "-"; }],
                  ] as [string, (x: typeof resStd) => string][]).map(([label, fn]) => (
                    <tr key={label} className="border-t border-gray-100"><td className="py-1 pr-2 text-gray-600">{label}</td><td className="pr-2 text-right" data-testid={"std-" + label}>{fn(resStd)}</td><td className="text-right" data-testid={"skl-" + label}>{fn(resSkills)}</td></tr>
                  ))}
                </tbody>
              </table></div>
              <div className="mt-1 text-xs text-gray-500">The gap is what the skill levels cost this team against the time study. Use Skill levels off to set a target that does not depend on who is on the line, and Skill levels on to see what the team can really do.</div>
            </div>
          )}
          {baseResult && baseScenario && (
            <div className="rounded border border-gray-200 bg-white p-3" data-testid="lab-compare-table">
              <div className="mb-1 text-sm font-semibold">{baseScenario.name} against now</div>
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-gray-500"><th className="py-1 pr-2"></th><th className="pr-2 text-right">{baseScenario.name}</th><th className="pr-2 text-right">Now</th><th className="text-right">Change</th></tr></thead>
                <tbody>
                  {([
                    ["Output an hour", baseResult.complete ? baseResult.outputPerHour : 0, result.complete ? result.outputPerHour : 0, (v: number) => r1(v).toString()],
                    ["Balanced target", baseResult.balancedTarget, result.balancedTarget, (v: number) => String(Math.round(v))],
                    ["Balance efficiency", baseResult.balanceEfficiency * 100, result.balanceEfficiency * 100, (v: number) => Math.round(v) + "%"],
                    ["People placed", baseResult.operatorsPlaced, result.operatorsPlaced, (v: number) => String(v)],
                  ] as [string, number, number, (v: number) => string][]).map(([label, a, b, fmt]) => (
                    <tr key={label} className="border-t border-gray-100"><td className="py-1 pr-2 text-gray-600">{label}</td><td className="pr-2 text-right">{fmt(a)}</td><td className="pr-2 text-right">{fmt(b)}</td><td className={"text-right " + (b > a ? "text-green-700" : b < a ? "text-red-700" : "text-gray-500")}>{b - a > 0 ? "+" : ""}{label === "Balance efficiency" ? Math.round(b - a) + " points" : fmt(b - a)}</td></tr>
                  ))}
                </tbody>
              </table></div>
            </div>
          )}
          {mode === "flow" ? (
            <div className="rounded border border-gray-200 bg-white p-3">
              <div className="mb-1 text-sm font-semibold">Capacity of each operation</div>
              <StationChart data={chart} target={input.targetPerHour || 0} output={result.complete ? result.outputPerHour : 0} height={340} />
              <div className="text-xs text-gray-500">The red bar is the bottleneck. The line output cannot be higher than the lowest bar. Add a person to the red operation, or move one from a tall bar, and watch it change.</div>
            </div>
          ) : (
            Array.from(new Set(result.stations.map((x) => x.stage))).sort((x, y) => x - y).map((no) => {
              const st = result.stages.find((x) => x.stage === no);
              const loads = result.operators.filter((o) => o.loadByStage[no] !== undefined).map((o) => ({ name: o.name, load: Math.round(o.loadByStage[no] * 1000) / 1000 }));
              const bars = result.stations.filter((x) => x.stage === no).map((x) => ({ name: x.name.length > 22 ? x.name.slice(0, 21) + "…" : x.name, capacity: r1(x.capacity), bottleneck: x.id === result.bottleneckId }));
              return (
                <div key={no} className="rounded border border-gray-200 bg-white p-3">
                  <div className="mb-1 text-sm font-semibold">Stage {no}{st ? <span className="ml-2 text-xs font-normal text-gray-600">{r2(st.workContent)} min of work per unit, {st.operatorsActive} people, pace {r1(st.pace)} an hour</span> : null}</div>
                  <div className="grid gap-3 lg:grid-cols-2">
                    <StationChart data={bars} target={0} output={st && st.pace > 0 ? st.pace : 0} outputLabel="Stage pace" height={260} />
                    <div><div className="mb-1 text-xs text-gray-500">Each person's load in this stage (minutes per unit). Red is above the pitch.</div>{st ? <LoadChart data={loads} pitch={st.pitch} /> : null}</div>
                  </div>
                </div>
              );
            })
          )}

          <div className="rounded border border-gray-200 bg-white p-3">
            <div className="mb-2 text-sm font-semibold">Who works each operation</div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-gray-500"><th className="py-1 pr-2">Operation</th><th className="pr-2 text-right">Seconds</th><th className="pr-2 text-right">An hour</th><th className="pr-2">People (level)</th><th>Add a person</th></tr></thead>
                <tbody>
                  {result.stations.map((se) => {
                    const st = stations.find((s) => s.id === se.id)!;
                    const cands = candidatesFor(st);
                    return (
                      <tr key={se.id} className={"border-t border-gray-100 " + (se.id === result.bottleneckId ? "bg-red-50" : "")}>
                        <td className="py-1 pr-2">{se.name}</td>
                        <td className="pr-2 text-right">{Math.round(se.smv * 60)}</td>
                        <td className="pr-2 text-right font-medium">{r1(se.capacity)}</td>
                        <td className="pr-2">
                          <div className="flex flex-wrap gap-1">
                            {se.operators.length === 0 && <span className="text-xs text-red-700">nobody</span>}
                            {se.operators.map((p) => (
                              <span key={p.id} className="inline-flex items-center gap-1 rounded border border-gray-200 bg-white px-1.5 py-0.5 text-xs">
                                <span className={"rounded px-1 " + LEVEL_COLOUR[Math.max(0, Math.min(4, p.level))]}>{p.level}</span>{p.name}
                                <button className="text-gray-400 hover:text-red-700" aria-label={"Take " + p.name + " off"} onClick={() => takeOff(se.id, p.id)}>x</button>
                              </span>
                            ))}
                          </div>
                        </td>
                        <td>
                          <select className={inp + " w-44"} value="" onChange={(e) => addTo(se.id, e.target.value)} data-testid={"lab-add-" + se.id}>
                            <option value="">Add...</option>
                            {cands.slice(0, 40).map((p) => <option key={p.id} value={p.id}>{p.name}{placed.has(p.id) ? " (move)" : team.indexOf(p.id) < 0 ? " (not in team)" : ""}</option>)}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {spare.length > 0 && <div className="mt-2 text-xs text-gray-600">Not placed: {spare.map((p) => p.name).join(", ")}.</div>}
          </div>

          <div className="rounded border border-gray-200 bg-white p-3"><SeatingPlan title="Where they sit" stations={result.stations.filter((x) => x.operators.length > 0).map((x) => ({ name: x.name, people: x.operators.map((p) => p.name) }))} /></div>

          {result.machines.length > 0 && (
            <div className="rounded border border-gray-200 bg-white p-3">
              <div className="mb-1 text-sm font-semibold">Machines this balance needs</div>
              <div className="flex flex-wrap gap-2 text-xs">
                {result.machines.map((m) => <span key={m.machineTypeId} className="rounded border border-gray-200 px-2 py-1">{machineName(m.machineTypeId)}: {m.needed}</span>)}
              </div>
              <div className="mt-1 text-xs text-gray-500">Machines come from the machine type set for each operation in Settings, Operations. Each line's machine count is in Settings, Lines.</div>
            </div>
          )}
          {result.warnings.length > 0 && <div className="rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">{result.warnings.map((w, i) => <div key={i}>{w.text}</div>)}</div>}
        </>
      )}
      </>}
    </div>
  );
}
