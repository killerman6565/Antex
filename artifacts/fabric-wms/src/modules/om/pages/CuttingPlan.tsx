import { useState, useMemo, useRef, useCallback } from "react";
import { useOrders } from "@/modules/om/hooks/use-orders";
import { format, startOfWeek, endOfWeek, isBefore, parseISO, startOfDay } from "date-fns";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Scissors, Printer, CheckSquare, ClipboardList, AlertTriangle, Gauge, GripVertical } from "lucide-react";
import { Loader2 } from "lucide-react";
import { OrderLink } from "@/modules/om/components/orders/OrderLink";

interface Order {
  id: string;
  orderNo: string;
  client: string;
  styleName: string;
  description: string;
  colour: string;
  garmentType: string;
  orderType: string;
  orderedQuantity: number;
  cutQuantity: number;
  materialDeliveryDate: string;
  deliveryDate: string;
  status: string;
  comments: string;
}

function priorityLabel(deliveryDate: string, today: Date): { label: string; cls: string } {
  if (!deliveryDate) return { label: "—", cls: "text-muted-foreground" };
  try {
    const d = parseISO(deliveryDate);
    const diff = Math.ceil((d.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    if (diff < 0) return { label: "OVERDUE", cls: "text-red-600 font-semibold" };
    if (diff <= 7) return { label: "URGENT", cls: "text-amber-500 font-semibold" };
    if (diff <= 14) return { label: "HIGH", cls: "text-amber-500 font-semibold" };
    return { label: "NORMAL", cls: "text-muted-foreground" };
  } catch {
    return { label: "—", cls: "text-muted-foreground" };
  }
}

export default function CuttingPlan() {
  const { data: allOrders = [], isLoading } = useOrders();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [planGenerated, setPlanGenerated] = useState(false);
  const [weeklyCapacity, setWeeklyCapacity] = useState<number>(25000);
  const [planOrder, setPlanOrder] = useState<string[]>([]);
  const [dragOverDisplay, setDragOverDisplay] = useState<number | null>(null);
  const dragIdx = useRef<number | null>(null);
  const dragOverIdx = useRef<number | null>(null);
  const planRef = useRef<HTMLDivElement>(null);

  const today = startOfDay(new Date());
  const weekStart = startOfWeek(today, { weekStartsOn: 1 });
  const weekEnd = endOfWeek(today, { weekStartsOn: 1 });

  // Orders where material is in hand and not yet cut (cutQuantity === 0)
  // Includes: status === "Material received", OR materialDeliveryDate is today/in the past
  const readyToCut = useMemo(() => {
    return (allOrders as Order[])
      .filter(o =>
        o.status !== "Dispatched" &&
        o.status !== "Cancelled" &&
        o.cutQuantity === 0 &&
        (
          o.status === "Material received" ||
          (o.materialDeliveryDate && !isBefore(today, parseISO(o.materialDeliveryDate)))
        )
      )
      .sort((a, b) => new Date(a.deliveryDate).getTime() - new Date(b.deliveryDate).getTime());
  }, [allOrders, today]);

  // Orders shown in the selection table (delivery-date sorted)
  const selectedOrders = useMemo(
    () => readyToCut.filter(o => selectedIds.has(o.id)),
    [readyToCut, selectedIds]
  );

  // Orders shown in the generated plan — respects user's drag order
  const planOrderedOrders = useMemo(() => {
    const map = new Map(readyToCut.map(o => [o.id, o]));
    return planOrder.map(id => map.get(id)).filter(Boolean) as Order[];
  }, [planOrder, readyToCut]);

  const totalSelectedUnits = selectedOrders.reduce((s, o) => s + o.orderedQuantity, 0);
  const totalPlanUnits     = planOrderedOrders.reduce((s, o) => s + o.orderedQuantity, 0);

  // Drag-and-drop handlers for the plan table
  const handleDragStart = useCallback((e: React.DragEvent, idx: number) => {
    dragIdx.current = idx;
    dragOverIdx.current = idx;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(idx));
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent, idx: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    dragOverIdx.current = idx;
    setDragOverDisplay(idx);
  }, []);

  const handleDragEnd = useCallback(() => {
    const from = dragIdx.current;
    const to = dragOverIdx.current;
    setDragOverDisplay(null);
    dragIdx.current = null;
    dragOverIdx.current = null;
    if (from === null || to === null || from === to) return;
    setPlanOrder(prev => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }, []);

  const toggleSelect = (id: number) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
    setPlanGenerated(false);
  };

  const toggleAll = () => {
    if (selectedIds.size === readyToCut.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(readyToCut.map(o => o.id)));
    }
    setPlanGenerated(false);
  };

  const handleGeneratePlan = () => {
    if (selectedIds.size === 0) return;
    // Initialise plan order from current selection (delivery-date sorted)
    setPlanOrder(selectedOrders.map(o => o.id));
    setPlanGenerated(true);
    setTimeout(() => planRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
  };

  const handlePrint = () => {
    if (!planRef.current) return;
    const content = planRef.current.innerHTML;
    const printWindow = window.open("", "_blank", "width=900,height=700");
    if (!printWindow) return;
    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Cutting Plan</title>
          <style>
            *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
            body { font-family: 'DM Sans', Arial, sans-serif; font-size: 13px; color: #111; background: #fff; padding: 24px; }
            h2 { font-size: 20px; font-weight: 700; margin-bottom: 2px; }
            p { margin: 0; }
            .print-header { background: #1f2a3a; color: #fff; padding: 20px 24px; border-radius: 8px 8px 0 0; display: flex; justify-content: space-between; align-items: flex-start; }
            .print-header h2, .print-header p { color: #fff; }
            .print-header p.sub { color: rgba(255,255,255,0.7); font-size: 12px; }
            .summary-strip { display: grid; grid-template-columns: repeat(4, 1fr); border: 1px solid #e2e8f0; border-top: none; background: #f9fafc; }
            .summary-cell { padding: 10px 16px; text-align: center; border-right: 1px solid #e2e8f0; }
            .summary-cell:last-child { border-right: none; }
            .summary-cell .val { font-size: 22px; font-weight: 700; }
            .summary-cell .lbl { font-size: 10px; color: #64748b; text-transform: uppercase; letter-spacing: 0.05em; }
            table { width: 100%; border-collapse: collapse; margin-top: 0; }
            thead { background: #f2f4f8; }
            th { padding: 8px 12px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; text-align: left; border-bottom: 2px solid #cbd4e1; color: #475569; }
            td { padding: 8px 12px; border-bottom: 1px solid #e2e8f0; vertical-align: middle; }
            tfoot td { font-weight: 700; background: #f2f4f8; border-top: 2px solid #cbd4e1; }
            .text-right { text-align: right; }
            .priority-overdue { color: #dc2626; font-weight: 700; }
            .priority-urgent { color: #eaa00c; font-weight: 600; }
            .priority-high { color: #d99306; font-weight: 600; }
            .priority-normal { color: #64748b; }
            .footer-note { margin-top: 0; padding: 10px 16px; background: #fef8eb; border: 1px solid #fcd68b; border-top: none; font-size: 11px; color: #92660e; border-radius: 0 0 8px 8px; }
            .btn-print { display: none !important; }
            @media print { body { padding: 0; } }
          </style>
        </head>
        <body>${content}</body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => { printWindow.print(); printWindow.close(); }, 400);
  };

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-foreground flex items-center gap-2">
            <Scissors className="w-6 h-6 text-primary" />
            Cutting Plan
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Orders where material has been received but cutting has not yet started.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground bg-secondary/50 px-3 py-1.5 rounded-full border">
          Week: {format(weekStart, "MMM d")} – {format(weekEnd, "MMM d, yyyy")}
        </div>
      </div>

      {/* Order selection table */}
      <div className="rounded-xl border overflow-hidden bg-background">
        <div className="flex items-center justify-between px-4 py-3 bg-secondary/30 border-b">
          <p className="text-sm font-semibold text-foreground">
            {readyToCut.length === 0
              ? "No orders ready to cut"
              : `${readyToCut.length} order${readyToCut.length !== 1 ? "s" : ""} ready to cut`}
          </p>
          {readyToCut.length > 0 && (
            <button
              onClick={toggleAll}
              className="text-xs text-primary font-medium hover:underline flex items-center gap-1"
              data-testid="button-toggle-all"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              {selectedIds.size === readyToCut.length ? "Deselect all" : "Select all"}
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-secondary/50 text-secondary-foreground font-medium  text-xs">
              <tr>
                <th className="px-4 py-3 w-10"></th>
                <th className="px-4 py-3">Order No</th>
                <th className="px-4 py-3">Client</th>
                <th className="px-4 py-3">Style / Colour</th>
                <th className="px-4 py-3">Line</th>
                <th className="px-4 py-3">Order Type</th>
                <th className="px-4 py-3">Mat. Received</th>
                <th className="px-4 py-3 text-right">Qty to Cut</th>
                <th className="px-4 py-3">Delivery Date</th>
                <th className="px-4 py-3">Priority</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {isLoading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center text-muted-foreground">
                    <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" />
                    Loading orders...
                  </td>
                </tr>
              ) : readyToCut.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-16 text-center">
                    <div className="flex flex-col items-center gap-3 text-muted-foreground">
                      <Scissors className="w-10 h-10 opacity-30" />
                      <p className="font-medium text-base">No orders pending cutting</p>
                      <p className="text-sm">All active orders have already been cut, or material is not yet received.</p>
                    </div>
                  </td>
                </tr>
              ) : (
                readyToCut.map(order => {
                  const isSelected = selectedIds.has(order.id);
                  const { label, cls } = priorityLabel(order.deliveryDate, today);
                  return (
                    <tr
                      key={order.id}
                      data-testid={`row-cut-order-${order.id}`}
                      className={`hover:bg-muted/20 transition-colors cursor-pointer ${isSelected ? "bg-primary/5" : ""}`}
                      onClick={() => toggleSelect(order.id)}
                    >
                      <td className="px-4 py-3" onClick={e => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          className="rounded border-gray-300 text-primary focus:ring-primary h-4 w-4 cursor-pointer"
                          checked={isSelected}
                          onChange={() => toggleSelect(order.id)}
                          data-testid={`checkbox-cut-order-${order.id}`}
                        />
                      </td>
                      <td className="px-4 py-3 font-medium text-foreground"><OrderLink id={order.id}>{order.orderNo}</OrderLink></td>
                      <td className="px-4 py-3 text-foreground">{order.client}</td>
                      <td className="px-4 py-3">
                        <div className="font-medium">{order.styleName}</div>
                        <div className="text-xs text-muted-foreground">{order.colour}</div>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{order.garmentType || "Other"}</td>
                      <td className="px-4 py-3 text-muted-foreground">{order.orderType || "CMT"}</td>
                      <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                        {order.materialDeliveryDate
                          ? format(parseISO(order.materialDeliveryDate), "MMM dd, yyyy")
                          : "—"}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-foreground">{order.orderedQuantity}</td>
                      <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                        {order.deliveryDate ? format(parseISO(order.deliveryDate), "MMM dd, yyyy") : "—"}
                      </td>
                      <td className={`px-4 py-3 text-xs ${cls}`}>{label}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Capacity input + Generate Plan button */}
      {readyToCut.length > 0 && (
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 bg-card border rounded-xl px-5 py-4 shadow-sm">
          {/* Weekly capacity */}
          <div className="flex items-center gap-3 shrink-0">
            <Gauge className="w-4 h-4 text-muted-foreground shrink-0" />
            <div className="flex items-center gap-2">
              <Label htmlFor="weekly-capacity" className="text-sm text-muted-foreground whitespace-nowrap">
                Cut Weekly Capacity
              </Label>
              <Input
                id="weekly-capacity"
                type="number"
                min={1}
                value={weeklyCapacity}
                onChange={e => {
                  const v = parseInt(e.target.value, 10);
                  if (!isNaN(v) && v > 0) setWeeklyCapacity(v);
                }}
                className="w-28 h-8 text-sm font-semibold"
                data-testid="input-weekly-capacity"
              />
              <span className="text-xs text-muted-foreground">units / week</span>
            </div>
          </div>

          <div className="flex-1 text-sm text-muted-foreground">
            {selectedIds.size === 0 ? (
              "Select orders above to generate a cutting plan."
            ) : (
              <span>
                <span className="font-semibold text-foreground">{selectedIds.size}</span> order{selectedIds.size !== 1 ? "s" : ""} selected —{" "}
                <span className="font-semibold text-foreground">{totalSelectedUnits.toLocaleString()}</span> units to cut
              </span>
            )}
          </div>

          <Button
            onClick={handleGeneratePlan}
            disabled={selectedIds.size === 0}
            className="gap-2 shrink-0"
            data-testid="button-generate-plan"
          >
            <ClipboardList className="w-4 h-4" />
            Generate Plan
          </Button>
        </div>
      )}

      {/* Generated Cut Plan */}
      {planGenerated && planOrderedOrders.length > 0 && (
        <div ref={planRef} className="rounded-xl border-2 border-primary/30 overflow-hidden bg-background shadow-md print:border-0">
          {/* Plan Header */}
          <div className="bg-primary px-6 py-5 text-primary-foreground print:bg-black">
            <div className="flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <Scissors className="w-5 h-5" />
                  <h2 className="text-xl font-display font-semibold">Weekly Cutting Plan</h2>
                </div>
                <p className="text-primary-foreground/80 text-sm">
                  Week of {format(weekStart, "MMMM d")} – {format(weekEnd, "MMMM d, yyyy")}
                </p>
                <p className="text-primary-foreground/60 text-xs mt-0.5">
                  Generated: {format(new Date(), "EEEE, MMMM do, yyyy 'at' h:mm a")}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={handlePrint}
                className="gap-2 bg-primary-foreground text-primary hover:bg-primary-foreground/90 print:hidden"
                data-testid="button-print-plan"
              >
                <Printer className="w-4 h-4" />
                Print
              </Button>
            </div>
          </div>

          {/* Summary strip */}
          {(() => {
            const utilPct = Math.round((totalPlanUnits / weeklyCapacity) * 100);
            const utilColor =
              utilPct > 100 ? "text-red-600 dark:text-red-400" :
              utilPct >= 85 ? "text-amber-600 dark:text-amber-400" :
              "text-green-600 dark:text-green-400";
            return (
              <div className="grid grid-cols-4 divide-x divide-border border-b bg-secondary/20">
                <div className="px-5 py-3 text-center">
                  <p className="text-2xl font-display font-semibold text-foreground">{planOrderedOrders.length}</p>
                  <p className="text-xs text-muted-foreground">Orders</p>
                </div>
                <div className="px-5 py-3 text-center">
                  <p className="text-2xl font-display font-semibold text-foreground">{totalPlanUnits.toLocaleString()}</p>
                  <p className="text-xs text-muted-foreground">Total Units</p>
                </div>
                <div className="px-5 py-3 text-center">
                  <p className="text-2xl font-display font-semibold text-foreground">
                    {new Set(planOrderedOrders.map(o => o.client)).size}
                  </p>
                  <p className="text-xs text-muted-foreground">Clients</p>
                </div>
                <div className="px-5 py-3 text-center">
                  <p className={`text-2xl font-display font-semibold ${utilColor}`}>{utilPct}%</p>
                  <p className="text-xs text-muted-foreground">
                    Capacity Utilisation
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    of {weeklyCapacity.toLocaleString()} / wk
                  </p>
                </div>
              </div>
            );
          })()}

          {/* Drag hint */}
          <div className="px-5 py-2 bg-secondary/10 border-b border-border flex items-center gap-2 text-xs text-muted-foreground print:hidden">
            <GripVertical className="w-3.5 h-3.5" />
            Drag rows to reorder — the sequence below is what will print.
          </div>

          {/* Order rows — draggable */}
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-secondary/40 text-secondary-foreground font-medium  text-xs">
                <tr>
                  <th className="px-2 py-3 w-8 print:hidden"></th>
                  <th className="px-4 py-3">#</th>
                  <th className="px-4 py-3">Order No</th>
                  <th className="px-4 py-3">Client</th>
                  <th className="px-4 py-3">Style</th>
                  <th className="px-4 py-3">Colour</th>
                  <th className="px-4 py-3">Line</th>
                  <th className="px-4 py-3">Order Type</th>
                  <th className="px-4 py-3 text-right">Qty to Cut</th>
                  <th className="px-4 py-3">Delivery Date</th>
                  <th className="px-4 py-3">Priority</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {planOrderedOrders.map((order, idx) => {
                  const { label, cls } = priorityLabel(order.deliveryDate, today);
                  return (
                    <tr
                      key={order.id}
                      draggable
                      onDragStart={(e) => handleDragStart(e, idx)}
                      onDragOver={(e) => handleDragOver(e, idx)}
                      onDragEnd={handleDragEnd}
                      className={`transition-colors cursor-grab active:cursor-grabbing ${dragOverDisplay === idx ? "bg-primary/10 border-t-2 border-primary" : "hover:bg-muted/10"}`}
                      data-testid={`row-plan-order-${order.id}`}
                    >
                      <td className="px-2 py-3 text-muted-foreground print:hidden">
                        <GripVertical className="w-4 h-4 opacity-40" />
                      </td>
                      <td className="px-4 py-3 text-muted-foreground font-medium">{idx + 1}</td>
                      <td className="px-4 py-3 font-semibold text-foreground"><OrderLink id={order.id}>{order.orderNo}</OrderLink></td>
                      <td className="px-4 py-3 text-foreground">{order.client}</td>
                      <td className="px-4 py-3 text-foreground">{order.styleName}</td>
                      <td className="px-4 py-3 text-muted-foreground">{order.colour}</td>
                      <td className="px-4 py-3 text-muted-foreground">{order.garmentType || "Other"}</td>
                      <td className="px-4 py-3 text-muted-foreground">{order.orderType || "CMT"}</td>
                      <td className="px-4 py-3 text-right font-semibold text-foreground text-base">{order.orderedQuantity.toLocaleString()}</td>
                      <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                        {order.deliveryDate ? format(parseISO(order.deliveryDate), "MMM dd, yyyy") : "—"}
                      </td>
                      <td className={`px-4 py-3 text-xs ${cls}`}>{label}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-secondary/30 border-t-2 border-border font-semibold">
                <tr>
                  <td colSpan={8} className="px-4 py-3 text-foreground">Total</td>
                  <td className="px-4 py-3 text-right text-foreground text-base">{totalPlanUnits.toLocaleString()}</td>
                  <td colSpan={2} className="px-4 py-3"></td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Footer note */}
          <div className="px-5 py-3 bg-amber-50 dark:bg-amber-950/20 border-t border-amber-200 dark:border-amber-800 flex items-start gap-2 text-xs text-amber-800 dark:text-amber-400">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Orders marked <strong>OVERDUE</strong> or <strong>URGENT</strong> should be prioritised. Ensure all panels are checked before cutting commences. Update cut quantities in the order record once cutting is complete.
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
