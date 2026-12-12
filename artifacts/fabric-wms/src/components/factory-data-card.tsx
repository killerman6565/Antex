import { useEffect, useState } from "react";
import { forgetCached } from "@/lib/dataCache";
import { card, red } from "@/shell/refSections";

type State = { loaded: { at: string; studies: number; fillSkills: boolean } | null; backup: boolean; birthdays: number };

// Loads the factory's own data from the workbook (time studies, machines, operators, skills, birthdays) into the live app, from here.
// Preview first, then apply. A backup is saved before anything is written and Undo puts the lists back. Safe to press twice.
export function FactoryDataCard() {
  const [st, setSt] = useState<State | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [clearRobot, setClearRobot] = useState(false);
  const [previewed, setPreviewed] = useState(false);

  const read = () =>
    fetch("/api/ref/factory-load")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("Could not read the state of the data load"))))
      .then(setSt)
      .catch((e) => setErr(e.message));
  useEffect(() => { read(); }, []);

  const run = async (mode: "preview" | "apply" | "undo") => {
    if (mode === "apply" && !window.confirm("Load the workbook data into the live app now? A backup is saved first and Undo puts it back." + (clearRobot ? "\n\nThis also DELETES the Production Robot's scores and line setups." : ""))) return;
    if (mode === "undo" && !window.confirm("Put the lists, time studies and skills back as they were before the load?")) return;
    setBusy(mode);
    setErr("");
    try {
      const r = await fetch("/api/ref/factory-load", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode, clearRobot: mode === "apply" && clearRobot }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || r.statusText);
      setLog(j.log || []);
      if (mode === "preview") setPreviewed(true);
      if (mode !== "preview") { forgetCached(); setPreviewed(false); }
      setSt({ loaded: j.loaded, backup: j.backup, birthdays: j.birthdays });
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy("");
  };

  return (
    <div className={card}>
      <div className="mb-1 text-sm font-semibold">Load the factory's data</div>
      <p className="mb-3 text-sm text-gray-600">
        Puts everything from the factory workbook into the live app in one go: the time studies and operations, the machine types and register, each operator's machine qualifications and clock number, the skill levels for people who are qualified, the line defaults and the birthday calendar. Press Preview first to read what it will do. Nothing is written until you press Load.
      </p>

      {st && (
        <div className={"mb-3 rounded border p-2 text-sm " + (st.loaded ? "border-green-300 bg-green-50 text-green-900" : "border-amber-300 bg-amber-50 text-amber-900")}>
          {st.loaded
            ? "Loaded on " + new Date(st.loaded.at).toLocaleString("en-ZA") + ": " + st.loaded.studies + " time studies" + (st.loaded.fillSkills ? ", skills filled for qualified operators" : "") + ". " + st.birthdays + " birthdays in the calendar."
            : "Not loaded yet. " + st.birthdays + " birthdays in the calendar."}
        </div>
      )}
      {err ? <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div> : null}

      <div className="flex flex-wrap items-center gap-2">
        <button className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm disabled:opacity-40" disabled={!!busy} onClick={() => run("preview")}>{busy === "preview" ? "Reading..." : "Preview"}</button>
        <button className="rounded px-3 py-1.5 text-sm text-white disabled:opacity-40" style={{ background: red }} disabled={!!busy || !previewed} onClick={() => run("apply")} title={previewed ? "" : "Press Preview first"}>{busy === "apply" ? "Loading..." : "Load the data"}</button>
        {st && st.backup && <button className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm disabled:opacity-40" disabled={!!busy} onClick={() => run("undo")}>{busy === "undo" ? "Working..." : "Undo the load"}</button>}
      </div>
      <label className="mt-3 flex items-start gap-2 text-xs text-gray-600">
        <input type="checkbox" className="mt-0.5" checked={clearRobot} onChange={(e) => setClearRobot(e.target.checked)} />
        <span>Also delete the Production Robot's scores, daily figures, roll call and line setups (all of it was testing). The time studies, skills and settings are kept. This cannot be undone, so leave it off unless every score so far was a test.</span>
      </label>

      {log.length > 0 && (
        <pre className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap rounded border border-gray-200 bg-gray-50 p-3 text-xs text-gray-800">{log.join("\n")}</pre>
      )}
    </div>
  );
}
