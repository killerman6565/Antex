import { useState } from "react";
import type { BalOp } from "../lib/balance";
import { simpleAuto, simpleCapacity, simpleStats } from "../lib/balanceLab";
import { StationChart } from "./BalancePanel";
import { SeatingPlan } from "./SeatingPlan";

const red = "#8c1a1a";
const btn = "rounded border border-gray-300 bg-white px-2 py-1 text-sm hover:bg-gray-50 disabled:opacity-40";
const inp = "h-8 rounded border border-gray-300 bg-white px-2 text-sm";
const r1 = (v: number) => Math.round(v * 10) / 10;
const pct = (v: number) => Math.round(v * 100) + "%";
const STORE = "bma-line-lab-simple";

type Saved = { name: string; garmentId: string; ops: BalOp[]; people: Record<string, number> };
const load = (): Saved[] => { try { const v = JSON.parse(window.localStorage.getItem(STORE) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
const store = (s: Saved[]) => { try { window.localStorage.setItem(STORE, JSON.stringify(s.slice(0, 20))); } catch { /* storage can be blocked */ } };

// Simple balance: say how many people work each operation. The garment time for the operation divided by the people on it gives its pace; the slowest operation
// sets the output. No names, no skill levels, no machines: everyone works at the time study speed. Scenarios are kept on this device only.
// This component stays mounted when the page switches to Advanced, so nothing typed here is lost.
export function SimpleBalance({ ops, garmentId }: { ops: BalOp[]; garmentId: string }) {
  const [people, setPeople] = useState<Record<string, number>>({});
  const [total, setTotal] = useState("");
  const [saved, setSaved] = useState<Saved[]>(load);
  const [name, setName] = useState("");
  const [cmp, setCmp] = useState("");
  const get = (id: string) => people[id] || 0;
  const set = (id: string, n: number) => setPeople({ ...people, [id]: Math.max(0, Math.min(50, Math.round(n * 2) / 2)) });
  if (ops.length === 0) return <div className="rounded border border-gray-200 bg-white p-3 text-sm text-gray-500" data-testid="simple-balance">Choose a garment with an operation breakdown to start.</div>;
  const rows = ops.map((o) => ({ o, secs: o.smv * 60, n: get(o.operationId), cap: simpleCapacity(o.smv * 60, get(o.operationId)) }));
  const missing = rows.filter((r) => r.n === 0);
  const slowest = rows.filter((r) => r.n > 0).sort((a, b) => a.cap - b.cap)[0];
  const now = simpleStats(ops, people);
  const best = now.placed > 0 ? simpleStats(ops, simpleAuto(ops, now.placed)) : null;
  const base = saved.find((s) => s.name === cmp);
  const baseStats = base ? simpleStats(base.ops, base.people) : null;
  const save = () => {
    const n = name.trim();
    if (!n || now.placed === 0) return;
    const next = [{ name: n, garmentId, ops, people }, ...saved.filter((s) => s.name !== n)];
    setSaved(next); store(next); setName("");
  };
  const del = (n: string) => { const next = saved.filter((s) => s.name !== n); setSaved(next); store(next); if (cmp === n) setCmp(""); };
  const tiles: [string, string][] = [
    ["People placed", String(now.placed)],
    ["Output an hour", now.output > 0 ? String(r1(now.output)) : "0"],
    ["Balance efficiency", now.efficiency > 0 ? pct(now.efficiency) : "-"],
    ["Takt (seconds a garment)", now.takt > 0 ? String(r1(now.takt)) : "-"],
    ["Garment time (seconds)", String(r1(now.garmentSecs))],
  ];
  return (
    <div className="space-y-3" data-testid="simple-balance">
      <div className="space-y-2 rounded border border-gray-200 bg-white p-3">
        <div className="text-sm font-semibold">People on each operation</div>
        <div className="text-xs text-gray-500">Each press of plus or minus is half a person, for someone who spends half the day on this operation and half on another (2.5 means two people plus half a day from someone else).</div>
        <div className="flex flex-wrap items-end gap-2 text-xs text-gray-600">
          <label>Total people<input className={inp + " block w-24"} type="number" min="0.5" step="0.5" value={total} onChange={(e) => setTotal(e.target.value)} data-testid="simple-total" /></label>
          <button className={btn} style={{ borderColor: red, color: red }} disabled={!(Number(total) > 0)} onClick={() => setPeople(simpleAuto(ops, Number(total)))} data-testid="simple-auto">Spread them evenly</button>
          <button className={btn} onClick={() => setPeople({})}>Clear</button>
          <span className="ml-auto flex flex-wrap items-end gap-2">
            <input className={inp + " w-40"} placeholder="Scenario name" value={name} onChange={(e) => setName(e.target.value)} data-testid="simple-name" />
            <button className={btn} onClick={save} disabled={!name.trim() || now.placed === 0} data-testid="simple-save">Save scenario</button>
            {saved.length > 0 && (
              <select className={inp + " w-52"} value={cmp} onChange={(e) => setCmp(e.target.value)} data-testid="simple-compare">
                <option value="">Compare with a scenario</option>
                {saved.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
              </select>
            )}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-gray-500"><th className="p-1">Operation</th><th className="p-1 text-right">Seconds</th><th className="p-1 text-center">People</th><th className="p-1 text-right">Seconds each</th><th className="p-1 text-right">Units an hour</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.o.operationId} className={"border-t border-gray-100 " + (slowest && r.o === slowest.o && missing.length === 0 ? "bg-red-50" : "")}>
                  <td className="p-1">{r.o.name}</td>
                  <td className="p-1 text-right">{r1(r.secs)}</td>
                  <td className="whitespace-nowrap p-1 text-center">
                    <button className={btn} onClick={() => set(r.o.operationId, r.n - 0.5)} disabled={r.n === 0} aria-label={"Fewer on " + r.o.name}>-</button>
                    <b className="mx-2 inline-block w-8 text-center" data-testid={"simple-n-" + r.o.operationId}>{r.n}</b>
                    <button className={btn} onClick={() => set(r.o.operationId, r.n + 0.5)} aria-label={"More on " + r.o.name} data-testid={"simple-plus-" + r.o.operationId}>+</button>
                  </td>
                  <td className="p-1 text-right">{r.n ? r1(r.secs / r.n) : "-"}</td>
                  <td className="p-1 text-right" data-testid={"simple-cap-" + r.o.operationId}>{r.n ? r1(r.cap) : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {missing.length > 0 && now.placed > 0 && <div className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">Nobody is on {missing.map((r) => r.o.name).join(", ")} yet, so no garment is finished.</div>}
        {saved.length > 0 && (
          <div className="flex flex-wrap gap-2 text-xs text-gray-500">
            Saved on this device:
            {saved.map((s) => <span key={s.name} className="rounded border border-gray-200 bg-white px-2 py-0.5">{s.name} <button className="ml-1 text-gray-400 hover:text-red-700" onClick={() => del(s.name)} aria-label={"Delete " + s.name}>x</button></span>)}
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2 text-sm md:grid-cols-5" data-testid="simple-tiles">
        {tiles.map(([k, v]) => (
          <div key={k} className="rounded border border-gray-200 bg-white p-2"><div className="text-xs text-gray-500">{k}</div><div className="text-lg font-semibold" data-testid={"simple-tile-" + k}>{v}</div></div>
        ))}
      </div>
      {best && (
        <div className="rounded border border-gray-200 bg-white p-3 text-sm" data-testid="simple-best">
          <div className="mb-1 font-semibold">Balance efficiency: this line against the best spread of the same {now.placed} people</div>
          {now.efficiency > 0 && best.efficiency > 0 && <div className="mb-2 text-sm" data-testid="simple-gap">{now.efficiency >= best.efficiency - 0.0005 ? "This is already as balanced as these people can be." : "Moving people around could lift this line by " + Math.round((best.efficiency - now.efficiency) * 100) + " points of balance efficiency (" + r1(best.output - now.output) + " more garments an hour)."} Press "Spread them evenly" with {now.placed} to see that spread.</div>}
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-gray-500"><th className="py-1"></th><th className="text-right">This line</th><th className="text-right">Best spread</th></tr></thead>
            <tbody>
              <tr className="border-t border-gray-100"><td className="py-1 text-gray-600">Output an hour</td><td className="text-right">{now.output > 0 ? r1(now.output) : 0}</td><td className="text-right" data-testid="best-output">{r1(best.output)}</td></tr>
              <tr className="border-t border-gray-100"><td className="py-1 text-gray-600">Balance efficiency</td><td className="text-right">{now.efficiency > 0 ? pct(now.efficiency) : "-"}</td><td className="text-right" data-testid="best-eff">{best.efficiency > 0 ? pct(best.efficiency) : "-"}</td></tr>
            </tbody>
          </table>
          <div className="mt-1 text-xs text-gray-500">Balance efficiency is worked out the same way as in Advanced mode: the garment's seconds times the output an hour, divided by the people placed times 3600. 100% would mean nobody ever waits for another operation. The number of people is fixed here, so the difference between your allocation and the best spread is purely how well they are shared out. Switch to Advanced to see the same line with named people and skill levels.</div>
        </div>
      )}
      {base && baseStats && (
        <div className="rounded border border-gray-200 bg-white p-3" data-testid="simple-compare-table">
          <div className="mb-1 text-sm font-semibold">{base.name} against now</div>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-gray-500"><th className="py-1 pr-2"></th><th className="pr-2 text-right">{base.name}</th><th className="pr-2 text-right">Now</th><th className="text-right">Change</th></tr></thead>
            <tbody>
              {([
                ["Output an hour", baseStats.output, now.output, (v: number) => String(r1(v))],
                ["Balance efficiency", baseStats.efficiency * 100, now.efficiency * 100, (v: number) => Math.round(v) + "%"],
                ["People placed", baseStats.placed, now.placed, (v: number) => String(v)],
                ["Takt (seconds a garment)", baseStats.takt, now.takt, (v: number) => String(r1(v))],
              ] as [string, number, number, (v: number) => string][]).map(([label, a, b, fmt]) => (
                <tr key={label} className="border-t border-gray-100">
                  <td className="py-1 pr-2 text-gray-600">{label}</td><td className="pr-2 text-right">{fmt(a)}</td><td className="pr-2 text-right">{fmt(b)}</td>
                  <td className={"text-right " + (label.startsWith("Takt") ? (b < a ? "text-green-700" : b > a ? "text-red-700" : "text-gray-500") : b > a ? "text-green-700" : b < a ? "text-red-700" : "text-gray-500")}>{b - a > 0 ? "+" : ""}{label === "Balance efficiency" ? Math.round(b - a) + " points" : fmt(b - a)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {base.garmentId !== garmentId && <div className="mt-1 text-xs text-amber-800">This scenario was saved for a different garment, so the comparison is only a rough guide.</div>}
        </div>
      )}
      <div className="rounded border border-gray-200 bg-white p-3">
        <div className="mb-1 text-sm font-semibold">Capacity of each operation</div>
        <StationChart data={rows.filter((r) => r.n > 0).map((r) => ({ name: r.o.name, capacity: r.cap, bottleneck: !!slowest && r.o === slowest.o }))} target={0} output={now.output} />
      </div>
      <div className="rounded border border-gray-200 bg-white p-3">
        <SeatingPlan title="Where they sit" stations={rows.filter((r) => r.n > 0).map((r) => ({ name: r.o.name, people: [...Array.from({ length: Math.floor(r.n) }, (_v, i) => "Person " + (i + 1)), ...(r.n % 1 ? ["Half a person"] : [])] }))} />
      </div>
    </div>
  );
}
