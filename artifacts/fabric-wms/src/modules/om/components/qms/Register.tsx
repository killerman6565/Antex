import { useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/modules/om/contexts/AuthContext";
import { deleteRecord, fieldCls, recordsKey, saveRecord, usePeople, useRecords, type Rec, type RegisterKind } from "./qmsApi";

export type Col = {
  key: string;
  label: string;
  type?: "text" | "select" | "date" | "number" | "area" | "person";
  options?: string[];
  inTable?: boolean; // shown as a column of the table (default true)
  wide?: boolean; // the form puts it on a full row
  hint?: string;
  pill?: boolean; // shown as a coloured label
  head?: string; // a shorter heading for the table
};

// Colours for the labels: the maturity levels of the control points (a heat map from red to green), the document statuses, and the
// training and RACI values.
export const pillCls = (s: string): string =>
  s === "Not in place" || s === "Critical" ? "bg-red-100 text-red-900"
    : s === "Done" || s === "Not trained" || s === "Uncontrolled" ? "bg-orange-100 text-orange-900"
    : s === "Documented" || s === "In training" || s === "Draft" || s === "Mixed" ? "bg-amber-100 text-amber-900"
    : s === "Recorded" || s === "Approved" || s === "Customer form" || s === "Trained" || s === "A" || s === "A/R" ? "bg-green-100 text-green-900"
    : s === "Reviewed" ? "bg-green-100 text-green-900"
    : s === "Fed back" || s === "In place" ? "bg-green-200 text-green-950"
    : "bg-gray-100 text-gray-700";

function optionsOf(c: Col): { value: string; label: string }[] {
  return (c.options || []).map((o) => ({ value: o, label: o }));
}

export function cellText(c: Col, row: Rec): ReactNode {
  const v = String(row[c.key] || "");
  if (c.pill) return v ? <span className={"rounded px-2 py-0.5 text-xs font-medium " + pillCls(v)}>{v}</span> : <span className="text-muted-foreground">-</span>;
  if (c.type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v.slice(8, 10) + "/" + v.slice(5, 7) + "/" + v.slice(0, 4);
  return v;
}

// One table for every simple list in the QMS (control points, documents, KPIs, training, audits and so on): a search box, the rows, a
// form to add or change one. Lists with their own rules add columns of their own through `extra`.
export function Register({
  kind, cols, addLabel = "Add", intro, filterKey, extra, empty, defaults,
}: {
  kind: RegisterKind;
  cols: Col[];
  addLabel?: string;
  intro?: ReactNode;
  filterKey?: string;
  extra?: { label: string; render: (row: Rec, rows: Rec[]) => ReactNode }[];
  empty?: string;
  defaults?: Record<string, string>;
}) {
  const { data: rows = [], isLoading, error } = useRecords(kind);
  const people = usePeople();
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const qc = useQueryClient();
  const { toast } = useToast();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("");
  const [edit, setEdit] = useState<Record<string, string> | null>(null);
  const [editId, setEditId] = useState<number | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  const filterCol = cols.find((c) => c.key === filterKey);
  const filterOpts = filterCol ? (optionsOf(filterCol).length ? optionsOf(filterCol) : Array.from(new Set(rows.map((r) => String(r[filterCol.key] || "")).filter(Boolean))).map((v) => ({ value: v, label: v }))) : [];
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => (!filter || r[filterKey || ""] === filter) && (!needle || cols.some((c) => String(r[c.key] || "").toLowerCase().includes(needle))));
  }, [rows, q, filter, filterKey, cols]);

  const open = (row?: Rec) => {
    const base: Record<string, string> = {};
    for (const c of cols) base[c.key] = row ? String(row[c.key] || "") : (defaults && defaults[c.key]) || "";
    setEdit(base);
    setEditId(row ? row.id : undefined);
  };

  async function save() {
    if (!edit) return;
    setBusy(true);
    try {
      await saveRecord(kind, edit, editId);
      await qc.invalidateQueries({ queryKey: recordsKey(kind) });
      setEdit(null);
      toast({ title: "Saved" });
    } catch (e: any) {
      toast({ title: "Could not save", description: String(e && e.message ? e.message : e), variant: "destructive" });
    }
    setBusy(false);
  }
  async function remove() {
    if (!editId || !window.confirm("Delete this row permanently?")) return;
    setBusy(true);
    try {
      await deleteRecord(kind, editId);
      await qc.invalidateQueries({ queryKey: recordsKey(kind) });
      setEdit(null);
    } catch (e: any) {
      toast({ title: "Could not delete", description: String(e && e.message ? e.message : e), variant: "destructive" });
    }
    setBusy(false);
  }

  const tableCols = cols.filter((c) => c.inTable !== false);
  return (
    <div className="space-y-3">
      {intro && <div className="text-sm text-muted-foreground">{intro}</div>}
      <datalist id="qms-people">{people.map((p) => <option key={p} value={p} />)}</datalist>
      <div className="flex flex-wrap items-center gap-2">
        <input className="h-9 w-56 rounded-md border border-input bg-background px-3 text-sm" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        {filterCol && (
          <select className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">All {filterCol.label.toLowerCase()}s</option>
            {filterOpts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        )}
        <span className="text-xs text-muted-foreground">{shown.length} of {rows.length}</span>
        <Button type="button" size="sm" className="ml-auto gap-1.5" onClick={() => open()}><Plus className="h-4 w-4" /> {addLabel}</Button>
      </div>
      {error && <div className="rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{(error as Error).message}</div>}
      <div className="overflow-x-auto rounded border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs  text-muted-foreground">
            <tr>
              {tableCols.map((c) => <th key={c.key} className="p-2">{c.head || c.label}</th>)}
              {(extra || []).map((x) => <th key={x.label} className="p-2">{x.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className="cursor-pointer border-t align-top hover:bg-muted/40" onClick={() => open(r)}>
                {tableCols.map((c) => <td key={c.key} className="p-2">{cellText(c, r)}</td>)}
                {(extra || []).map((x) => <td key={x.label} className="p-2">{x.render(r, rows)}</td>)}
              </tr>
            ))}
            {!isLoading && shown.length === 0 && (
              <tr><td className="p-4 text-center text-muted-foreground" colSpan={tableCols.length + (extra || []).length}>{empty || "Nothing here yet."}</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editId ? "Change this row" : addLabel}</DialogTitle>
            <DialogDescription>Changes are saved for everyone as soon as you press Save.</DialogDescription>
          </DialogHeader>
          {edit && (
            <div className="grid gap-3 md:grid-cols-2">
              {cols.map((c) => {
                const v = edit[c.key] || "";
                const set = (val: string) => setEdit({ ...edit, [c.key]: val });
                const full = c.wide || c.type === "area";
                return (
                  <label key={c.key} className={"text-xs font-medium " + (full ? "md:col-span-2" : "")}>
                    {c.label}
                    {c.hint && <span className="ml-1 font-normal text-muted-foreground">{c.hint}</span>}
                    {c.type === "area" ? (
                      <textarea className={fieldCls} rows={4} value={v} onChange={(e) => set(e.target.value)} />
                    ) : c.type === "select" ? (
                      <select className={fieldCls} value={v} onChange={(e) => set(e.target.value)}>
                        <option value="">-</option>
                        {optionsOf(c).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        {v && !optionsOf(c).some((o) => o.value === v) && <option value={v}>{v}</option>}
                      </select>
                    ) : (
                      <input className={fieldCls} list={c.type === "person" ? "qms-people" : undefined} type={c.type === "date" ? "date" : c.type === "number" ? "number" : "text"} value={v} onChange={(e) => set(e.target.value)} />
                    )}
                  </label>
                );
              })}
            </div>
          )}
          <DialogFooter className="gap-2 sm:justify-between">
            <div>{editId && isAdmin && <Button type="button" variant="outline" className="text-red-700" disabled={busy} onClick={remove}>Delete</Button>}</div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => setEdit(null)}>Cancel</Button>
              <Button type="button" disabled={busy} onClick={save}>{busy ? "Saving..." : "Save"}</Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
