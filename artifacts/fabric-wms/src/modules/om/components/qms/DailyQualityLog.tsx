import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { addDays, format, parseISO } from "date-fns";
import { dmy, recordsKey, saveRecord, useReasonCodes, useRecords } from "./qmsApi";

const box = "h-9 w-full rounded border border-gray-300 bg-white px-2 text-sm";

// The daily quality log: one line per issue, with the reason code and one action with an owner. It is what the daily quality slot in the
// morning production meeting works from, and what the weekly review tallies to choose the defect of the week. It is used in the robot
// Huddle (where that meeting happens) and in the QMS meetings page. It does not depend on any one app's providers.
export function DailyQualityLog({ date, lines = [], defaultLine = "" }: { date: string; lines?: string[]; defaultLine?: string }) {
  const { data: rows = [] } = useRecords("dailylog");
  const reasons = useReasonCodes();
  const qc = useQueryClient();
  const [f, setF] = useState({ line: defaultLine, issue: "", reasonCode: "", action: "", owner: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const yesterday = format(addDays(parseISO(date), -1), "yyyy-MM-dd");
  const shown = useMemo(() => rows.filter((r) => r.date === date || r.date === yesterday).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id)), [rows, date, yesterday]);

  async function add() {
    if (!f.issue.trim()) return;
    setBusy(true);
    setErr("");
    try {
      const weekAgo = format(addDays(parseISO(date), -7), "yyyy-MM-dd");
      const repeat = f.reasonCode && rows.some((r) => r.reasonCode === f.reasonCode && (r.line || "") === f.line && r.date >= weekAgo && r.date < date) ? "Yes" : "";
      await saveRecord("dailylog", { date, line: f.line, issue: f.issue, reasonCode: f.reasonCode, action: f.action, owner: f.owner, repeat });
      await qc.invalidateQueries({ queryKey: recordsKey("dailylog") });
      setF({ ...f, issue: "", action: "" });
    } catch (e: any) {
      setErr(String(e && e.message ? e.message : e));
    }
    setBusy(false);
  }

  return (
    <div className="rounded border border-gray-200 bg-white p-4">
      <div className="mb-1 text-sm font-semibold text-gray-500">Daily quality log</div>
      <div className="mb-2 text-xs text-gray-500">One line per issue, each with a reason code and one action with an owner. Issues that come back within a week are flagged for the weekly review.</div>
      {shown.length === 0 ? (
        <div className="text-sm text-gray-500">Nothing logged for yesterday or today.</div>
      ) : (
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-gray-500"><th className="py-1">Day</th><th>Line</th><th>Issue</th><th>Reason code</th><th>Action</th><th>Owner</th><th></th></tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className="border-t border-gray-100 align-top">
                <td className="py-1 whitespace-nowrap">{dmy(r.date)}</td><td>{r.line}</td><td>{r.issue}</td><td>{r.reasonCode}</td><td>{r.action}</td><td>{r.owner}</td>
                <td>{r.repeat ? <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">repeat</span> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {err && <div className="mt-2 text-xs text-red-700">{err}</div>}
      <div className="huddle-controls mt-3 grid grid-cols-2 gap-2 border-t border-gray-100 pt-3 md:grid-cols-[120px_1fr_1fr_1fr_130px_auto]">
        {lines.length ? (
          <select className={box} value={f.line} onChange={(e) => setF({ ...f, line: e.target.value })}><option value="">Line</option>{lines.map((l) => <option key={l}>{l}</option>)}</select>
        ) : <input className={box} placeholder="Line" value={f.line} onChange={(e) => setF({ ...f, line: e.target.value })} />}
        <input className={box} placeholder="What happened" value={f.issue} onChange={(e) => setF({ ...f, issue: e.target.value })} />
        <select className={box} value={f.reasonCode} onChange={(e) => setF({ ...f, reasonCode: e.target.value })}><option value="">Reason code</option>{reasons.map((r) => <option key={r}>{r}</option>)}</select>
        <input className={box} placeholder="Action" value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })} />
        <input className={box} placeholder="Owner" value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })} />
        <button type="button" className="rounded px-4 py-2 text-sm text-white disabled:opacity-40" style={{ background: "var(--red-700,#8c1a1a)" }} disabled={busy || !f.issue.trim()} onClick={add}>Add</button>
      </div>
    </div>
  );
}
