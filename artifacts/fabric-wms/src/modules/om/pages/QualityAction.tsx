import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useParams } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/modules/om/contexts/AuthContext";
import { ACTIONS_KEY, qFetch, type QualityAction } from "@/modules/om/hooks/use-quality";
import { useReasonCodes } from "@/modules/om/components/qms/qmsApi";

const field = "mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 text-sm";
const printCss = [
  "@page { size: A4 portrait; margin: 10mm; }",
  "@media print { .qa-sheet { max-width: none !important; font-size: 12px; } .qa-sheet input, .qa-sheet textarea, .qa-sheet select { border-color: #999 !important; background: transparent !important; } }",
].join(" ");

function Box({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="rounded border border-gray-400">
      <div className="border-b border-gray-400 bg-gray-100 px-3 py-1.5 text-sm font-semibold">
        {title} {hint && <span className="font-normal text-gray-600">{hint}</span>}
      </div>
      <div className="p-3">{children}</div>
    </div>
  );
}

const fmt = (s: string) => {
  try {
    return s ? format(parseISO(s), "d MMM yyyy") : "-";
  } catch {
    return s || "-";
  }
};

export default function QualityActionPage() {
  const { id } = useParams<{ id: string }>();
  const [, setLocation] = useLocation();
  const qc = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  const reasons = useReasonCodes();
  const isAdmin = user?.role === "admin";
  const { data, error } = useQuery<QualityAction>({ queryKey: [...ACTIONS_KEY, id], queryFn: () => qFetch("GET", "/api/quality/actions/" + id), retry: false });
  const [a, setA] = useState<QualityAction | null>(null);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (data && !dirty) setA(data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const set = (patch: Partial<QualityAction>) => {
    setA((p) => (p ? { ...p, ...patch } : p));
    setDirty(true);
  };
  const setWhy = (i: number, v: string) => a && set({ whys: a.whys.map((w, j) => (j === i ? v : w)) });

  const save = useMutation({
    mutationFn: (next: QualityAction) => qFetch("PUT", "/api/quality/actions/" + id, next),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ACTIONS_KEY });
      setDirty(false);
      toast({ title: "Saved" });
    },
    onError: (e: Error) => toast({ title: "Could not save", description: e.message, variant: "destructive" }),
  });
  const remove = useMutation({
    mutationFn: () => qFetch("DELETE", "/api/quality/actions/" + id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ACTIONS_KEY });
      setLocation("/quality");
    },
    onError: (e: Error) => toast({ title: "Could not delete", description: e.message, variant: "destructive" }),
  });

  if (error) return <div className="p-4 text-sm text-red-700">{(error as Error).message}</div>;
  if (!a) return <div className="p-4 text-sm text-muted-foreground">Loading...</div>;
  const closed = a.status === "closed";

  return (
    <div className="qa-sheet mx-auto max-w-4xl space-y-4">
      <style>{printCss}</style>
      <div className="no-print flex flex-wrap items-center gap-2">
        <Link href="/quality" className="text-sm underline">Quality records</Link>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => window.print()}>Print</Button>
          {closed
            ? <Button variant="outline" onClick={() => { setA({ ...a, status: "open" }); setDirty(true); }}>Reopen</Button>
            : <Button variant="outline" onClick={() => { setA({ ...a, status: "closed" }); setDirty(true); }}>Mark closed</Button>}
          <Button disabled={!dirty || save.isPending} onClick={() => save.mutate(a)} data-testid="button-save-action">{save.isPending ? "Saving..." : "Save"}</Button>
        </div>
      </div>

      <div>
        <h1 className="text-2xl font-semibold">Corrective action: {a.stage}</h1>
        <p className="text-sm text-muted-foreground">
          {a.orderNo ? "Order " + a.orderNo : "No order"}{a.client ? " | " + a.client : ""}{a.sourceDate ? " | " + fmt(a.sourceDate) : ""} | Raised by {a.createdBy || "-"} on {fmt(a.createdAt.slice(0, 10))}
          {closed ? " | CLOSED" : " | Open"}
        </p>
      </div>
      {closed && dirty && <div className="no-print rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">Save to close the action. It needs a solution and a result.</div>}

      <Box title="1. What is the problem?" hint="Say what happened, where and when.">
        <textarea className={field} rows={3} value={a.problem} onChange={(e) => set({ problem: e.target.value })} data-testid="input-action-problem" />
        <label className="mt-2 block text-xs font-medium">How much? (units, rand value or number of failures)
          <input className={field} value={a.value} onChange={(e) => set({ value: e.target.value })} />
        </label>
      </Box>

      <Box title="Non-conformance details" hint={a.source ? "From: " + a.source + (a.sourceRef ? " (" + a.sourceRef + ")" : "") : "Fills in the non-conformance register."}>
        <div className="grid gap-3 md:grid-cols-3">
          <label className="text-xs font-medium">Reason code
            <select className={field} value={a.reasonCode || ""} onChange={(e) => set({ reasonCode: e.target.value })}>
              <option value="">-</option>
              {Array.from(new Set([...reasons, a.reasonCode || ""])).filter(Boolean).map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </label>
          <label className="text-xs font-medium">Quantity affected
            <input type="number" min={0} className={field} value={a.qtyAffected ?? ""} onChange={(e) => set({ qtyAffected: e.target.value === "" ? null : Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
          </label>
          <label className="text-xs font-medium">What happens to the goods
            <select className={field} value={a.disposition || ""} onChange={(e) => set({ disposition: e.target.value })}>
              <option value="">-</option>
              <option>Hold</option><option>Rework</option><option>Release with concession</option><option>Reject</option>
            </select>
          </label>
        </div>
      </Box>

      <Box title="2. Why did it happen?" hint="Keep asking why until you reach the cause. Fill in as many as you need.">
        <div className="space-y-2">
          {a.whys.map((w, i) => (
            <label key={i} className="block text-xs font-medium">Why {i + 1}
              <input className={field} value={w} onChange={(e) => setWhy(i, e.target.value)} />
            </label>
          ))}
          <label className="block text-xs font-medium">Root cause
            <textarea className={field} rows={2} value={a.rootCause} onChange={(e) => set({ rootCause: e.target.value })} />
          </label>
        </div>
      </Box>

      <Box title="3. What is the solution?" hint="What will be done so it does not happen again, by whom and by when.">
        <textarea className={field} rows={3} value={a.solution} onChange={(e) => set({ solution: e.target.value })} data-testid="input-action-solution" />
        <div className="mt-2 grid gap-3 md:grid-cols-2">
          <label className="text-xs font-medium">Owner
            <input className={field} value={a.owner} onChange={(e) => set({ owner: e.target.value })} />
          </label>
          <label className="text-xs font-medium">Due date
            <input type="date" className={field} value={a.due} onChange={(e) => set({ due: e.target.value })} />
          </label>
        </div>
      </Box>

      <Box title="4. Sign-off on the solution" hint="Approved by the production head before the work starts.">
        <div className="grid gap-3 md:grid-cols-2">
          <label className="text-xs font-medium">Signed off by
            <input className={field} value={a.signedBy} onChange={(e) => set({ signedBy: e.target.value })} />
          </label>
          <label className="text-xs font-medium">Date
            <input type="date" className={field} value={a.signedOn} onChange={(e) => set({ signedOn: e.target.value })} />
          </label>
        </div>
      </Box>

      <Box title="5. What was the result?" hint="Did it work? Check the numbers at the next meeting.">
        <textarea className={field} rows={3} value={a.result} onChange={(e) => set({ result: e.target.value })} data-testid="input-action-result" />
        <label className="mt-2 block text-xs font-medium">Checked that it worked by (name)
          <input className={field} value={a.verifiedBy || ""} onChange={(e) => set({ verifiedBy: e.target.value })} />
        </label>
      </Box>

      {isAdmin && (
        <div className="no-print">
          <button className="text-xs text-muted-foreground underline" onClick={() => window.confirm("Delete this action permanently?") && remove.mutate()}>Delete this action</button>
        </div>
      )}
    </div>
  );
}
