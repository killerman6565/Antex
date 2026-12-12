import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { api } from "../lib/api";
import { fmtDay } from "../lib/calc";
import { usePermissions } from "@/lib/permissions";

type A3Row = { id: string; title: string; status: string; owner: string; startDate: string; created: string; updated: string };

const inp = "h-8 w-full rounded border border-gray-300 bg-white px-2 text-sm";
const red = "#006600";

export default function A3() {
  const { isAdmin } = usePermissions();
  const [, setLocation] = useLocation();
  const [rows, setRows] = useState<A3Row[] | null>(null);
  const [title, setTitle] = useState("");
  const [stateF, setStateF] = useState<"open" | "closed" | "all">("open");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = async () => {
    try {
      const r = await api<{ reports: A3Row[] }>("/ext/a3");
      setRows(r.reports);
    } catch (e: any) {
      setErr(e.message);
    }
  };
  useEffect(() => {
    load();
  }, []);

  const create = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ id: string }>("/ext/a3", { method: "POST", body: JSON.stringify({ title }) });
      setLocation("/a3/" + r.id);
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  };

  const remove = async (a: A3Row) => {
    if (!window.confirm('Delete the A3 "' + a.title + '"? This cannot be undone.')) return;
    try {
      await api("/ext/a3/" + a.id, { method: "DELETE" });
      await load();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const shown = (rows || []).filter((a) => stateF === "all" || a.status === stateF);

  return (
    <div className="max-w-4xl p-4 md:p-6">
      <h1 className="mb-1 text-xl font-semibold">A3 reports</h1>
      <p className="mb-3 text-sm text-gray-600">One page to solve one problem: what is wrong, the goal, the analysis, the countermeasures, who does what by when, and how the KPI moves. Anyone can start and edit an A3. Print it on A3 landscape for the wall.</p>
      {err && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}

      <div className="mb-4 flex flex-wrap items-end gap-2 rounded border border-gray-200 bg-white p-3">
        <label className="block min-w-[240px] flex-1 text-xs text-gray-600">New A3: what is it about?
          <input className={inp} value={title} placeholder="For example: Line 2 output below target" onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && title.trim() && !busy) create(); }} />
        </label>
        <button className="rounded px-4 py-1.5 text-sm text-white disabled:opacity-40" style={{ background: red }} disabled={!title.trim() || busy} onClick={create}>Start A3</button>
      </div>

      <div className="mb-3 flex items-end gap-3 text-xs text-gray-600">
        <label>Show
          <select className={inp + " block w-32"} value={stateF} onChange={(e) => setStateF(e.target.value as any)}>
            <option value="open">Open</option>
            <option value="closed">Closed</option>
            <option value="all">All</option>
          </select>
        </label>
      </div>

      {rows === null && !err && <div className="text-sm text-gray-500">Loading...</div>}
      {rows !== null && shown.length === 0 && <div className="rounded border border-gray-200 bg-white p-4 text-sm text-gray-500">No A3 reports here yet. Start one above.</div>}
      <div className="space-y-2">
        {shown.map((a) => (
          <div key={a.id} className="flex flex-wrap items-center gap-2 rounded border border-gray-200 bg-white p-3">
            <Link href={"/a3/" + a.id} className="font-medium underline">{a.title}</Link>
            <span className="rounded-full border border-gray-300 px-2 py-0.5 text-[11px]  text-gray-600">{a.status}</span>
            <span className="text-xs text-gray-500">
              {a.owner ? a.owner + " · " : ""}
              {a.startDate ? "Started " + fmtDay(a.startDate) + " · " : ""}
              Updated {fmtDay(a.updated.slice(0, 10))}
            </span>
            {isAdmin && <button className="ml-auto text-xs text-gray-400 underline" onClick={() => remove(a)}>Delete</button>}
          </div>
        ))}
      </div>
    </div>
  );
}
