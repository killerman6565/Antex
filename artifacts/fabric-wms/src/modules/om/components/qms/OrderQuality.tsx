import { useState } from "react";
import { Link } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "@/modules/om/contexts/AuthContext";
import { useQualityActions } from "@/modules/om/hooks/use-quality";
import { InspectionDialog, blankInspection } from "./Inspections";
import { FORMS, dmy, formDef, newAql, useOrderInspections, useRecords, type FormDef, type Inspection } from "./qmsApi";

type OrderLite = { id: string; orderNo: string; client: string; styleName: string; orderedQuantity: number };

// Quality inside the order: the checks for this order, one tap from the critical path, already filled in with the order, the customer, the
// style and (for the final inspection) the lot size. Each result is kept against the order, with the non-conformances raised from it.
export function OrderQuality({ order }: { order: OrderLite }) {
  const { user } = useAuth();
  const { data: done = [] } = useOrderInspections(order.id);
  const { data: checklists = [] } = useRecords("checklists");
  const { data: actions = [] } = useQualityActions();
  const [open, setOpen] = useState<Inspection | null>(null);

  const qty = Number(order.orderedQuantity) || 0;
  const base: Partial<Inspection> = { orderId: String(order.id), orderNo: String(order.orderNo), client: String(order.client || ""), style: String(order.styleName || "") };
  const start = (def: FormDef, cl?: any) => setOpen(blankInspection(def, cl, { ...base, ...(def.type === "aql" ? { aql: newAql(qty) } : {}) }));
  const myNcs = actions.filter((a) => a.orderId === String(order.id) && a.status === "open");
  const failed = done.filter((d) => d.result !== "Pass").length;

  // Left to right in the order the work happens.
  const sheetOrder = ["cutting", "linestart", "firstoff", "presubmit", "dispatch"];
  const sheets = checklists.filter((c) => !String(c.key).startsWith("audit")).sort((a, b) => sheetOrder.indexOf(a.key) - sheetOrder.indexOf(b.key));

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="font-display text-base">Quality for this order</CardTitle>
          <div className="flex items-center gap-3 text-xs">
            <span className="text-muted-foreground">{done.length} check{done.length === 1 ? "" : "s"} recorded{failed ? ", " + failed + " failed or held" : ""}</span>
            {myNcs.length > 0 && <Link href="/qms" className="rounded bg-red-50 px-2 py-0.5 font-medium text-red-800">{myNcs.length} open non-conformance{myNcs.length === 1 ? "" : "s"}</Link>}
            <Link href="/qms" className="underline">QMS</Link>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">Record a check here and it is kept against this order and counted in the QMS.</p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {sheets.map((c) => (
            <button key={c.id} type="button" className="rounded border px-2.5 py-1 text-xs hover:border-[#8c1a1a] hover:bg-muted" onClick={() => start(formDef("checklist") as FormDef, { key: c.key, name: c.name, cp: c.cp, items: c.items })}>{c.name}</button>
          ))}
          {FORMS.filter((f) => f.type !== "checklist").map((f) => (
            <button key={f.key} type="button" className="rounded border px-2.5 py-1 text-xs hover:border-[#8c1a1a] hover:bg-muted" onClick={() => start(f)}>{f.name}</button>
          ))}
        </div>
        {done.length > 0 && (
          <ul className="divide-y rounded border text-sm">
            {done.slice(0, 6).map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-x-3 px-3 py-1.5">
                <button type="button" className="underline-offset-2 hover:underline" onClick={() => setOpen(d)}>{d.formName}</button>
                <span className="text-xs text-muted-foreground">{dmy(d.day)}{d.line ? " | " + d.line : ""}</span>
                <span className={"rounded px-2 py-0.5 text-xs font-medium " + (d.result === "Pass" ? "bg-green-50 text-green-800" : d.result === "Hold" ? "bg-amber-100 text-amber-900" : "bg-red-50 text-red-800")}>{d.result}</span>
                {d.ncId ? <Link href={"/quality/actions/" + d.ncId} className="text-xs underline">NC #{d.ncId}</Link> : null}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      {open && <InspectionDialog key={open.id || "new"} initial={open} isAdmin={user?.role === "admin"} onClose={() => setOpen(null)} />}
    </Card>
  );
}
