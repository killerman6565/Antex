import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { api } from "../lib/api";
import { fmtDay, todayStr } from "../lib/calc";
import { S5_MAX, emptyComments, emptyScores } from "../lib/s5";
import { usePermissions } from "@/lib/permissions";

type Row = { id: string; area: string; day: string; auditor: string; total: number; complete: boolean; updated: string };

const inp = "h-8 w-full rounded border border-gray-300 bg-white px-2 text-sm";
const red = "#006600";

export default function S5() {
  const { isAdmin } = usePermissions();
  const [, setLocation] = useLocation();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [area, setArea] = useState("");
  const [day, setDay] = useState(todayStr());
  const [auditor, setAuditor] = useState("");
  const [areaF, setAreaF] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = async () => {
    try {
      const r = await api<{ audits: Row[] }>("/ext/s5");
      setRows(r.audits);
    } catch (e: any) {
      setErr(e.message);
    }
  };
  useEffect(() => {
    load();
  }, []);

  const areas = useMemo(() => Array.from(new Set((rows || []).map((r) => r.area))).sort((a, b) => a.localeCompare(b)), [rows]);

  // Each audit is compared with the one before it for the same area.
  const withPrev = useMemo(() => {
    const byArea = new Map<string, Row[]>();
    (rows || []).forEach((r) => {
      const k = r.area.trim().toLowerCase();
      byArea.set(k, (byArea.get(k) || []).concat(r));
    });
    const prev = new Map<string, Row | null>();
    byArea.forEach((list) => {
      const asc = list.slice().sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.updated < b.updated ? -1 : 1));
      asc.forEach((r, i) => prev.set(r.id, i > 0 ? asc[i - 1] : null));
    });
    return (rows || []).map((r) => ({ r, prev: prev.get(r.id) || null }));
  }, [rows]);

  const shown = withPrev.filter((x) => !areaF || x.r.area === areaF);

  const create = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ id: string }>("/ext/s5", {
        method: "POST",
        body: JSON.stringify({ area, day, auditor, company: "BMA", scores: emptyScores(), comments: emptyComments() }),
      });
      setLocation("/s5/" + r.id);
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  };

  const remove = async (r: Row) => {
    if (!window.confirm("Delete the " + fmtDay(r.day) + " audit of " + r.area + "? This cannot be undone.")) return;
    try {
      await api("/ext/s5/" + r.id, { method: "DELETE" });
      await load();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  return (
    <div className="max-w-4xl p-4 md:p-6">
      <h1 className="mb-1 text-xl font-semibold">5S audits</h1>
      <p className="mb-3 text-sm text-gray-600">Walk an area, score 25 questions from 0 to 4, and the sheet adds up the score out of {S5_MAX}. Each audit is compared with the last one for the same area.</p>
      {err && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}

      <div className="mb-4 flex flex-wrap items-end gap-2 rounded border border-gray-200 bg-white p-3">
        <label className="block min-w-[200px] flex-1 text-xs text-gray-600">Area audited
          <input className={inp} list="s5-areas" value={area} placeholder="For example: Cutting room" onChange={(e) => setArea(e.target.value)} />
          <datalist id="s5-areas">{areas.map((a) => <option key={a} value={a} />)}</datalist>
        </label>
        <label className="block text-xs text-gray-600">Date
          <input className={inp + " w-40"} type="date" value={day} onChange={(e) => setDay(e.target.value)} />
        </label>
        <label className="block min-w-[160px] text-xs text-gray-600">Audit completed by
          <input className={inp} value={auditor} onChange={(e) => setAuditor(e.target.value)} />
        </label>
        <button className="rounded px-4 py-1.5 text-sm text-white disabled:opacity-40" style={{ background: red }} disabled={!area.trim() || !day || busy} onClick={create}>Start audit</button>
      </div>

      <div className="mb-3 flex items-end gap-3 text-xs text-gray-600">
        <label>Area
          <select className={inp + " block w-56"} value={areaF} onChange={(e) => setAreaF(e.target.value)}>
            <option value="">All areas</option>
            {areas.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
      </div>

      {rows === null && !err && <div className="text-sm text-gray-500">Loading...</div>}
      {rows !== null && shown.length === 0 && <div className="rounded border border-gray-200 bg-white p-4 text-sm text-gray-500">No audits here yet. Start one above.</div>}
      <div className="space-y-2">
        {shown.map(({ r, prev }) => {
          const diff = prev ? r.total - prev.total : null;
          return (
            <div key={r.id} className="flex flex-wrap items-center gap-2 rounded border border-gray-200 bg-white p-3">
              <Link href={"/s5/" + r.id} className="font-medium underline">{r.area}</Link>
              <span className="text-xs text-gray-500">{fmtDay(r.day)}{r.auditor ? " · " + r.auditor : ""}</span>
              <span className="ml-auto text-sm font-semibold">{r.total} / {S5_MAX}</span>
              {diff !== null && <span className={"text-xs " + (diff > 0 ? "text-green-700" : diff < 0 ? "text-red-700" : "text-gray-500")}>{diff > 0 ? "+" : ""}{diff} on last</span>}
              {!r.complete && <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800">Not fully scored</span>}
              {isAdmin && <button className="text-xs text-gray-400 underline" onClick={() => remove(r)}>Delete</button>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
