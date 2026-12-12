import { BRAND_NAME } from "@/lib/brand";
import { useState } from "react";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { apiJson } from "@/lib/jobTypes";
import { omFetch } from "@/modules/om/lib/omFetch";
import { planLays } from "@/lib/layPlan";
import { printJobCard, printLaySheet, type LaySheetRoll, type LaySheetPlan, type ReadinessItem } from "@/lib/orderForms";

type OrderLike = {
  id: string;
  orderNo: string;
  client: string;
  deliveryDate: string;
  styleName: string;
  colour?: string;
  orderedQuantity: number;
  productionLines?: string[];
};

// Which readiness item means which trim on the job card. Only items somebody marked Ready or Not ready are ticked:
// "Not required" and items nobody has answered are left blank.
const TRIM_FOR_ITEM: Record<string, string> = {
  "washcare labels": "Wash-Tag",
  "neck labels": "Neck Label",
  buttons: "Buttons",
  elastic: "Elastic",
  fusing: "Fuse",
  tapes: "Shoulder Tape",
  "draw cord": "Draw Cord",
};

// The job card and the lay sheet for an order, with what the app already knows filled in. The paper forms are copied line for
// line, so the factory keeps working the way it does.
export function OrderFormButtons({ order, className = "" }: { order: OrderLike; className?: string }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState("");
  const style = [order.styleName, order.colour].filter(Boolean).join(" / ");

  const stores = async (): Promise<{ jobNo: string; rolls: LaySheetRoll[]; lot: string; note: string; plans: LaySheetPlan[] }> => {
    let jobs: any[] = [];
    try {
      jobs = await apiJson("/api/jobs");
    } catch {
      return { jobNo: "", rolls: [], lot: "", plans: [], note: "The fabric stores could not be reached, so the roll rows are blank." };
    }
    const job = jobs.filter((j) => String(j.orderNo) === String(order.orderNo)).sort((a, b) => (b.id || 0) - (a.id || 0))[0];
    if (!job) return { jobNo: "", rolls: [], lot: "", plans: [], note: "No fabric job has been made for this order in the stores yet, so the roll rows are blank." };
    const rolls: LaySheetRoll[] = [];
    const plans: LaySheetPlan[] = [];
    for (const l of job.lines || []) {
      const lineRolls: LaySheetRoll[] = [];
      if (l.issued && l.issued.length) {
        for (const r of l.issued) lineRolls.push({ rollId: r.rollId, lot: r.lot, metres: r.metres });
      } else if (job.status === "DRAFT" && l.requiredMetres > 0) {
        try {
          const a = await apiJson("/api/jobs/allocate", { method: "POST", body: { type: l.type, requiredMetres: l.requiredMetres, markerMetres: l.markerLength || 0 } });
          for (const r of a.rolls || []) lineRolls.push({ rollId: r.rollId, lot: r.lot, metres: r.usable });
        } catch {
          /* leave this fabric's rows blank */
        }
      }
      rolls.push(...lineRolls);
      // The lay plan for this fabric: from the markers entered on the stores job (metres, lays, bodies) and the rolls given to it.
      if ((l.markers || []).length) {
        const plan = planLays(l.markers, lineRolls, Number(l.rating) || 0, Number(job.unitsRequired) || Number(order.orderedQuantity) || 0);
        if (plan.markers.length) plans.push({ fabric: String(l.type || ""), role: String(l.role || ""), plan });
      }
    }
    const lots = Array.from(new Set(rolls.map((r) => r.lot).filter(Boolean) as string[]));
    return { jobNo: String(job.jobNo || ""), rolls, lot: lots.join(", "), plans, note: rolls.length ? "" : "The job has no rolls yet, so the roll rows are blank." };
  };

  // The order's readiness checklist: the items set up in Settings, with what has been answered for this order. The job card
  // prints them in the section each belongs to, and ticks the trims. (Order Management's routes live under /api/om, which omFetch adds.)
  const readinessFor = async (): Promise<{ trims: string[]; items: ReadinessItem[] }> => {
    try {
      const [rd, cf] = await Promise.all([
        omFetch("/api/cp-readiness?orderIds=" + encodeURIComponent(String(order.id)), { credentials: "include" }).then((r) => (r.ok ? r.json() : { items: [] })),
        omFetch("/api/config", { credentials: "include" }).then((r) => (r.ok ? r.json() : null)),
      ]);
      const status = new Map<string, string>();
      for (const it of rd.items || []) if (String(it.orderId) === String(order.id)) status.set(String(it.item), String(it.status));
      const names: string[] = (cf && cf.settings && cf.settings.readinessItems) || Array.from(status.keys());
      const trims = new Set<string>();
      for (const [item, st] of status) {
        if (st !== "ready" && st !== "not_ready") continue;
        const t = TRIM_FOR_ITEM[item.toLowerCase()];
        if (t) trims.add(t);
      }
      const items: ReadinessItem[] = names.map((n) => ({ item: n, status: (status.get(n) as ReadinessItem["status"]) || "" }));
      return { trims: Array.from(trims), items };
    } catch {
      return { trims: [], items: [] };
    }
  };

  const jobCard = async () => {
    setBusy("job");
    try {
      const [s, rd] = await Promise.all([stores(), readinessFor()]);
      const ok = printJobCard({
        jobNo: s.jobNo,
        orderNo: order.orderNo,
        customer: order.client,
        deliveryDate: order.deliveryDate,
        styleName: style,
        units: order.orderedQuantity,
        lines: order.productionLines || [],
        trims: rd.trims,
        readiness: rd.items,
        allSteps: true,
        workInProgress: true,
      });
      if (!ok) toast({ title: "Allow pop-ups for this site to print the job card", variant: "destructive" });
    } finally {
      setBusy("");
    }
  };

  const laySheet = async () => {
    setBusy("lay");
    try {
      const s = await stores();
      const ok = printLaySheet({ poNumber: order.orderNo, itemDescription: style, lotNumber: s.lot, rolls: s.rolls, plans: s.plans });
      if (!ok) toast({ title: "Allow pop-ups for this site to print the lay sheet", variant: "destructive" });
      else if (s.note) toast({ title: "Lay sheet printed", description: s.note });
    } finally {
      setBusy("");
    }
  };

  return (
    <div className={"flex flex-wrap items-center gap-2 " + className}>
      <Button type="button" size="sm" variant="outline" className="gap-1.5" disabled={!!busy} onClick={jobCard} title={"Print the " + BRAND_NAME + " job card with this order's details filled in"}>
        <Printer className="h-3.5 w-3.5" /> {busy === "job" ? "Preparing..." : "Job card"}
      </Button>
      <Button type="button" size="sm" variant="outline" className="gap-1.5" disabled={!!busy} onClick={laySheet} title="Print the cutting roll and lay record. The rolls to fetch from the store are printed with barcodes">
        <Printer className="h-3.5 w-3.5" /> {busy === "lay" ? "Preparing..." : "Lay sheet"}
      </Button>
    </div>
  );
}
