import { useState } from "react";
import { PageHead, Notice, Table, Btn, Card, inputCls } from "@/components/erp";

// Load a clock file: the CSV from the clocking system with the employee (name or clock number), the date, and the times in and out. Someone with no clock record on a day in the
// file is absent, someone who clocked in after the shift started is late by those minutes, and the roll call and each line's efficiency are worked out again. If any row is wrong
// nothing is loaded and each problem is listed with its row.
export default function ClockImport() {
  const [file, setFile] = useState<File | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [bad, setBad] = useState<{ row: number; error: string }[]>([]); const [days, setDays] = useState<any[]>([]);
  const go = async () => {
    if (!file) return; setBusy(true); setErr(""); setBad([]); setDays([]);
    try {
      const r = await fetch("/api/people/clock-import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ csv: await file.text() }) });
      const j = await r.json();
      if (!r.ok) { setErr(j.error || j.message || "The import failed."); setBad(j.rejected || []); } else setDays(j.days);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Clock file" sub="Roll call from the clocking system." />
      <Card title="Load a clock file" className="mb-4">
        <p className="mb-3 text-sm text-gray-600">Columns: Employee (or Name), Date, In, Out. A Clock No column also works. Dates as 2026-11-16 or 16/11/2026, times as 07:05.</p>
        <div className="flex items-end gap-3"><input aria-label="Clock file" type="file" accept=".csv,.txt" className={inputCls + " !w-72"} onChange={(e) => setFile(e.target.files && e.target.files[0])} /><Btn onClick={go} disabled={!file || busy}>{busy ? "Loading..." : "Load the file"}</Btn></div>
      </Card>
      <Notice>{err}</Notice>
      {bad.length > 0 && <ul className="mb-3 list-disc pl-6 text-sm text-red-800" data-testid="clock-problems">{bad.slice(0, 30).map((b) => <li key={b.row + b.error}>Row {b.row}: {b.error}</li>)}</ul>}
      {days.length > 0 && <Table head={["Day", "Present", "Late", "Absent"]}>{days.map((d) => <tr key={d.day} className="border-t border-gray-100" data-testid="clock-day"><td className="p-2 font-medium">{d.day}</td><td className="p-2">{d.present}</td><td className="p-2">{d.late}</td><td className="p-2">{d.absent}</td></tr>)}</Table>}
    </div>
  );
}
