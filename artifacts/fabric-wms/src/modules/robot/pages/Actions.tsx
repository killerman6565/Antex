import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { fmtDay, todayStr, type Config } from "../lib/calc";
import { usePermissions } from "@/lib/permissions";

export type ActionRow = { id: string; kind: "action" | "idea"; source: string; lineId: string; title: string; detail: string; owner: string; due: string; status: string; created: string; closed: string };

const inp = "h-8 w-full rounded border border-gray-300 bg-white px-2 text-sm";
const btn = "rounded border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-40";
const red = "#006600";
export const IDEA_STATUSES = ["new", "trying", "adopted", "dropped"];
const isOpen = (a: ActionRow) => (a.kind === "idea" ? a.status === "new" || a.status === "trying" : a.status === "open");

export default function Actions() {
  const { isAdmin } = usePermissions();
  const today = todayStr();
  const [cfg, setCfg] = useState<Config | null>(null);
  const [rows, setRows] = useState<ActionRow[]>([]);
  const [lineF, setLineF] = useState("");
  const [ownerF, setOwnerF] = useState("");
  const [kindF, setKindF] = useState<"" | "action" | "idea">("");
  const [stateF, setStateF] = useState<"open" | "closed" | "all">("open");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [form, setForm] = useState({ kind: "action" as "action" | "idea", title: "", detail: "", lineId: "", owner: "", due: "" });
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const load = async () => {
    try {
      const r = await api<{ actions: ActionRow[] }>("/ext/actions");
      setRows(r.actions);
    } catch (e: any) {
      setErr(e.message);
    }
  };
  useEffect(() => {
    api<Config>("/config").then(setCfg).catch((e) => setErr(e.message));
    load();
  }, []);

  const lineName = (id: string) => (id ? (cfg ? (cfg.lines.find((l) => l.id === id) || { name: id }).name : id) : "Whole factory");
  const owners = Array.from(new Set(rows.map((r) => r.owner.trim()).filter(Boolean))).sort();
  const overdue = (a: ActionRow) => a.kind === "action" && a.status === "open" && !!a.due && a.due < today;

  const shown = rows.filter(
    (a) =>
      (!lineF || a.lineId === lineF || (a.lineId === "" && lineF === "none")) &&
      (!ownerF || a.owner.trim().toLowerCase() === ownerF.toLowerCase()) &&
      (!kindF || a.kind === kindF) &&
      (stateF === "all" || (stateF === "open" ? isOpen(a) : !isOpen(a))) &&
      (!overdueOnly || overdue(a)),
  );

  const set = async (id: string, body: any) => {
    setErr("");
    setMsg("");
    try {
      await api("/ext/actions/" + id, { method: "PUT", body: JSON.stringify(body) });
      await load();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const add = async () => {
    setErr("");
    setMsg("");
    try {
      await api("/ext/actions", { method: "POST", body: JSON.stringify({ ...form, source: "manual", due: form.kind === "action" ? form.due : "" }) });
      setForm({ ...form, title: "", detail: "", due: "" });
      setMsg(form.kind === "idea" ? "Idea added." : "Action added.");
      await load();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const remove = async (a: ActionRow) => {
    if (!window.confirm('Delete "' + a.title + '"? This cannot be undone.')) return;
    try {
      await api("/ext/actions/" + a.id, { method: "DELETE" });
      await load();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  if (!cfg) return <div className="p-6 text-sm text-gray-500">{err || "Loading..."}</div>;

  return (
    <div className="max-w-5xl p-4 md:p-6">
      <h1 className="mb-1 text-xl font-semibold">Actions and ideas</h1>
      <p className="mb-3 text-sm text-gray-600">Things to do from the huddle, and ideas from the floor. Anyone can add and close an action. Ideas move from new to trying to adopted.</p>
      {err && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}
      {msg && <div className="mb-3 rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">{msg}</div>}

      <div className="mb-4 rounded border border-gray-200 bg-white p-3">
        <div className="mb-2 flex gap-1">
          {(["action", "idea"] as const).map((k) => (
            <button key={k} className={"rounded border px-3 py-1 text-sm " + (form.kind === k ? "text-white" : "bg-white")} style={form.kind === k ? { background: red, borderColor: red } : { borderColor: "#d1d5db" }} onClick={() => setForm({ ...form, kind: k })}>
              {k === "action" ? "Add action" : "Add idea"}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
          <label className="col-span-2 block text-xs text-gray-600">{form.kind === "action" ? "What needs to be done" : "The idea"}
            <input className={inp} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </label>
          <label className="block text-xs text-gray-600">Line
            <select className={inp} value={form.lineId} onChange={(e) => setForm({ ...form, lineId: e.target.value })}>
              <option value="">Whole factory</option>
              {cfg.lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </label>
          <label className="block text-xs text-gray-600">{form.kind === "action" ? "Owner" : "From"}
            <input className={inp} value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} />
          </label>
          {form.kind === "action" && (
            <label className="block text-xs text-gray-600">Due
              <input className={inp} type="date" value={form.due} onChange={(e) => setForm({ ...form, due: e.target.value })} />
            </label>
          )}
          <label className="col-span-2 block text-xs text-gray-600 md:col-span-4">Detail (optional)
            <input className={inp} value={form.detail} onChange={(e) => setForm({ ...form, detail: e.target.value })} />
          </label>
          <div className="flex items-end"><button className="rounded px-4 py-1.5 text-sm text-white disabled:opacity-40" style={{ background: red }} disabled={!form.title.trim()} onClick={add}>Add</button></div>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-end gap-3 text-xs text-gray-600">
        <label>Line<select className={inp + " block w-36"} value={lineF} onChange={(e) => setLineF(e.target.value)}><option value="">All lines</option>{cfg.lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}<option value="none">Whole factory</option></select></label>
        <label>Owner<select className={inp + " block w-36"} value={ownerF} onChange={(e) => setOwnerF(e.target.value)}><option value="">Everyone</option>{owners.map((o) => <option key={o} value={o}>{o}</option>)}</select></label>
        <label>Show<select className={inp + " block w-32"} value={kindF} onChange={(e) => setKindF(e.target.value as any)}><option value="">Both</option><option value="action">Actions</option><option value="idea">Ideas</option></select></label>
        <label>Status<select className={inp + " block w-32"} value={stateF} onChange={(e) => setStateF(e.target.value as any)}><option value="open">Open</option><option value="closed">Closed</option><option value="all">All</option></select></label>
        <label className="flex items-center gap-1 pb-1.5"><input type="checkbox" checked={overdueOnly} onChange={(e) => setOverdueOnly(e.target.checked)} /> Overdue only</label>
      </div>

      <div className="mb-4 space-y-2">
        {shown.length === 0 && <div className="rounded border border-gray-200 bg-white p-4 text-sm text-gray-500">Nothing here. Add an action or an idea above.</div>}
        {shown.map((a) => {
          const od = overdue(a);
          return (
            <div key={a.id} className="rounded border bg-white p-3" style={{ borderColor: od ? "#b91c1c" : "#e5e7eb" }}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-gray-300 px-2 py-0.5 text-[11px]  text-gray-600">{a.kind}</span>
                <span className={"font-medium " + (isOpen(a) ? "" : "text-gray-400 line-through")}>{a.title}</span>
                <span className="text-xs text-gray-500">{lineName(a.lineId)}{a.owner ? " · " + a.owner : ""}</span>
                {a.due ? <span className="text-xs font-medium" style={{ color: od ? "#b91c1c" : a.due === today && isOpen(a) ? "#d97706" : "#6b7280" }}>{od ? "Overdue, due " : "Due "}{fmtDay(a.due)}</span> : null}
                <span className="ml-auto flex items-center gap-2">
                  {a.kind === "action" ? (
                    a.status === "open" ? (
                      <>
                        <button className={btn} onClick={() => set(a.id, { status: "done" })}>Mark done</button>
                        <button className="text-xs underline text-gray-500" onClick={() => set(a.id, { status: "dropped" })}>Drop</button>
                      </>
                    ) : (
                      <>
                        <span className="text-xs text-gray-500">{a.status === "done" ? "Done" : "Dropped"}</span>
                        <button className="text-xs underline text-gray-500" onClick={() => set(a.id, { status: "open" })}>Reopen</button>
                      </>
                    )
                  ) : (
                    <select className="h-8 rounded border border-gray-300 bg-white px-2 text-sm" value={a.status} onChange={(e) => set(a.id, { status: e.target.value })}>
                      {IDEA_STATUSES.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
                    </select>
                  )}
                  {isAdmin && <button className="text-xs text-gray-400 underline" onClick={() => remove(a)}>Delete</button>}
                </span>
              </div>
              {a.detail ? <div className="mt-1 text-sm text-gray-600">{a.detail}</div> : null}
            </div>
          );
        })}
      </div>

      <div className="rounded border border-dashed border-gray-300 bg-white p-4 text-sm text-gray-500">
        <b className="text-gray-700">5S audit: coming.</b> The paper checklist will be added here once it has been photographed.
      </div>
    </div>
  );
}
