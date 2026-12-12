import { useEffect, useState } from "react";
import { Link } from "wouter";
import { api } from "../lib/api";
import { uid, type Config } from "../lib/calc";
import { defectTypesOf, lostReasonsOf } from "../lib/losses";
import { DEFECTS_FROM_QMS } from "../lib/defectTypes";
import ShiftEditor from "../components/ShiftEditor";

const inp = "h-8 w-full rounded border border-gray-300 bg-white px-2 text-sm";
const red = "#006600";

export default function Settings({ embedded }: { embedded?: boolean }) {
  const [c, setC] = useState<Config | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    api<Config>("/config").then(setC).catch((e) => setErr(e.message));
  }, []);

  if (!c) return <div className="p-6 text-sm text-gray-500">{err || "Loading"}</div>;

  // Garment types and lines are edited in Settings and read from there, so saving here only changes the fields that
  // belong to this page (colour bands, holidays, reasons; the hourly slots are the shift calendar's, saved by its own button), on top of the latest stored config.
  const save = async () => {
    setMsg("");
    setErr("");
    try {
      const latest = await api<Config>("/config");
      const holidays = Array.from(new Set((c.holidays || []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))).sort();
      const lostReasons = lostReasonsOf(c).map((r) => ({ reason: r.reason.trim(), offStandard: !!r.offStandard })).filter((r) => r.reason);
      const defectTypes = Array.from(new Set(defectTypesOf(c).map((d) => d.trim()).filter(Boolean)));
      const oeeTarget = String(c.oeeTarget ?? "60").trim() || "60";
      await api("/config", { method: "PUT", body: JSON.stringify({ ...latest, redBelow: c.redBelow, greenFrom: c.greenFrom, targetBasis: c.targetBasis === "skills" ? "skills" : "standard", holidays, lostReasons, defectTypes, oeeTarget }) });
      setMsg("Saved");
    } catch (e: any) {
      setErr(e.message);
    }
  };

  return (
    <div className={embedded ? "max-w-3xl" : "max-w-3xl p-4 md:p-6"}>
      {!embedded && <h1 className="mb-4 text-xl font-semibold">Production robot settings</h1>}
      {err && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}
      {msg && <div className="mb-3 rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">{msg}</div>}

      {!embedded && (
      <div className="mb-4 rounded border border-gray-200 bg-white p-4">
        <div className="mb-1 text-sm font-semibold">Garment types and production lines</div>
        <div className="mb-2 text-xs text-gray-500">
          Garment types (with their hourly target) and production lines are edited in one place, the Garment types and Lines tabs of Settings, and this app reads them from there. They are shown here for reference.{" "}
          {!embedded && <Link href="~/settings#garments" className="underline">Open Settings</Link>}
        </div>
        <div className="mb-1 grid grid-cols-[1fr_90px_120px] gap-1 text-xs text-gray-500"><span>Garment type</span><span>SMV (min)</span><span>Hourly target</span></div>
        <div className="space-y-1">
          {c.garments.map((g) => (
            <div key={g.id} className="grid grid-cols-[1fr_90px_120px] items-center gap-1 text-sm">
              <span className="truncate">{g.name}</span>
              <span className="text-gray-600">{(g as any).smv || "--"}</span>
              <span className="text-gray-600">{g.target || "--"}</span>
            </div>
          ))}
        </div>
        <div className="mb-1 mt-4 grid grid-cols-[1fr_1fr_100px] gap-1 text-xs text-gray-500"><span>Production line</span><span>Follows garment type</span><span>Hourly target</span></div>
        <div className="space-y-1">
          {c.lines.map((l) => {
            const g = c.garments.find((x) => x.id === l.garmentId);
            return (
              <div key={l.id} className="grid grid-cols-[1fr_1fr_100px] items-center gap-1 text-sm">
                <span className="truncate">{l.name}</span>
                <span className="truncate text-gray-600">{g ? g.name : "Manual"}</span>
                <span className="text-gray-600">{g ? g.target || "--" : l.target || "--"}</span>
              </div>
            );
          })}
        </div>
      </div>
      )}
      <ShiftEditor />

      <div className="mb-4 rounded border border-gray-200 bg-white p-4">
        <div className="mb-2 text-sm font-semibold">Colour bands (efficiency %)</div>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-gray-600">
            Red below
            <input className={inp} type="number" value={c.redBelow} onChange={(e) => setC({ ...c, redBelow: e.target.value })} />
          </label>
          <label className="block text-xs text-gray-600">
            Green from
            <input className={inp} type="number" value={c.greenFrom} onChange={(e) => setC({ ...c, greenFrom: e.target.value })} />
          </label>
        </div>
      </div>

      <div className="mb-4 rounded border border-gray-200 bg-white p-4" data-testid="target-basis-card">
        <div className="mb-1 text-sm font-semibold">What sets the daily targets</div>
        <div className="mb-2 text-xs text-gray-500">Standard speed uses the time study as it is, so the target is the same whoever is on the line and is a little higher than what a team of lower skill levels can reach. Skill levels adjusts the target for the people on the line. This is the starting choice for Start your lines, the Board and the line balance tool; Start your lines can still switch for one day.</div>
        <select className={inp} value={c.targetBasis === "skills" ? "skills" : "standard"} onChange={(e) => setC({ ...c, targetBasis: e.target.value as "skills" | "standard" })} data-testid="target-basis-select">
          <option value="standard">Standard speed (the time study)</option>
          <option value="skills">Skill levels of the people on the line</option>
        </select>
      </div>

      <div className="mb-4 rounded border border-gray-200 bg-white p-4">
        <div className="mb-1 text-sm font-semibold">Non-working dates</div>
        <div className="mb-2 text-xs text-gray-500">Public holidays and shutdowns. The Order plan and every target skip these dates. Which weekdays are worked comes from the shift timetable above.</div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {(c.holidays || []).map((d, i) => (
            <div key={i} className="flex gap-1">
              <input className={inp} type="date" value={d} onChange={(e) => setC({ ...c, holidays: (c.holidays || []).map((x, j) => (j === i ? e.target.value : x)) })} />
              <button className="text-gray-400 hover:text-red-700" onClick={() => setC({ ...c, holidays: (c.holidays || []).filter((_, j) => j !== i) })}>x</button>
            </div>
          ))}
        </div>
        <button className="mt-2 text-xs" style={{ color: red }} onClick={() => setC({ ...c, holidays: [...(c.holidays || []), ""] })}>+ Add date</button>
      </div>

      <div className="mb-4 rounded border border-gray-200 bg-white p-4">
        <div className="mb-1 text-sm font-semibold">Lost-time reasons</div>
        <div className="mb-2 text-xs text-gray-500">
          The reasons offered under an hour that comes in below the green line (Enter scores) and on End of shift. Tick the reasons that are outside the line's control (for example a power cut): they are left out of on-standard efficiency.
        </div>
        <div className="space-y-1">
          {lostReasonsOf(c).map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto_24px] items-center gap-2">
              <input className={inp} value={r.reason} placeholder="Reason" onChange={(e) => setC({ ...c, lostReasons: lostReasonsOf(c).map((x, j) => (j === i ? { ...x, reason: e.target.value } : x)) })} />
              <label className="flex items-center gap-1 whitespace-nowrap text-xs text-gray-600">
                <input type="checkbox" checked={r.offStandard} onChange={(e) => setC({ ...c, lostReasons: lostReasonsOf(c).map((x, j) => (j === i ? { ...x, offStandard: e.target.checked } : x)) })} />
                Outside line's control
              </label>
              <button className="text-gray-400 hover:text-red-700" aria-label={"Remove " + (r.reason || "reason")} onClick={() => setC({ ...c, lostReasons: lostReasonsOf(c).filter((_, j) => j !== i) })}>x</button>
            </div>
          ))}
        </div>
        <button className="mt-2 text-xs" style={{ color: red }} onClick={() => setC({ ...c, lostReasons: [...lostReasonsOf(c), { reason: "", offStandard: false }] })}>+ Add reason</button>
      </div>

      <div className="mb-4 rounded border border-gray-200 bg-white p-4">
        <div className="mb-1 text-sm font-semibold">Defect types and OEE target</div>
        <div className="mb-2 text-xs text-gray-500">Defect types are counted at the end-of-line check and feed the Top quality issues chart on the dashboard.</div>
        {DEFECTS_FROM_QMS ? (
          <div className="rounded border border-gray-200 bg-gray-50 p-2 text-xs text-gray-600">
            The defect types are the reason codes in Quality settings, the same list the inspections and non-conformances use, so a defect has one name everywhere. Change the list there.
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {defectTypesOf(c).map((d, i) => (
                <div key={i} className="flex gap-1">
                  <input className={inp} value={d} placeholder="Defect type" onChange={(e) => setC({ ...c, defectTypes: defectTypesOf(c).map((x, j) => (j === i ? e.target.value : x)) })} />
                  <button className="text-gray-400 hover:text-red-700" aria-label={"Remove " + (d || "defect type")} onClick={() => setC({ ...c, defectTypes: defectTypesOf(c).filter((_, j) => j !== i) })}>x</button>
                </div>
              ))}
            </div>
            <button className="mt-2 text-xs" style={{ color: red }} onClick={() => setC({ ...c, defectTypes: [...defectTypesOf(c), ""] })}>+ Add defect type</button>
          </>
        )}
        <label className="mt-3 block max-w-[200px] text-xs text-gray-600">
          OEE target (%)
          <input className={inp} type="number" min={1} max={100} value={c.oeeTarget ?? "60"} onChange={(e) => setC({ ...c, oeeTarget: e.target.value })} />
        </label>
      </div>

      <button className="rounded px-4 py-2 text-sm text-white" style={{ background: red }} onClick={save}>Save settings</button>
    </div>
  );
}
