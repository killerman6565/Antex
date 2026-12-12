import { useEffect, useState } from "react";
import { usePermissions } from "@/lib/permissions";

// Antex owns its data. When an administrator ticks this on a computer, the first time the app opens on or after each Friday it saves the whole
// database as one JSON file to that computer's Downloads folder. shortcut: browser download only (no folder choice, no restore screen); upgrade if Antex wants a scheduled server copy.
const KEY_ON = "ax.backup.on", KEY_LAST = "ax.backup.last";
const weekStart = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 2) % 7)); return x; }; // the most recent Friday

export function WeeklyBackup() {
  const { isAdmin } = usePermissions(); const [on, setOn] = useState(() => localStorage.getItem(KEY_ON) === "1"); const [note, setNote] = useState("");
  useEffect(() => {
    if (!isAdmin || !on) return;
    const last = Number(localStorage.getItem(KEY_LAST) || 0);
    if (last >= weekStart(new Date()).getTime()) return;
    (async () => {
      try {
        const r = await fetch("/api/ax/admin/export-all.json"); if (!r.ok) throw new Error("The backup could not be made (" + r.status + ").");
        const url = URL.createObjectURL(await r.blob()); const a = document.createElement("a");
        a.href = url; a.download = "antex-backup-" + new Date().toISOString().slice(0, 10) + ".json"; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
        localStorage.setItem(KEY_LAST, String(Date.now())); setNote("Backup saved to Downloads.");
      } catch (e: any) { setNote(e.message || "The backup could not be made."); }
    })();
  }, [isAdmin, on]);
  if (!isAdmin) return null;
  return (
    <label className="inline-flex items-center gap-2">
      <input type="checkbox" checked={on} onChange={(e) => { localStorage.setItem(KEY_ON, e.target.checked ? "1" : "0"); setOn(e.target.checked); }} />
      Save a backup to this computer every Friday{note ? " (" + note + ")" : ""}
    </label>
  );
}
