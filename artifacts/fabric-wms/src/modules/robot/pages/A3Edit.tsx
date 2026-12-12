import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useParams } from "wouter";
import { api } from "../lib/api";
import { fmtDay, todayStr } from "../lib/calc";

export type A3Plan = { id: string; what: string; who: string; when: string; done: boolean };
export type A3Reading = { id: string; date: string; value: string; note: string };
export type A3Data = {
  title: string;
  owner: string;
  coach: string;
  team: string;
  stakeholders: string;
  startDate: string;
  problem: string;
  current: string;
  goal: string;
  analysis: string;
  countermeasures: string;
  plan: A3Plan[];
  kpiName: string;
  kpiUnit: string;
  kpiBaseline: string;
  kpiTarget: string;
  readings: A3Reading[];
  followUp: string;
};
type A3Doc = { id: string; title: string; status: string; owner: string; created: string; updated: string; data: A3Data };

const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const red = "#006600";
const inp = "h-8 w-full rounded border border-gray-300 bg-white px-2 text-sm";
const btn = "rounded border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-40";

const printCss = [
  "@page { size: A3 landscape; margin: 10mm; }",
  "@media screen { .a3-print { display: none; } }",
  "@media print { .a3-screen { display: none !important; } .a3-print { display: block; } .a3-sheet { max-width: none !important; } }",
].join(" ");

function Label({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center justify-center px-2 py-1 text-center text-xs font-semibold text-white" style={{ background: red }}>
      {children}
    </div>
  );
}

function Line({ value, onChange, type }: { value: string; onChange: (v: string) => void; type?: string }) {
  return (
    <>
      <input className={"a3-screen " + inp} type={type || "text"} value={value} onChange={(e) => onChange(e.target.value)} />
      <div className="a3-print px-1 text-sm">{type === "date" && value ? fmtDay(value) : value}</div>
    </>
  );
}

function Area({ value, onChange, rows }: { value: string; onChange: (v: string) => void; rows: number }) {
  return (
    <>
      <textarea className="a3-screen w-full resize-y rounded border border-gray-300 bg-white p-2 text-sm" rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
      <div className="a3-print whitespace-pre-wrap p-1 text-sm" style={{ minHeight: rows * 16 }}>{value}</div>
    </>
  );
}

function Section({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <div className="border border-gray-400">
      <div className="border-b border-gray-400 bg-gray-100 px-2 py-1 text-center text-xs font-semibold text-gray-800">
        {n}. {title}
      </div>
      <div className="p-2">{children}</div>
    </div>
  );
}

// Dated KPI readings against the baseline and target. Drawn as plain SVG so it also prints.
function KpiChart({ readings, baseline, target, unit }: { readings: A3Reading[]; baseline: string; target: string; unit: string }) {
  const pts = readings
    .map((r) => ({ date: r.date, v: parseFloat(r.value) }))
    .filter((p) => isFinite(p.v))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const b = parseFloat(baseline);
  const t = parseFloat(target);
  if (pts.length < 1) return null;
  const vals = pts.map((p) => p.v).concat(isFinite(b) ? [b] : [], isFinite(t) ? [t] : []);
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  if (hi === lo) {
    hi = lo + 1;
    lo = lo - 1;
  }
  const pad = (hi - lo) * 0.1;
  lo -= pad;
  hi += pad;
  const W = 400;
  const H = 110;
  const L = 34;
  const R = 8;
  const T = 8;
  const B = 18;
  const x = (i: number) => (pts.length === 1 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (pts.length - 1));
  const y = (v: number) => T + ((hi - v) * (H - T - B)) / (hi - lo);
  const path = pts.map((p, i) => (i === 0 ? "M" : "L") + x(i).toFixed(1) + " " + y(p.v).toFixed(1)).join(" ");
  const r1 = (v: number) => String(Math.round(v * 10) / 10);
  return (
    <svg viewBox={"0 0 " + W + " " + H} className="mb-2 w-full" style={{ maxHeight: 150 }} role="img" aria-label="KPI readings over time">
      <line x1={L} y1={T} x2={L} y2={H - B} stroke="#9ca3af" />
      <line x1={L} y1={H - B} x2={W - R} y2={H - B} stroke="#9ca3af" />
      <text x={L - 3} y={T + 4} fontSize="9" textAnchor="end" fill="#6b7280">{r1(hi)}</text>
      <text x={L - 3} y={H - B} fontSize="9" textAnchor="end" fill="#6b7280">{r1(lo)}</text>
      {isFinite(b) && <line x1={L} y1={y(b)} x2={W - R} y2={y(b)} stroke="#6b7280" strokeDasharray="4 3" />}
      {isFinite(b) && <text x={W - R} y={y(b) - 2} fontSize="9" textAnchor="end" fill="#6b7280">baseline {baseline}</text>}
      {isFinite(t) && <line x1={L} y1={y(t)} x2={W - R} y2={y(t)} stroke="#15803d" strokeDasharray="4 3" />}
      {isFinite(t) && <text x={W - R} y={y(t) - 2} fontSize="9" textAnchor="end" fill="#15803d">target {target}</text>}
      <path d={path} fill="none" stroke={red} strokeWidth="2" />
      {pts.map((p, i) => <circle key={i} cx={x(i)} cy={y(p.v)} r="3" fill={red} />)}
      <text x={L} y={H - 4} fontSize="9" fill="#6b7280">{fmtDay(pts[0].date)}</text>
      <text x={W - R} y={H - 4} fontSize="9" textAnchor="end" fill="#6b7280">{pts.length > 1 ? fmtDay(pts[pts.length - 1].date) : unit}</text>
    </svg>
  );
}

export default function A3Edit() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [doc, setDoc] = useState<A3Doc | null>(null);
  const [d, setD] = useState<A3Data | null>(null);
  const [status, setStatus] = useState("open");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    api<A3Doc>("/ext/a3/" + id)
      .then((x) => {
        setDoc(x);
        setD(x.data);
        setStatus(x.status);
      })
      .catch((e) => setErr(e.message));
  }, [id]);

  const set = (patch: Partial<A3Data>) => {
    setD((p) => (p ? { ...p, ...patch } : p));
    setDirty(true);
    setMsg("");
  };

  const save = async () => {
    if (!d) return;
    setSaving(true);
    setErr("");
    setMsg("");
    try {
      const r = await api<{ ok: boolean; updated: string }>("/ext/a3/" + id, { method: "PUT", body: JSON.stringify({ data: d, status }) });
      setDoc((p) => (p ? { ...p, updated: r.updated, title: d.title, status } : p));
      setDirty(false);
      setMsg("Saved.");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  const updatedDay = useMemo(() => (doc && doc.updated ? doc.updated.slice(0, 10) : ""), [doc]);

  if (!d || !doc) {
    return (
      <div className="p-6 text-sm text-gray-500">
        {err || "Loading..."} {err ? <Link href="/a3" className="underline">Back to A3 reports</Link> : null}
      </div>
    );
  }

  const setPlan = (i: number, patch: Partial<A3Plan>) => set({ plan: d.plan.map((p, k) => (k === i ? { ...p, ...patch } : p)) });
  const setReading = (i: number, patch: Partial<A3Reading>) => set({ readings: d.readings.map((p, k) => (k === i ? { ...p, ...patch } : p)) });

  return (
    <div className="p-4 md:p-6">
      <style>{printCss}</style>
      <div className="a3-screen mb-3 flex flex-wrap items-center gap-3">
        <Link href="/a3" className="text-sm underline">Back to A3 reports</Link>
        <label className="flex items-center gap-1 text-sm text-gray-600">
          Status
          <select className="h-8 rounded border border-gray-300 bg-white px-2 text-sm" value={status} onChange={(e) => { setStatus(e.target.value); setDirty(true); setMsg(""); }}>
            <option value="open">Open</option>
            <option value="closed">Closed</option>
          </select>
        </label>
        <span className="ml-auto flex items-center gap-2">
          <span className="text-xs text-gray-500">{dirty ? "Unsaved changes" : ""}</span>
          <button className={btn} onClick={() => window.print()}>Print (A3)</button>
          <button className="rounded px-4 py-1.5 text-sm text-white disabled:opacity-40" style={{ background: red }} disabled={saving || !dirty || !d.title.trim()} onClick={save}>
            {saving ? "Saving..." : "Save"}
          </button>
        </span>
      </div>
      {err && <div className="a3-screen mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}
      {msg && <div className="a3-screen mb-3 rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">{msg}</div>}

      <div className="a3-sheet mx-auto max-w-[1400px] bg-white text-black">
        <div className="grid grid-cols-1 border border-gray-400 md:grid-cols-2">
          <div className="grid grid-cols-[90px_1fr_90px_1fr] border-b border-gray-400 md:border-b-0 md:border-r">
            <Label>Title</Label>
            <div className="col-span-3 p-1"><Line value={d.title} onChange={(v) => set({ title: v })} /></div>
            <Label>Start date</Label>
            <div className="p-1"><Line type="date" value={d.startDate} onChange={(v) => set({ startDate: v })} /></div>
            <Label>Last updated</Label>
            <div className="p-1 text-sm">{updatedDay ? fmtDay(updatedDay) : ""}</div>
          </div>
          <div className="grid grid-cols-[90px_1fr_90px_1fr]">
            <Label>Owner</Label>
            <div className="p-1"><Line value={d.owner} onChange={(v) => set({ owner: v })} /></div>
            <Label>Coach</Label>
            <div className="p-1"><Line value={d.coach} onChange={(v) => set({ coach: v })} /></div>
            <Label>Team</Label>
            <div className="p-1"><Line value={d.team} onChange={(v) => set({ team: v })} /></div>
            <Label>Stakeholders</Label>
            <div className="p-1"><Line value={d.stakeholders} onChange={(v) => set({ stakeholders: v })} /></div>
          </div>
        </div>

        <div className="mt-1 grid grid-cols-1 gap-1 md:grid-cols-2">
          <div className="space-y-1">
            <Section n={1} title="What is the problem we are trying to solve? (Max 1 or 2 sentences)">
              <Area rows={2} value={d.problem} onChange={(v) => set({ problem: v })} />
            </Section>
            <Section n={2} title="Explain and describe the Current Condition (use data and observations)">
              <Area rows={7} value={d.current} onChange={(v) => set({ current: v })} />
            </Section>
            <Section n={3} title="What is the Goal? (SMART: Specific, Measurable, Achievable, Realistic, Timely)">
              <Area rows={2} value={d.goal} onChange={(v) => set({ goal: v })} />
            </Section>
            <Section n={4} title="Analyse the problem (use data)">
              <Area rows={12} value={d.analysis} onChange={(v) => set({ analysis: v })} />
            </Section>
          </div>

          <div className="space-y-1">
            <Section n={5} title="Propose Countermeasures / Solutions to the problem.">
              <Area rows={9} value={d.countermeasures} onChange={(v) => set({ countermeasures: v })} />
            </Section>

            <Section n={6} title="Compile implementation plan (Who will do What by When?)">
              <div className="a3-screen space-y-1">
                {d.plan.length === 0 && <div className="text-sm text-gray-500">No steps yet.</div>}
                {d.plan.map((p, i) => (
                  <div key={p.id} className="grid grid-cols-[1fr_110px_130px_auto] items-center gap-1 md:grid-cols-[1fr_130px_140px_auto_auto]">
                    <input className={inp} placeholder="What" value={p.what} onChange={(e) => setPlan(i, { what: e.target.value })} />
                    <input className={inp} placeholder="Who" value={p.who} onChange={(e) => setPlan(i, { who: e.target.value })} />
                    <input className={inp} type="date" value={p.when} onChange={(e) => setPlan(i, { when: e.target.value })} />
                    <label className="flex items-center gap-1 text-xs text-gray-600"><input type="checkbox" checked={p.done} onChange={(e) => setPlan(i, { done: e.target.checked })} /> Done</label>
                    <button className="text-xs text-gray-400 underline" onClick={() => set({ plan: d.plan.filter((_, k) => k !== i) })}>Remove</button>
                  </div>
                ))}
                <button className={btn} onClick={() => set({ plan: [...d.plan, { id: rid(), what: "", who: "", when: "", done: false }] })}>Add step</button>
              </div>
              <table className="a3-print w-full border-collapse text-sm">
                <thead>
                  <tr className="text-left text-xs text-gray-600"><th className="border-b border-gray-400 py-1">What</th><th className="border-b border-gray-400 py-1">Who</th><th className="border-b border-gray-400 py-1">By when</th><th className="border-b border-gray-400 py-1">Done</th></tr>
                </thead>
                <tbody>
                  {d.plan.map((p) => (
                    <tr key={p.id}><td className="py-0.5 pr-2">{p.what}</td><td className="py-0.5 pr-2">{p.who}</td><td className="py-0.5 pr-2">{p.when ? fmtDay(p.when) : ""}</td><td className="py-0.5">{p.done ? "Yes" : ""}</td></tr>
                  ))}
                </tbody>
              </table>
            </Section>

            <Section n={7} title="Follow up: track progress of KPI to determine impact">
              <div className="mb-2 grid grid-cols-2 gap-2 md:grid-cols-4">
                <label className="block text-xs text-gray-600">KPI
                  <Line value={d.kpiName} onChange={(v) => set({ kpiName: v })} />
                </label>
                <label className="block text-xs text-gray-600">Unit
                  <Line value={d.kpiUnit} onChange={(v) => set({ kpiUnit: v })} />
                </label>
                <label className="block text-xs text-gray-600">Baseline
                  <Line value={d.kpiBaseline} onChange={(v) => set({ kpiBaseline: v })} />
                </label>
                <label className="block text-xs text-gray-600">Target
                  <Line value={d.kpiTarget} onChange={(v) => set({ kpiTarget: v })} />
                </label>
              </div>
              <KpiChart readings={d.readings} baseline={d.kpiBaseline} target={d.kpiTarget} unit={d.kpiUnit} />
              <div className="a3-screen space-y-1">
                {d.readings.map((r, i) => (
                  <div key={r.id} className="grid grid-cols-[130px_100px_1fr_auto] items-center gap-1">
                    <input className={inp} type="date" value={r.date} onChange={(e) => setReading(i, { date: e.target.value })} />
                    <input className={inp} placeholder="Value" value={r.value} onChange={(e) => setReading(i, { value: e.target.value })} />
                    <input className={inp} placeholder="Note" value={r.note} onChange={(e) => setReading(i, { note: e.target.value })} />
                    <button className="text-xs text-gray-400 underline" onClick={() => set({ readings: d.readings.filter((_, k) => k !== i) })}>Remove</button>
                  </div>
                ))}
                <button className={btn} onClick={() => set({ readings: [...d.readings, { id: rid(), date: todayStr(), value: "", note: "" }] })}>Add reading</button>
                <p className="text-xs text-gray-500">A reading is only kept when it has a date and a value.</p>
              </div>
              <table className="a3-print w-full border-collapse text-sm">
                <tbody>
                  {d.readings.map((r) => (
                    <tr key={r.id}><td className="py-0.5 pr-2">{r.date ? fmtDay(r.date) : ""}</td><td className="py-0.5 pr-2">{r.value} {d.kpiUnit}</td><td className="py-0.5">{r.note}</td></tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-2 text-xs text-gray-600">Follow-up notes</div>
              <Area rows={4} value={d.followUp} onChange={(v) => set({ followUp: v })} />
            </Section>
          </div>
        </div>
      </div>
    </div>
  );
}
