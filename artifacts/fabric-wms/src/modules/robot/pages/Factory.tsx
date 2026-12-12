import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { api } from "../lib/api";
import { todayStr, type Config } from "../lib/calc";
import { buildOps, machinesFrom, operatorsFrom, refLineFor, speedsFrom, taktOpsFor, WORKING, type AttendanceData, type TaktDoc } from "../lib/balanceData";
import { allocateAndImprove, optimise, summarise, type FactoryInput, type FactoryLine, type FactoryResult, type FactorySummary } from "../lib/factoryBalance";
import { emptyRef, fetchRef, type RefData } from "@/lib/ref";

const red = "#006600";
const sel = "h-8 rounded border border-gray-300 bg-white px-2 text-sm";
const btn = "h-8 rounded border border-gray-300 bg-white px-3 text-sm";
const pct = (v: number) => Math.round(v * 100) + "%";
const r1 = (n: number) => Math.round(n * 10) / 10;

type Run = { orderNo?: string; style?: string; garmentId?: string; garment?: string };
type Skipped = { lineId: string; name: string; why: string };

export default function Factory() {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [ref, setRef] = useState<RefData>(emptyRef());
  const [takt, setTakt] = useState<TaktDoc>({ garments: {} });
  const [date, setDate] = useState(todayStr());
  const [att, setAtt] = useState<AttendanceData | null>(null);
  const [runs, setRuns] = useState<Record<string, Run>>({});
  const [locked, setLocked] = useState<string[]>([]);
  const [result, setResult] = useState<FactoryResult | null>(null);
  const [working, setWorking] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [applying, setApplying] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    (async () => {
      try {
        setCfg(await api<Config>("/config"));
        setRef(await fetchRef().catch(() => emptyRef()));
        const t = await api<TaktDoc>("/takt");
        setTakt({ garments: (t && t.garments) || {} });
      } catch (e: any) {
        setErr(e.message);
      }
    })();
    return () => {
      alive.current = false;
    };
  }, []);

  const loadDay = async () => {
    try {
      const [a, r] = await Promise.all([api<AttendanceData>("/ext/attendance?date=" + date), api<{ runs: Record<string, Run> }>("/ext/run?date=" + date)]);
      setAtt(a);
      setRuns(r.runs || {});
    } catch (e: any) {
      setErr(e.message);
    }
  };
  useEffect(() => {
    setResult(null);
    setMsg("");
    setErr("");
    loadDay();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);

  // What goes into the search: the lines that are running today with a time study, and the people free to move.
  const built = useMemo(() => {
    if (!cfg || !att) return null;
    const lines: FactoryLine[] = [];
    const skipped: Skipped[] = [];
    const fixed = new Set<string>(); // lines left out: their people stay where they are
    const stopped = new Set<string>(); // lines not running today: their people are free
    cfg.lines.forEach((l) => {
      const run = runs[l.id];
      if (!run || !run.garmentId) {
        stopped.add(l.id);
        skipped.push({ lineId: l.id, name: l.name, why: "Nothing set up to run today, so its people are free to move." });
        return;
      }
      const garment = ref.garments.find((g) => g.id === run.garmentId);
      const ops = buildOps(taktOpsFor(cfg, takt, garment), ref).ops;
      if (!garment || ops.length === 0) {
        fixed.add(l.id);
        skipped.push({ lineId: l.id, name: l.name, why: "No time study for " + (run.garment || "its garment") + ", so it is left as it is." });
        return;
      }
      const rl = refLineFor(ref, cfg, l.id);
      const seats = rl ? parseInt(rl.operators, 10) : 0;
      lines.push({ lineId: l.id, name: l.name, garment: garment.name, ops, machinesAvailable: machinesFrom(rl), homeKey: rl ? rl.id : undefined, locked: locked.indexOf(l.id) >= 0, maxPeople: seats > 0 ? seats : undefined });
    });
    const present = att.operators.filter((o) => WORKING.indexOf(o.status) >= 0 && !fixed.has(o.workLineId));
    const lineIds = new Set(lines.map((l) => l.lineId));
    const assignment: Record<string, string> = {};
    present.forEach((o) => {
      assignment[o.id] = lineIds.has(o.workLineId) ? o.workLineId : "";
    });
    const input: FactoryInput = { lines, operators: operatorsFrom(ref, present), assignment, speeds: speedsFrom(ref) };
    return { input, skipped, fixedCount: att.operators.filter((o) => WORKING.indexOf(o.status) >= 0 && fixed.has(o.workLineId)).length };
  }, [cfg, att, runs, ref, takt, locked]);

  const now: FactorySummary | null = useMemo(() => (built && built.input.lines.length ? summarise(built.input, built.input.assignment) : null), [built]);

  // Operations nobody present can do, per line, so "cannot run" always comes with a reason.
  const missing = useMemo(() => {
    const out: Record<string, string[]> = {};
    if (!built) return out;
    built.input.lines.forEach((l) => {
      out[l.lineId] = l.ops.filter((o) => !built.input.operators.some((p) => (p.skills[o.operationId] || 0) > 0)).map((o) => o.name);
    });
    return out;
  }, [built]);

  const run = async (mode: "all" | "improve") => {
    if (!built || !built.input.lines.length) return;
    setWorking(true);
    setMsg("");
    setErr("");
    try {
      const tick = () => new Promise<void>((r) => setTimeout(r, 0));
      const res = mode === "all" ? await allocateAndImprove(built.input, { tick }) : await optimise(built.input, { maxMoves: 15, tick });
      if (!alive.current) return;
      setResult(res);
      setChosen(res.moves.map((m) => m.operatorId));
    } catch (e: any) {
      setErr(e.message);
    }
    setWorking(false);
  };

  const apply = async () => {
    if (!result || !att) return;
    setApplying(true);
    setErr("");
    try {
      const changes = result.moves
        .filter((m) => chosen.indexOf(m.operatorId) >= 0)
        .map((m) => {
          const home = (att.operators.find((o) => o.id === m.operatorId) || { homeLineId: "" }).homeLineId;
          if (!m.toLineId) return { operatorId: m.operatorId, status: "present" }; // released from a line
          return m.toLineId === home ? { operatorId: m.operatorId, status: "present", lineId: home } : { operatorId: m.operatorId, status: "moved", lineId: m.toLineId };
        });
      if (!changes.length) {
        setApplying(false);
        return;
      }
      await api("/ext/attendance", { method: "PUT", body: JSON.stringify({ date, changes }) });
      setMsg("Moved " + changes.length + (changes.length === 1 ? " person" : " people") + " for " + date + ". Open Line setup for each line and press Auto-balance to place them on stations.");
      setResult(null);
      await loadDay();
    } catch (e: any) {
      setErr(e.message);
    }
    setApplying(false);
  };

  if (!cfg) return <div className="p-6 text-sm text-gray-500">{err || "Loading..."}</div>;

  const people = built ? built.input.operators.length : 0;
  const after = result ? result.after : null;
  const lineName = (id: string) => (id ? (cfg.lines.find((l) => l.id === id) || { name: id }).name : "No line");

  return (
    <div className="max-w-6xl p-4 md:p-6">
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <h1 className="mr-auto text-xl font-semibold">Factory balance</h1>
        <label className="text-xs text-gray-600">Date
          <input className={sel + " block"} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <button className={btn} style={{ background: red, color: "#fff", borderColor: red }} disabled={working || !built || built.input.lines.length === 0} onClick={() => run("all")} title="Shares everybody who is in across the lines from scratch">
          {working ? "Working it out..." : "Assign everyone"}
        </button>
        <button className={btn} disabled={working || !built || built.input.lines.length === 0} onClick={() => run("improve")} title="Keeps the people where they are and suggests the moves that earn more">
          Improve what is there
        </button>
      </div>
      <p className="mb-4 max-w-4xl text-sm text-gray-600">
        <Link href="/morning" className="underline">Start your lines</Link> walks through this for you, step by step. This page is the same people-sharing step on its own: it shares everybody who is in across the lines, using their skills and the garment time (SMV) so the whole factory earns the most minutes. A line only takes part once it has an order or garment for the day. It only suggests: nobody is placed until you apply it.
      </p>

      {err && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}
      {msg && <div className="mb-3 rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">{msg}</div>}

      {built && built.input.lines.length === 0 && (
        <div className="mb-4 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          No line is ready for {date}. Choose what each line makes in step 2 of the <Link href="/morning" className="underline">Start your lines</Link> (a garment with a time study from <Link href="/takt" className="underline">Takt times</Link>), then come back.
        </div>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="People in scope" value={String(people)} sub={built && built.fixedCount ? built.fixedCount + " more are on lines left out" : "Present today"} />
        <Tile label="Factory efficiency now" value={now ? pct(now.efficiency) : "-"} sub={now ? "Earned minutes " + Math.round(now.earned) + " an hour" : ""} />
        <Tile label="Best mix" value={after ? pct(after.efficiency) : "-"} sub={after ? "Earned minutes " + Math.round(after.earned) + " an hour" : "Press Find the best mix"} colour={after && now && after.efficiency > now.efficiency + 0.001 ? "#15803d" : undefined} />
        <Tile label="Not placed on a line" value={now ? String(now.idle) + (after ? " to " + after.idle : "") : "-"} sub="Paid but making nothing" />
      </div>

      {result && (
        <div className="mb-4 rounded border border-gray-200 bg-white p-4">
          <div className="mb-2 text-sm font-semibold">
            {result.moves.length === 0 ? "No move makes the factory earn more." : result.moves.length + " suggested move" + (result.moves.length === 1 ? "" : "s") + ": efficiency " + pct(result.before.efficiency) + " to " + pct(result.after.efficiency)}
          </div>
          {result.moves.length === 0 ? (
            <div className="text-sm text-gray-600">The people are already where they earn the most, or the skills on the matrix do not allow a better mix.</div>
          ) : (
            <>
              <div className="space-y-3">
                {Array.from(new Set(result.moves.map((m) => m.toLineId))).map((to) => {
                  const mine = result.moves.filter((m) => m.toLineId === to);
                  const all = mine.every((m) => chosen.indexOf(m.operatorId) >= 0);
                  const outcome = result.after.lines.find((x) => x.lineId === to);
                  return (
                    <div key={to} className="rounded border border-gray-100">
                      <label className="flex items-center gap-2 bg-gray-50 px-2 py-1.5 text-sm font-medium">
                        <input
                          type="checkbox"
                          checked={all}
                          onChange={(e) => setChosen((c) => (e.target.checked ? Array.from(new Set(c.concat(mine.map((m) => m.operatorId)))) : c.filter((x) => !mine.some((m) => m.operatorId === x))))}
                        />
                        {to ? lineName(to) : "Taken off their line"}: {mine.length} {mine.length === 1 ? "person" : "people"}
                        {outcome ? <span className="font-normal text-gray-600">{outcome.complete ? " | " + r1(outcome.output) + " an hour, efficiency " + pct(outcome.efficiency) : " | cannot run"}</span> : null}
                      </label>
                      <div className="grid gap-x-4 px-2 py-1 text-sm md:grid-cols-3">
                        {mine.map((m) => (
                          <label key={m.operatorId} className="flex items-center gap-2 py-0.5" title={m.text}>
                            <input type="checkbox" checked={chosen.indexOf(m.operatorId) >= 0} onChange={(e) => setChosen((c) => (e.target.checked ? c.concat(m.operatorId) : c.filter((x) => x !== m.operatorId)))} />
                            <span className="truncate">{m.name}{m.fromLineId ? <span className="text-xs text-gray-500"> (from {lineName(m.fromLineId)})</span> : null}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <button className={btn} style={{ background: red, color: "#fff", borderColor: red }} disabled={applying || chosen.length === 0} onClick={apply}>
                  {applying ? "Applying..." : "Apply " + chosen.length + " selected"}
                </button>
                <span className="text-xs text-gray-500">Applying records each person as moved to the new line for {date}, like any other attendance change. Moves that depend on one another work best applied together.</span>
              </div>
            </>
          )}
        </div>
      )}

      {built && built.input.lines.length > 0 && (
        <div className="mb-4 overflow-x-auto rounded border border-gray-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs  text-gray-500">
              <tr>
                <th className="p-2">Line</th>
                <th className="p-2">Garment</th>
                <th className="p-2 text-right">SMV</th>
                <th className="p-2 text-right">People now</th>
                <th className="p-2 text-right">Output now</th>
                <th className="p-2 text-right">Efficiency now</th>
                {after && <th className="p-2 text-right">People after</th>}
                {after && <th className="p-2 text-right">Output after</th>}
                {after && <th className="p-2 text-right">Efficiency after</th>}
                <th className="p-2">Held back by</th>
                <th className="p-2">Leave as is</th>
              </tr>
            </thead>
            <tbody>
              {built.input.lines.map((l) => {
                const a = now ? now.lines.find((x) => x.lineId === l.lineId) : undefined;
                const b = after ? after.lines.find((x) => x.lineId === l.lineId) : undefined;
                const shown = b || a;
                const miss = missing[l.lineId] || [];
                return (
                  <tr key={l.lineId} className="border-t">
                    <td className="p-2 font-medium">{l.name}</td>
                    <td className="p-2">{l.garment}</td>
                    <td className="p-2 text-right">{a ? r1(a.smv) : ""}</td>
                    <td className="p-2 text-right">{a ? a.people : ""}</td>
                    <td className="p-2 text-right">{a ? (a.complete ? r1(a.output) : "Cannot run") : ""}</td>
                    <td className="p-2 text-right">{a ? (a.complete ? pct(a.efficiency) : "-") : ""}</td>
                    {after && <td className="p-2 text-right">{b ? b.people : ""}</td>}
                    {after && <td className="p-2 text-right">{b ? (b.complete ? r1(b.output) : "Cannot run") : ""}</td>}
                    {after && <td className="p-2 text-right">{b ? (b.complete ? pct(b.efficiency) : "-") : ""}</td>}
                    <td className="p-2 text-xs text-gray-600">
                      {miss.length > 0 ? "Nobody present can do: " + miss.join(", ") : shown && shown.complete ? shown.bottleneck : shown && !shown.complete ? "Not enough people with the right skills" : ""}
                      {shown && shown.machineShort ? " (short of a machine)" : ""}
                    </td>
                    <td className="p-2">
                      <input type="checkbox" checked={locked.indexOf(l.lineId) >= 0} onChange={(e) => setLocked((c) => (e.target.checked ? c.concat(l.lineId) : c.filter((x) => x !== l.lineId)))} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {built && built.skipped.length > 0 && (
        <div className="mb-4 rounded border border-gray-200 bg-white p-3 text-sm">
          <div className="mb-1 font-semibold">Lines not in the calculation</div>
          <ul className="space-y-0.5 text-gray-600">
            {built.skipped.map((s) => (
              <li key={s.lineId}>
                <b>{s.name}</b>: {s.why}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded border border-gray-200 bg-gray-50 p-3 text-xs text-gray-600">
        Efficiency here is earned minutes (units an hour times SMV) divided by the minutes the people are paid for, with each person working at the speed set for their skill level in Settings. It is before the allowance. The answer is only as good as the skills matrix and the time studies behind it: people the matrix says cannot do an operation will not be placed on it. Each line is balanced on its own first, then people are moved one at a time to wherever they add the most to the factory, and nobody is moved twice.
      </div>
    </div>
  );
}

function Tile(props: { label: string; value: string; sub?: string; colour?: string }) {
  return (
    <div className="rounded border border-gray-200 bg-white p-3">
      <div className="text-xs text-gray-500">{props.label}</div>
      <div className="mt-1 text-2xl font-semibold" style={props.colour ? { color: props.colour } : undefined}>{props.value}</div>
      {props.sub ? <div className="mt-0.5 text-xs text-gray-500">{props.sub}</div> : null}
    </div>
  );
}
