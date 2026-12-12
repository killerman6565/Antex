import { useState } from "react";
import { Btn, Card, Notice, Table, useLoad, fmtDate } from "@/components/erp";
import { rootApi, send } from "@/lib/erpApi";

// Settings, Backups: a full backup is made every Friday evening and kept; make one now, download any of them. Restoring is a developer step (scripts/restore-backup.mjs) and is described below.
type Row = { id: number; kind: string; startedAt: string; finishedAt: string | null; status: string; fileName: string; location: string; bytes: number; tables: number; rows: number; error: string; by: string };
const mb = (n: number) => (n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " kB");
export default function BackupsSettings() {
  const d = useLoad<{ storage: string; weekly: boolean; lastOkDaysAgo: number | null; stale: boolean; running: boolean; rows: Row[] }>(() => rootApi("/backup/list"), []);
  const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  const run = async () => { setErr(""); setMsg(""); try { await rootApi("/backup/run", send("POST", {})); setMsg("Backup started. It takes a few seconds to a minute."); for (let i = 0; i < 60; i++) { await new Promise((r) => setTimeout(r, 1500)); const x = await rootApi("/backup/list"); if (!x.running) break; } d.reload(); } catch (e: any) { setErr(e.message); } };
  const x = d.data;
  return (
    <div data-testid="backups-settings">
      <Notice>{err || d.err}</Notice>{msg && <Notice kind="ok">{msg}</Notice>}
      {x && <Card title="Backups" className="mb-4">
        <p className="mb-2 text-sm">{x.weekly ? "A backup is made every Friday from 18:00 and the last 8 are kept (Settings, Business rules, Backups)." : "The weekly backup is switched off."} Kept in: <b>{x.storage}</b>.</p>
        <p className={"mb-3 rounded p-2 text-sm " + (x.stale ? "bg-red-50 text-red-800" : "bg-green-50 text-green-800")} data-testid="backup-state">{x.lastOkDaysAgo === null ? "No backup has been made yet." : x.lastOkDaysAgo === 0 ? "The last backup was made today." : "The last backup was " + x.lastOkDaysAgo + " days ago." + (x.stale ? " That is too long: make one now and check the weekly backup is on." : "")}</p>
        <Btn onClick={run} disabled={x.running} data-testid="backup-now">{x.running ? "A backup is running" : "Back up now"}</Btn>
      </Card>}
      <Table head={["Made", "Kind", "Size", "Tables", "Rows", "Result", ""]} empty="No backups yet.">
        {(x ? x.rows : []).map((r) => <tr key={r.id} className="border-t border-gray-100" data-testid="backup-row"><td className="p-2 text-xs">{fmtDate(r.startedAt)} {new Date(r.startedAt).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" })}</td><td className="p-2 text-xs">{r.kind === "weekly" ? "Weekly" : "By hand"}{r.by ? ", " + r.by : ""}</td><td className="p-2 text-xs">{r.status === "ok" ? mb(r.bytes) : ""}</td><td className="p-2">{r.status === "ok" ? r.tables : ""}</td><td className="p-2">{r.status === "ok" ? r.rows.toLocaleString("en-ZA") : ""}</td><td className={"p-2 text-xs " + (r.status === "failed" ? "text-red-700" : "")}>{r.status === "ok" ? "Done" : r.status === "running" ? "Running" : "Failed: " + r.error}</td><td className="p-2 text-xs">{r.status === "ok" && <a className="text-primary underline" href={"/api/backup/" + r.id + "/download"} data-testid="backup-download">Download</a>}</td></tr>)}
      </Table>
      <Card title="If you ever need to restore" className="mt-4">
        <ol className="list-decimal space-y-1 pl-5 text-sm text-gray-700"><li>Download the backup you want.</li><li>A developer runs <code className="rounded bg-gray-100 px-1">node scripts/restore-backup.mjs the-file.ndjson.gz --yes</code> against the database. It replaces the data, rolls back if anything is wrong, and checks every table's row count.</li><li>Start the app again.</li></ol>
        <p className="mt-2 text-xs text-gray-600">A backup holds the data in the database. Uploaded photos and documents are stored separately and are not in it. Keep a downloaded copy somewhere other than this server now and then, so one failure cannot take both.</p>
      </Card>
    </div>
  );
}
