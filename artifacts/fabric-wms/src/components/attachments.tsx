import { useCallback, useEffect, useRef, useState } from "react";
import { uploadFile, storedFileUrl } from "@/lib/uploadFile";

// Files attached to a record: a job, a PO, a style, an invoice ... Use it as <Attachments entity="job" entityId={order.id} />.
// The file is stored once and listed against the record; anyone signed in can add or remove one (every change is in the audit log).

type Item = { id: number; filename: string; mime: string; size: number; objectPath: string; uploadedBy: string; at: string };

const kb = (n: number) => (n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");
const dmy = (iso: string) => (iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : "");

export function Attachments({ entity, entityId, title = "Documents" }: { entity: string; entityId: string | number; title?: string }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const id = String(entityId);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/attachments?entity=" + encodeURIComponent(entity) + "&entityId=" + encodeURIComponent(id));
      if (!r.ok) throw new Error("The documents could not be loaded.");
      const j = await r.json();
      setItems(j.attachments || []);
    } catch (e: any) {
      setErr(e.message || "The documents could not be loaded.");
      setItems([]);
    }
  }, [entity, id]);
  useEffect(() => { load(); }, [load]);

  const add = async (file: File | undefined) => {
    if (!file) return;
    setErr("");
    setBusy(true);
    try {
      const up = await uploadFile(file);
      const r = await fetch("/api/attachments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ entity, entityId: id, ...up }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "The document could not be saved.");
      await load();
    } catch (e: any) {
      setErr(e.message || "The document could not be saved.");
    } finally {
      setBusy(false);
      if (pick.current) pick.current.value = "";
    }
  };

  const remove = async (a: Item) => {
    if (!window.confirm("Remove " + a.filename + " from this record?")) return;
    setErr("");
    try {
      const r = await fetch("/api/attachments/" + a.id, { method: "DELETE" });
      if (!r.ok) throw new Error("The document could not be removed.");
      await load();
    } catch (e: any) {
      setErr(e.message || "The document could not be removed.");
    }
  };

  return (
    <div className="rounded border border-gray-200 bg-white p-3 text-sm" data-testid={"attachments-" + entity}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="font-semibold">{title}</div>
        <div>
          <input ref={pick} type="file" className="hidden" onChange={(e) => add(e.target.files?.[0])} />
          <button className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-40" disabled={busy} onClick={() => pick.current?.click()}>
            {busy ? "Uploading..." : "Add a file"}
          </button>
        </div>
      </div>
      {err && <div className="mb-2 rounded border border-red-300 bg-red-50 p-2 text-xs text-red-800">{err}</div>}
      {items === null ? (
        <div className="text-xs text-gray-500">Loading...</div>
      ) : items.length === 0 ? (
        <div className="text-xs text-gray-500">No documents yet.</div>
      ) : (
        <ul className="divide-y divide-gray-100">
          {items.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
              <a className="font-medium underline" href={storedFileUrl(a.objectPath)} target="_blank" rel="noreferrer">{a.filename}</a>
              <span className="text-xs text-gray-500">{kb(a.size)} · {a.uploadedBy || "unknown"} · {dmy(a.at)}</span>
              <button className="text-xs text-gray-500 underline hover:text-red-700" onClick={() => remove(a)}>Remove</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
