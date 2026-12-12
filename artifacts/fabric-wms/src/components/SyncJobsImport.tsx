import { useState } from "react";
import { readXlsx } from "@/lib/xlsxLite";

// Load a Sync "JobMasterTracking" export (CSV or XLSX) so a factory can run our floor and insight layer on top of Sync. One row for each job and colour; a job already here is updated,
// not duplicated, so the same file can be loaded again after Sync changes. If any row is wrong nothing is loaded and each problem is listed with its row number.
export function SyncJobsImport() {
  const [customer, setCustomer] = useState(""); const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [ok, setOk] = useState(""); const [bad, setBad] = useState<{ row: number; error: string }[]>([]);
  const go = async () => {
    if (!file) return; setBusy(true); setErr(""); setOk(""); setBad([]);
    try {
      let body: any = { customer };
      if (/\.xlsx$/i.test(file.name)) {
        const grid = await readXlsx(await file.arrayBuffer());
        const head = grid[0] || []; body.rows = grid.slice(1).filter((r) => r.some((c) => String(c ?? "").trim() !== "")).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
      } else body.csv = await file.text();
      const r = await fetch("/api/om/import/sync-jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) { setErr(j.error || "The import failed."); setBad(j.rejected || []); } else setOk(j.created + " jobs created and " + j.updated + " updated, from " + j.rows + " rows.");
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="mb-4 rounded border border-gray-200 bg-white p-4" data-testid="sync-import">
      <h2 className="mb-1 text-base font-semibold">Jobs from Sync</h2>
      <p className="mb-3 text-sm text-gray-600">Choose the JobMasterTracking file (CSV or Excel). If it has no Customer column, say which customer it is for.</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">File<input aria-label="Sync file" type="file" accept=".csv,.xlsx,.txt" className="block text-sm" onChange={(e) => setFile(e.target.files && e.target.files[0])} /></label>
        <label className="text-sm">Customer (if the file has none)<input aria-label="Sync customer" className="block h-8 rounded border border-gray-300 px-2 text-sm" value={customer} onChange={(e) => setCustomer(e.target.value)} /></label>
        <button className="rounded bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-50" disabled={!file || busy} onClick={go}>{busy ? "Loading..." : "Load the jobs"}</button>
      </div>
      {err && <div className="mt-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}
      {ok && <div className="mt-3 rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800" data-testid="sync-ok">{ok}</div>}
      {bad.length > 0 && <ul className="mt-2 list-disc pl-6 text-sm text-red-800" data-testid="sync-problems">{bad.slice(0, 30).map((b) => <li key={b.row + b.error}>Row {b.row}: {b.error}</li>)}</ul>}
    </div>
  );
}
