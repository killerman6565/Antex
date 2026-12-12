import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { ACTIONS_KEY, qFetch, useQualityActions } from "@/modules/om/hooks/use-quality";
import { usePeople } from "@/modules/om/components/qms/qmsApi";

// A late reason on a step becomes an action with an owner, a plan and a date. It lives in the quality actions register
// (source "late-step"), so it shows in the quality meeting pack and can be closed there with its solution and result.
export const lateRef = (orderId: string, stepKey: string) => orderId + "|" + stepKey;

export type LateTarget = {
  orderId: string;
  orderNo: string;
  client: string;
  stepKey: string;
  stage: string;
  targetDate: string;
  reason: string;
  notes?: string | null;
};

const inp = "h-8 rounded-md border border-input bg-background px-2 text-xs";

export function LateAction({ t }: { t: LateTarget }) {
  const { data: actions = [] } = useQualityActions();
  const people = usePeople();
  const qc = useQueryClient();
  const ex = actions.find((a) => a.source === "late-step" && a.sourceRef === lateRef(t.orderId, t.stepKey));
  const [owner, setOwner] = useState("");
  const [plan, setPlan] = useState("");
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (ex) {
      setOwner(ex.owner || "");
      setPlan(ex.solution || "");
      setDue(ex.due || "");
    }
  }, [ex?.id, ex?.updatedAt]);

  const save = async () => {
    setBusy(true);
    setErr("");
    setSaved(false);
    const problem = ("Late: " + t.reason + (t.notes ? " - " + t.notes : "")).slice(0, 800);
    try {
      if (ex) {
        // Keep everything else on the action (root cause, whys) as it is: only these four fields are edited here.
        await qFetch("PUT", "/api/quality/actions/" + ex.id, { ...ex, owner: owner.trim(), solution: plan.trim(), due, problem });
      } else {
        await qFetch("POST", "/api/quality/actions", {
          orderId: t.orderId, orderNo: t.orderNo, client: t.client, stage: t.stage, stepKey: t.stepKey, sourceDate: t.targetDate,
          problem, solution: plan.trim(), owner: owner.trim(), due, source: "late-step", sourceRef: lateRef(t.orderId, t.stepKey),
        });
      }
      await qc.invalidateQueries({ queryKey: ACTIONS_KEY });
      setSaved(true);
    } catch (e: any) {
      setErr(e.message || "Could not save the action");
    }
    setBusy(false);
  };

  const closed = !!ex && ex.status === "closed";
  const listId = "people-" + t.orderId + "-" + t.stepKey;

  return (
    <div className="space-y-1 rounded-md border border-dashed border-input bg-muted/30 p-2" data-testid={"late-action-" + t.stepKey}>
      <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
        <span>What happens about it</span>
        {ex && (
          <Link href={"/quality/actions/" + ex.id} className="underline">
            Action #{ex.id} ({closed ? "closed" : "open"})
          </Link>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input className={inp + " w-36"} list={listId} placeholder="Owner" value={owner} disabled={closed} onChange={(e) => setOwner(e.target.value)} />
        <datalist id={listId}>{people.map((p) => <option key={p} value={p} />)}</datalist>
        <input className={inp + " min-w-[12rem] flex-1"} placeholder="What we will do about it" value={plan} disabled={closed} onChange={(e) => setPlan(e.target.value)} />
        <input className={inp + " w-36"} type="date" title="By when" value={due} disabled={closed} onChange={(e) => setDue(e.target.value)} />
        <button
          type="button"
          className="rounded-md bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground disabled:opacity-50"
          disabled={busy || closed || (!owner.trim() && !plan.trim())}
          onClick={save}
        >
          {busy ? "Saving..." : ex ? "Update" : "Save action"}
        </button>
        {saved && <span className="text-xs text-green-700">Saved</span>}
      </div>
      {err && <div className="text-xs text-red-700">{err}</div>}
    </div>
  );
}
