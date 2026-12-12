import { omFetch } from "@/modules/om/lib/omFetch";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useAuth } from "@/modules/om/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfig, CONFIG_KEY, type AppConfig, type AppSettings, type CfgItem } from "@/modules/om/hooks/use-config";
import { useOrders } from "@/modules/om/hooks/use-orders";
import { toSteps, finishDays, type ConfigStep } from "@/modules/om/lib/criticalPath";
import { readXlsx } from "@/modules/om/lib/xlsxLite";
import { parsePlanningWorkbook, type PlanRow } from "@/modules/om/lib/planningWorkbook";
import { DEFAULT_LATE_REASONS, KNOCK_ON_REASON } from "@/modules/om/lib/lateReasons";
import { SettingsLink } from "@/components/settings-link";

async function send(method: string, path: string, body?: unknown): Promise<AppConfig> {
  const r = await omFetch(path, {
    method,
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.message || "Request failed");
  return data;
}

function useSave() {
  const qc = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: (v: { method: string; path: string; body?: unknown }) => send(v.method, v.path, v.body),
    onSuccess: (data) => {
      qc.setQueryData(CONFIG_KEY, data);
      toast({ title: "Saved" });
    },
    onError: (e: Error) => toast({ title: "Could not save", description: e.message, variant: "destructive" }),
  });
}

function NameList({ kind, items, help }: { kind: "customers" | "lines"; items: CfgItem[]; help: string }) {
  const [del, setDel] = useState<CfgItem | null>(null);
  const [typed, setTyped] = useState("");
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data: orders = [] } = useOrders();
  const remove = useMutation({
    mutationFn: (it: CfgItem) => send("DELETE", "/api/config/customers/" + it.id + "?confirm=" + encodeURIComponent(it.name)),
    onSuccess: (data: any) => {
      qc.setQueryData(CONFIG_KEY, data);
      qc.invalidateQueries();
      toast({ title: "Customer deleted", description: data.deletedCustomer + " and " + data.deletedOrders + " orders were deleted." });
      setDel(null);
      setTyped("");
    },
    onError: (e: Error) => toast({ title: "Could not delete", description: e.message, variant: "destructive" }),
  });
  const delCount = del ? (orders as any[]).filter((o) => o.client === del.name).length : 0;
  // Merge a duplicate customer into another. Its orders move across and the duplicate is removed.
  const [mergeFrom, setMergeFrom] = useState<CfgItem | null>(null);
  const [mergeInto, setMergeInto] = useState("");
  const merge = useMutation({
    mutationFn: (v: { from: CfgItem; into: number }) => send("POST", "/api/config/customers/" + v.from.id + "/merge", { intoId: v.into }),
    onSuccess: (data: any) => {
      qc.setQueryData(CONFIG_KEY, data);
      qc.invalidateQueries();
      toast({ title: "Customers merged", description: data.merged.from + " is now " + data.merged.to + ". " + data.merged.orders + " orders moved." });
      setMergeFrom(null);
      setMergeInto("");
    },
    onError: (e: Error) => toast({ title: "Could not merge", description: e.message, variant: "destructive" }),
  });
  const mergeCount = mergeFrom ? (orders as any[]).filter((o) => o.client === mergeFrom.name).length : 0;
  // Names that differ only by case, spaces or punctuation (for example "Karoo Outfitters" and "Karoo Outfitters.") are probably the same customer.
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const dupOf = (it: CfgItem) => (kind === "customers" ? items.find((o) => o.id !== it.id && norm(o.name) === norm(it.name)) : undefined);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground max-w-2xl">{help}</p>
      <p className="text-sm text-muted-foreground">
        <SettingsLink tab={kind}>{kind === "lines" ? "Add or edit production lines in Settings." : "Add or edit customers in Settings."}</SettingsLink>
      </p>
      <ul className="divide-y rounded-lg border bg-card max-w-md">
        {items.map((it) => (
          <li key={it.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
            <span className={it.active ? "" : "text-muted-foreground line-through"}>
              {it.name}
              {dupOf(it) && <span className="ml-2 rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800" title={"Looks like " + dupOf(it)!.name}>possible duplicate</span>}
            </span>
            <div className="flex gap-2">
            {kind === "customers" && (
              <Button variant="outline" size="sm" onClick={() => { setMergeFrom(it); setMergeInto(dupOf(it) ? String(dupOf(it)!.id) : ""); }} data-testid={"button-merge-customer-" + it.id}>
                Merge
              </Button>
            )}
            {kind === "customers" && (
              <Button variant="outline" size="sm" className="text-red-700 hover:bg-red-50" onClick={() => { setDel(it); setTyped(""); }} data-testid={"button-delete-customer-" + it.id}>
                Delete
              </Button>
            )}
            </div>
          </li>
        ))}
      </ul>
      {mergeFrom && (
        <div className="max-w-md space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm" data-testid="merge-customer-panel">
          <div className="font-semibold text-amber-900">Merge {mergeFrom.name} into another customer</div>
          <p className="text-amber-950">
            Its {mergeCount} orders move to the customer you choose, and {mergeFrom.name} is removed from the list. Use this for a customer entered twice. Nothing else is deleted.
          </p>
          <label className="block text-xs font-medium text-amber-950">
            Keep this customer
            <select className="mt-1 block w-full rounded-md border border-input bg-white px-2 py-2 text-sm" value={mergeInto} onChange={(e) => setMergeInto(e.target.value)} data-testid="select-merge-into">
              <option value="">Choose...</option>
              {items.filter((o) => o.id !== mergeFrom.id).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </label>
          <div className="flex gap-2">
            <Button disabled={!mergeInto || merge.isPending} onClick={() => merge.mutate({ from: mergeFrom, into: Number(mergeInto) })} data-testid="button-confirm-merge">
              {merge.isPending ? "Merging..." : "Merge customers"}
            </Button>
            <Button variant="outline" onClick={() => { setMergeFrom(null); setMergeInto(""); }}>Cancel</Button>
          </div>
        </div>
      )}
      {del && (
        <div className="max-w-md space-y-3 rounded-lg border border-red-300 bg-red-50 p-4 text-sm" data-testid="delete-customer-panel">
          <div className="font-semibold text-red-800">Delete {del.name} permanently?</div>
          <p className="text-red-900">
            This deletes the customer and its {delCount} orders, with their critical path dates, approvals, readiness checks and documents. Dashboards, reports and capacity figures will no longer include them. It cannot be undone. Deactivate the customer instead if you may need the history.
          </p>
          <label className="block text-xs font-medium text-red-900">
            Type <span className="font-mono">{del.name}</span> to confirm
            <Input className="mt-1 bg-white" value={typed} onChange={(e) => setTyped(e.target.value)} data-testid="input-confirm-delete" />
          </label>
          <div className="flex gap-2">
            <Button variant="destructive" disabled={typed !== del.name || remove.isPending} onClick={() => remove.mutate(del)} data-testid="button-confirm-delete">
              {remove.isPending ? "Deleting..." : "Delete permanently"}
            </Button>
            <Button variant="outline" onClick={() => { setDel(null); setTyped(""); }}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  );
}

const STAGES = ["Briefing", "Fit", "PPS", "Production"];

function StepsEditor({ steps, openCustom }: { steps: ConfigStep[]; openCustom: number }) {
  const [rows, setRows] = useState<ConfigStep[]>(steps);
  const [dirty, setDirty] = useState(false);
  const save = useSave();
  useEffect(() => {
    if (!dirty) setRows(steps);
  }, [steps, dirty]);

  const upd = (i: number, patch: Partial<ConfigStep>) => {
    setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
    setDirty(true);
  };
  const move = (i: number, d: number) => {
    setRows((r) => {
      const j = i + d;
      if (j < 0 || j >= r.length) return r;
      const c = r.slice();
      [c[i], c[j]] = [c[j], c[i]];
      return c;
    });
    setDirty(true);
  };
  const remove = (i: number) => {
    if (rows[i].isDispatch) return;
    if (!window.confirm("Remove this step from the template? Orders keep any dates already saved for it.")) return;
    setRows((r) => r.filter((_, j) => j !== i));
    setDirty(true);
  };
  const add = () => {
    const stem = rows.length ? rows[rows.length - 1].stem : "Briefing";
    setRows((r) => [...r, { key: "", stem, name: "", leadDays: 0, critical: true, daysBeforeDispatch: null, qtyDependent: false, canSkip: false, isDispatch: false, needsOutcome: false, needsLateReason: false, needsReadiness: false, usesProductionDays: false, skipOnRepeat: false }]);
    setDirty(true);
  };
  const setDispatch = (i: number) => {
    setRows((r) => r.map((x, j) => (j === i ? { ...x, isDispatch: true, critical: true, daysBeforeDispatch: null } : { ...x, isDispatch: false })));
    setDirty(true);
  };

  const total = useMemo(() => {
    const st = toSteps(rows);
    const f = finishDays(st);
    const d = st.find((s) => s.isDispatch);
    return d ? f[d.no] : 0;
  }, [rows]);
  const stages = Array.from(new Set([...STAGES, ...rows.map((r) => r.stem)]));
  const cell = "px-2 py-1.5";

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground max-w-3xl">
        Critical steps run one after the other. Each finishes after its lead time, counted from the critical step above it. Parallel steps are timed back from dispatch. Saving applies to new orders. Every order that already exists keeps the template it had before, so its dates do not move. Use "Apply to open orders" to move them across. Dates already saved on orders stay with their step.
      </p>
      <div className="text-sm">
        Total lead time from first step to dispatch: <span className="font-mono font-semibold">{total} days</span>
      </div>
      <datalist id="cp-stages">
        {stages.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground border-b">
              <th className={cell}>#</th>
              <th className={cell}>Stage</th>
              <th className={cell}>Step</th>
              <th className={cell}>Lead days</th>
              <th className={cell}>Timing</th>
              <th className={cell}>Days before dispatch</th>
              <th className={cell}>Can skip</th>
              <th className={cell}>Dispatch</th>
              <th className={cell}>Pass or fail</th>
              <th className={cell}>Late reason</th>
              <th className={cell}>Readiness gate</th>
              <th className={cell} title="The lead time is the order's expected production days (used by Sewing end)">Production days</th>
              <th className={cell} title="Left off the critical path when an order is marked Repeat style">Not on repeat style</th>
              <th className={cell}></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={(r.key || "new") + i} className="border-t">
                <td className={cell + " font-mono text-muted-foreground"}>{i + 1}</td>
                <td className={cell}>
                  <Input list="cp-stages" className="h-8 w-32" value={r.stem} onChange={(e) => upd(i, { stem: e.target.value })} />
                </td>
                <td className={cell}>
                  <Input className="h-8 min-w-[220px]" value={r.name} onChange={(e) => upd(i, { name: e.target.value })} placeholder="Step name" />
                </td>
                <td className={cell}>
                  <Input type="number" min={0} max={365} className="h-8 w-20 font-mono" value={r.leadDays} onChange={(e) => upd(i, { leadDays: Number(e.target.value) })} />
                </td>
                <td className={cell}>
                  <select
                    className="h-8 rounded-md border border-input bg-background px-2 text-sm"
                    value={r.critical ? "chain" : "parallel"}
                    disabled={r.isDispatch}
                    onChange={(e) => upd(i, e.target.value === "chain" ? { critical: true, daysBeforeDispatch: null } : { critical: false, daysBeforeDispatch: r.daysBeforeDispatch ?? 14 })}
                  >
                    <option value="chain">Critical chain</option>
                    <option value="parallel">Parallel</option>
                  </select>
                </td>
                <td className={cell}>
                  {r.critical ? (
                    <span className="text-muted-foreground">n/a</span>
                  ) : (
                    <Input type="number" min={0} max={365} className="h-8 w-20 font-mono" value={r.daysBeforeDispatch ?? 0} onChange={(e) => upd(i, { daysBeforeDispatch: Number(e.target.value) })} />
                  )}
                </td>
                <td className={cell}>
                  <input type="checkbox" checked={r.canSkip} onChange={(e) => upd(i, { canSkip: e.target.checked })} />
                </td>
                <td className={cell}>
                  <input type="radio" name="cp-dispatch" checked={r.isDispatch} disabled={!r.critical} onChange={() => setDispatch(i)} />
                </td>
                <td className={cell}>
                  <input type="checkbox" checked={!!r.needsOutcome} onChange={(e) => upd(i, { needsOutcome: e.target.checked })} />
                </td>
                <td className={cell}>
                  <input type="checkbox" checked={!!r.needsLateReason} onChange={(e) => upd(i, { needsLateReason: e.target.checked })} />
                </td>
                <td className={cell}>
                  <input type="checkbox" checked={!!r.needsReadiness} onChange={(e) => upd(i, { needsReadiness: e.target.checked })} />
                </td>
                <td className={cell}>
                  <input type="checkbox" checked={!!r.usesProductionDays} onChange={(e) => upd(i, { usesProductionDays: e.target.checked })} />
                </td>
                <td className={cell}>
                  <input type="checkbox" checked={!!r.skipOnRepeat} onChange={(e) => upd(i, { skipOnRepeat: e.target.checked })} data-testid={"checkbox-skip-on-repeat-" + i} />
                </td>
                <td className={cell + " whitespace-nowrap"}>
                  <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">
                    <ArrowUp className="w-4 h-4" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label="Move down">
                    <ArrowDown className="w-4 h-4" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8 hover:text-destructive" onClick={() => remove(i)} disabled={r.isDispatch} aria-label="Remove step">
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={add}>
          <Plus className="w-4 h-4 mr-1" />
          Add step
        </Button>
        <Button
          onClick={() => save.mutate({ method: "PUT", path: "/api/config/steps", body: { steps: rows } }, { onSuccess: () => setDirty(false) })}
          disabled={!dirty || save.isPending}
        >
          Save critical path
        </Button>
        <Button
          variant="outline"
          disabled={!dirty}
          onClick={() => {
            setRows(steps);
            setDirty(false);
          }}
        >
          Discard changes
        </Button>
        <Button
          variant="outline"
          disabled={dirty || openCustom === 0 || save.isPending}
          onClick={() => window.confirm("Move " + openCustom + " open orders to the current template? Their target dates and predictions will change.") && save.mutate({ method: "POST", path: "/api/config/steps/apply-open" })}
        >
          Apply to open orders ({openCustom} on an earlier version)
        </Button>
      </div>
    </div>
  );
}

// One late reasons list for the whole app: the Critical Path steps and the order form both use it.
// "Knock-on from an earlier step" stays first and "Other" stays last; the server enforces both.
function LateReasonsEditor({ cfg }: { cfg: AppConfig }) {
  const save = useSave();
  const [list, setList] = useState<string[]>(() => (cfg.settings.lateReasons && cfg.settings.lateReasons.length ? cfg.settings.lateReasons : DEFAULT_LATE_REASONS));
  const [draft, setDraft] = useState("");
  const [dirty, setDirty] = useState(false);
  const locked = (r: string) => r === KNOCK_ON_REASON || r.toLowerCase() === "other";
  const change = (l: string[]) => {
    setList(l);
    setDirty(true);
  };
  const add = () => {
    const v = draft.trim().replace(/\s+/g, " ");
    if (!v) return;
    if (list.some((x) => x.toLowerCase() === v.toLowerCase())) {
      setDraft("");
      return;
    }
    // New reasons go in just above "Other".
    const at = list.length && list[list.length - 1].toLowerCase() === "other" ? list.length - 1 : list.length;
    change([...list.slice(0, at), v, ...list.slice(at)]);
    setDraft("");
  };
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 1 || j > list.length - 2) return;
    const l = list.slice();
    [l[i], l[j]] = [l[j], l[i]];
    change(l);
  };
  return (
    <div className="max-w-2xl space-y-4">
      <p className="text-sm text-muted-foreground">
        One list of late reasons, used on the Critical Path when a step is finished after its target date and on the order form when an order is overdue. Add your own at the bottom. Reasons already saved on orders keep their wording if you remove them here. Notes are required when the reason is "Other".
      </p>
      <div className="space-y-1.5 rounded-lg border bg-card p-3">
        {list.map((r, i) => (
          <div key={r} className="flex items-center gap-2 rounded border bg-muted/30 px-2 py-1 text-sm" data-testid={"late-reason-" + i}>
            <span className="flex-1">{r}</span>
            {locked(r) ? (
              <span className="text-xs text-muted-foreground">{r === KNOCK_ON_REASON ? "always first" : "always last"}</span>
            ) : (
              <>
                <button className="text-muted-foreground hover:text-foreground disabled:opacity-30" disabled={i <= 1} aria-label={"Move " + r + " up"} onClick={() => move(i, -1)}>
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button className="text-muted-foreground hover:text-foreground disabled:opacity-30" disabled={i >= list.length - 2} aria-label={"Move " + r + " down"} onClick={() => move(i, 1)}>
                  <ArrowDown className="h-4 w-4" />
                </button>
                <button className="text-muted-foreground hover:text-destructive" aria-label={"Remove " + r} onClick={() => change(list.filter((x) => x !== r))}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        ))}
        <div className="flex max-w-md gap-2 pt-2">
          <Input className="h-8" value={draft} maxLength={80} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} placeholder="New late reason" data-testid="input-new-late-reason" />
          <Button variant="outline" size="sm" onClick={add} data-testid="button-add-late-reason">
            <Plus className="mr-1 h-4 w-4" />
            Add
          </Button>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <Button
          onClick={() => save.mutate({ method: "PUT", path: "/api/config/settings", body: { lateReasons: list } }, { onSuccess: () => setDirty(false) })}
          disabled={!dirty || save.isPending}
          data-testid="button-save-late-reasons"
        >
          Save late reasons
        </Button>
        {dirty && <span className="text-xs text-amber-700">Unsaved changes</span>}
      </div>
    </div>
  );
}

function SettingsEditor({ settings }: { settings: AppSettings }) {
  const [reasons, setReasons] = useState(settings.sealLateReasons.join("\n"));
  const [items, setItems] = useState(settings.readinessItems.join("\n"));
  const [tol, setTol] = useState(String(settings.inFullTolerancePct));
  const [fitR, setFitR] = useState(String(settings.resubmitLeadDays?.Fit ?? 12));
  const [ppsR, setPpsR] = useState(String(settings.resubmitLeadDays?.PPS ?? 14));
  const save = useSave();
  const area = "w-full max-w-md min-h-[140px] rounded-md border border-input bg-background px-3 py-2 text-sm";
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground max-w-2xl">
        These lists are stored now and will feed the order screens in the next build phase. They are not used on any screen yet.
      </p>
      <div className="space-y-1">
        <label className="text-sm font-medium">Production readiness checklist items (one per line)</label>
        <textarea className={area} value={items} onChange={(e) => setItems(e.target.value)} />
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium">In-full tolerance (%)</label>
        <Input type="number" min={0} max={100} className="w-28 font-mono" value={tol} onChange={(e) => setTol(e.target.value)} />
        <p className="text-xs text-muted-foreground">0 means the full ordered quantity must be dispatched. Not yet applied to the OTIF report.</p>
      </div>
      <div className="space-y-1">
        <label className="text-sm font-medium">Resubmission lead time (days)</label>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span>Fit</span>
          <Input type="number" min={0} max={365} className="w-24 font-mono" value={fitR} onChange={(e) => setFitR(e.target.value)} />
          <span>PPS</span>
          <Input type="number" min={0} max={365} className="w-24 font-mono" value={ppsR} onChange={(e) => setPpsR(e.target.value)} />
        </div>
        <p className="text-xs text-muted-foreground">When a Fit or PPS approval is marked Resubmission on the Critical Path, a resubmission step with this lead time is added and the predicted dispatch moves out by the same number of days.</p>
      </div>
      <Button
        onClick={() =>
          save.mutate({
            method: "PUT",
            path: "/api/config/settings",
            body: { sealLateReasons: reasons.split("\n"), readinessItems: items.split("\n"), inFullTolerancePct: Number(tol), resubmitLeadDays: { Fit: Number(fitR), PPS: Number(ppsR) } },
          })
        }
        disabled={save.isPending}
      >
        Save lists and targets
      </Button>
    </div>
  );
}


function ImportOrders() {
  const [file, setFile] = useState<File | null>(null);
  const [from, setFrom] = useState("2026-01-01");
  const [res, setRes] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [cancelMissing, setCancelMissing] = useState(false);
  const { toast } = useToast();
  const qc = useQueryClient();
  const run = async (commit: boolean) => {
    if (!file) return;
    setBusy(true);
    try {
      const text = new TextDecoder("windows-1252").decode(await file.arrayBuffer());
      const r = await omFetch("/api/import/mps?from=" + from + (commit ? "&commit=1" : "") + (commit && cancelMissing ? "&cancelMissing=1" : ""), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "text/csv" },
        body: text,
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.message || "Import failed");
      setRes(d);
      if (commit) {
        toast({ title: "Orders imported", description: d.newCount + " new, " + d.changedCount + " updated" });
        qc.invalidateQueries();
      }
    } catch (e: any) {
      toast({ title: "Import failed", description: e.message, variant: "destructive" });
    }
    setBusy(false);
  };
  const dmy = (s: string) => (s ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : "");
  const fmt = (n: number) => Number(n).toLocaleString("en-ZA");
  return (
    <div className="space-y-5 max-w-3xl">
      <p className="text-sm text-muted-foreground">
        Upload the customer on-order report (CSV). Size lines are added up into one order per purchase order. Orders delivering on or after the date below are included. New purchase orders are added. Orders that are already in the app are updated only if the quantity or delivery date changed, and dispatched or cancelled orders are never touched.
      </p>
      <div className="flex flex-wrap items-end gap-4">
        <label className="text-sm font-medium">
          On-order report (CSV)
          <input type="file" accept=".csv,text/csv" className="mt-1 block text-sm" onChange={(e) => { setFile(e.target.files?.[0] || null); setRes(null); }} />
        </label>
        <label className="text-sm font-medium">
          Include delivery dates from
          <Input type="date" className="mt-1 w-44" value={from} onChange={(e) => { setFrom(e.target.value); setRes(null); }} />
        </label>
        <Button variant="outline" disabled={!file || busy} onClick={() => run(false)}>Preview</Button>
      </div>
      {res && (
        <div className="rounded-lg border bg-card p-4 space-y-3 text-sm">
          <div className="font-semibold">{res.committed ? "Import complete" : "Preview, nothing has been saved yet"}</div>
          <div className="grid gap-x-8 gap-y-1 sm:grid-cols-2">
            <div>Orders in the file from {dmy(res.from)}: <span className="font-mono font-semibold">{res.orders}</span> ({fmt(res.units)} units)</div>
            <div>Delivery dates: <span className="font-mono">{dmy(res.earliest)} to {dmy(res.latest)}</span></div>
            <div>New orders to add: <span className="font-mono font-semibold">{res.newCount}</span></div>
            <div>Existing orders to update: <span className="font-mono font-semibold">{res.changedCount}</span></div>
            <div>Unchanged: <span className="font-mono">{res.unchangedCount}</span></div>
            <div>Skipped (dispatched or cancelled): <span className="font-mono">{res.lockedCount}</span></div>
            <div>File lines left out as older than {dmy(res.from)}: <span className="font-mono">{res.rowsExcluded}</span></div>
          </div>
          {res.missingCount > 0 && (
            <div className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900 space-y-1">
              <div className="font-medium">{res.committed && res.cancelledCount ? res.cancelledCount + " orders marked cancelled" : res.missingCount + " open on-order-report orders from this date are not in the report"}</div>
              {!res.committed && (
                <>
                  <div className="text-xs">They may be delivered or cancelled. They stay open unless you tick the box below.</div>
                  {res.sampleMissing.map((x: any) => (
                    <div key={x.po} className="font-mono text-xs">{x.po} | {x.item} | {fmt(x.qty)} | due {dmy(x.date)}</div>
                  ))}
                  <label className="flex items-center gap-2 pt-1 text-sm">
                    <input type="checkbox" checked={cancelMissing} onChange={(e) => setCancelMissing(e.target.checked)} />
                    Mark these orders as cancelled when I import
                  </label>
                </>
              )}
            </div>
          )}
          {res.sampleNew?.length > 0 && (
            <div>
              <div className="text-xs text-muted-foreground mb-1">First new orders</div>
              {res.sampleNew.map((x: any) => (
                <div key={x.po} className="font-mono text-xs">{x.po} | {x.item} | {x.colour} | {fmt(x.qty)} | due {dmy(x.date)}</div>
              ))}
            </div>
          )}
          {res.sampleChanged?.length > 0 && (
            <div>
              <div className="text-xs text-muted-foreground mb-1">First changes</div>
              {res.sampleChanged.map((x: any) => (
                <div key={x.po} className="font-mono text-xs">{x.po} | {x.item} | qty {fmt(x.was.qty)} to {fmt(x.qty)} | due {dmy(x.was.date)} to {dmy(x.date)}</div>
              ))}
            </div>
          )}
          {!res.committed && (res.newCount + res.changedCount > 0 || (cancelMissing && res.missingCount > 0)) && (
            <Button disabled={busy} onClick={() => run(true)}>
              Import {res.newCount} new and update {res.changedCount}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}


function ImportWorkbook() {
  const [file, setFile] = useState<File | null>(null);
  const [res, setRes] = useState<any>(null);
  const [rowsIn, setRowsIn] = useState<PlanRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();
  const qc = useQueryClient();
  const run = async (commit: boolean) => {
    if (!file) return;
    setBusy(true);
    try {
      let parsed = rowsIn;
      if (!parsed) {
        parsed = parsePlanningWorkbook(await readXlsx(await file.arrayBuffer()));
        setRowsIn(parsed);
      }
      const r = await omFetch("/api/import/workbook" + (commit ? "?commit=1" : ""), {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rows: parsed }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.message || "Import failed");
      setRes(d);
      if (commit) {
        toast({ title: "Planning workbook applied", description: d.matched + " orders updated" });
        qc.invalidateQueries();
      }
    } catch (e: any) {
      toast({ title: "Import failed", description: e.message, variant: "destructive" });
    }
    setBusy(false);
  };
  return (
    <div className="space-y-5 max-w-3xl">
      <p className="text-sm text-muted-foreground">
        Upload the CMT production planning workbook (.xlsx). The Order Book and Trims Checklist sheets are read and matched to orders by purchase order number. It sets the start date, production line and priority, moves an order to Material received when material is ready (or to Paused when it is on hold or blocked), and fills in the readiness checklist. Orders that are not in the app are listed and skipped. Nothing is created or deleted.
      </p>
      <div className="flex flex-wrap items-end gap-4">
        <label className="text-sm font-medium">
          Planning workbook (.xlsx)
          <input type="file" accept=".xlsx" className="mt-1 block text-sm" onChange={(e) => { setFile(e.target.files?.[0] || null); setRes(null); setRowsIn(null); }} />
        </label>
        <Button variant="outline" disabled={!file || busy} onClick={() => run(false)}>Preview</Button>
      </div>
      {res && (
        <div className="rounded-lg border bg-card p-4 space-y-3 text-sm">
          <div className="font-semibold">{res.committed ? "Applied" : "Preview, nothing has been saved yet"}</div>
          <div className="grid gap-x-8 gap-y-1 sm:grid-cols-2">
            <div>Orders in the workbook: <span className="font-mono font-semibold">{res.rows}</span></div>
            <div>Found in the app: <span className="font-mono font-semibold">{res.matched}</span></div>
            <div>Start dates: <span className="font-mono">{res.startDates}</span></div>
            <div>Production lines: <span className="font-mono">{res.lines}</span></div>
            <div>Priorities: <span className="font-mono">{res.priorities}</span></div>
            <div>Status changes: <span className="font-mono">{res.statuses}</span></div>
            <div>Readiness items filled in: <span className="font-mono">{res.readinessItems}</span></div>
          </div>
          {res.notFound.length > 0 && (
            <div className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">
              Not in the app, skipped: <span className="font-mono">{res.notFound.join(", ")}</span>
            </div>
          )}
          {!res.committed && res.matched > 0 && <Button disabled={busy} onClick={() => run(true)}>Apply to {res.matched} orders</Button>}
        </div>
      )}
    </div>
  );
}

const TABS = [
  { id: "lines", label: "Production lines" },
  { id: "customers", label: "Customers" },
  { id: "path", label: "Critical path" },
  { id: "loss", label: "Late reasons" },
  { id: "lists", label: "Lists and targets" },
  { id: "import", label: "Import orders" },
  { id: "workbook", label: "Import planning workbook" },
] as const;

// tabs: which of the panel's tabs to show. Settings shows only the ones that are not copies of the central lists.
export default function ControlPanel({ embedded, tabs }: { embedded?: boolean; tabs?: string[] }) {
  const { user } = useAuth();
  const { data: cfg, isLoading, error } = useConfig();
  const shown = tabs ? TABS.filter((t) => tabs.indexOf(t.id) >= 0) : TABS;
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>((shown[0] || TABS[0]).id);
  if (user?.role !== "admin") return <div className="p-6 text-sm text-muted-foreground">The Control Panel is for administrators.</div>;
  if (isLoading) return <div className="p-6 text-sm text-muted-foreground">Loading settings...</div>;
  if (error || !cfg) return <div className="p-6 text-sm text-destructive">Could not load settings. Check your connection and try again.</div>;
  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {!embedded && (
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Control Panel</h1>
          <p className="text-sm text-muted-foreground">Manage production lines, customers and the critical path without a code change.</p>
        </div>
      )}
      <div className="flex gap-1 border-b">
        {shown.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={"px-4 py-2 text-sm font-medium -mb-px border-b-2 " + (tab === t.id ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "lines" && (
        <NameList kind="lines" items={cfg.lines} help="Lines listed here appear wherever a production line is chosen on an order. Names and Active state come from Settings. A line that is not active is hidden from new choices and kept on past orders." />
      )}
      {tab === "customers" && (
        <NameList kind="customers" items={cfg.customers} help="Customers listed here appear on the order form and in factory capacity. Names and Active state come from Settings. A customer that is not active is kept on past orders. Merging and deleting customers is still done here." />
      )}
      {tab === "path" && <StepsEditor steps={cfg.steps} openCustom={Object.keys(cfg.orderVersion || {}).length} />}
      {tab === "loss" && <LateReasonsEditor cfg={cfg} />}
      {tab === "lists" && <SettingsEditor settings={cfg.settings} />}
      {tab === "import" && <ImportOrders />}
      {tab === "workbook" && <ImportWorkbook />}
    </div>
  );
}
