import { useState } from "react";
import { Btn, Card, Notice, useLoad } from "@/components/erp";
import { axApi, send, fmtDateTime } from "../shared";
import { WeeklyBackup } from "../backup";

type Info = { dir: string; keep: number; note: string; rows: { name: string; bytes: number; at: string; kind: "nightly" | "manual" }[] };
const size = (b: number) => (b > 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB");

/** Server backups: list, back up now, download. Mount it in Settings, Admin (administrators only). Also keeps the Friday browser download. */
export function BackupCard() {
  const { data, err, reload } = useLoad<Info>(() => axApi("/admin/backups"), []);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(""); const [bad, setBad] = useState("");
  const run = async () => { setBusy(true); setBad(""); setMsg(""); try { const r: any = await axApi("/admin/backups/run", send("POST", {})); setMsg("Backup made: " + r.name + " (" + size(r.bytes) + ", " + r.rows + " rows)."); reload(); } catch (e: any) { setBad(e.message || "The backup did not work."); } finally { setBusy(false); } };
  return (
    <Card title="Backups">
      <p className="text-sm text-gray-700">The server saves everything once a night (after 02:00) and keeps the newest {data?.keep ?? 14} of each kind. Download a copy now and then and keep it somewhere that is not this server.</p>
      {data && <p className="mt-1 text-xs text-gray-600"><span className="break-all">{data.note} Folder: {data.dir}</span></p>}
      <div className="mt-3"><Btn onClick={run} disabled={busy}>{busy ? "Backing up..." : "Back up now"}</Btn></div>
      {msg && <Notice kind="ok">{msg}</Notice>}
      {(bad || err) && <Notice>{bad || err}</Notice>}
      {data && (data.rows.length === 0 ? <p className="mt-3 text-sm text-gray-600">No backups yet.</p> : (
        <ul className="mt-3 divide-y divide-gray-100 rounded border border-gray-200 text-sm">
          {data.rows.map((r) => <li key={r.name} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"><span>{fmtDateTime(r.at)} <span className="text-gray-600">({r.kind === "nightly" ? "night" : "by hand"}, {size(r.bytes)})</span></span><a href={"/api/ax/admin/backups/" + r.name} download className="inline-flex min-h-[40px] pointer-coarse:min-h-12 items-center rounded border border-gray-300 px-3 font-medium hover:bg-gray-50">Download</a></li>)}
        </ul>
      ))}
      <div className="mt-3 text-xs text-gray-700"><WeeklyBackup /></div>
    </Card>
  );
}
