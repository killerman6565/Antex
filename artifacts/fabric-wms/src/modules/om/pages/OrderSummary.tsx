import { useState, useMemo, useEffect, Fragment } from "react";
import { useOrders } from "@/modules/om/hooks/use-orders";
import { format, parseISO, startOfDay } from "date-fns";
import { Loader2, Package, Printer, GripVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { OrderLink } from "@/modules/om/components/orders/OrderLink";

const GARMENT_TYPES = ["T-shirts", "Boxers", "Shorts", "Chinos", "Durban", "Sample", "Other"] as const;
type GarmentType = typeof GARMENT_TYPES[number];
type PrintMode = "line" | "client";

function getStatusBadgeClass(status: string) {
  switch (status) {
    case "Cut":                 return "badge-cut";
    case "Prepping":            return "badge-prepping";
    case "On-Line":             return "badge-online";
    case "Packing":             return "badge-packing";
    case "Dispatched":          return "badge-dispatched";
    case "Paused":              return "badge-paused";
    case "Awaiting material":   return "badge-awaiting-material";
    case "Issued for cutting":  return "badge-issued-for-cutting";
    case "Outwork":             return "badge-outwork";
    case "Laundry":             return "badge-laundry";
    case "Ready to Go":         return "badge-ready-to-go";
    case "Part Delivered":      return "badge-part-delivered";
    case "Production Complete": return "badge-production-complete";
    case "Cancelled":           return "badge-cancelled";
    default: return "bg-gray-100 text-gray-800";
  }
}

function calcBalance(order: any): number {
  return Math.max(0, order.cutQuantity - order.dispatchedQuantity);
}

function getStatusPrintColor(status: string) {
  switch (status) {
    case "Cut":                 return "#394e6b";
    case "Prepping":            return "#c2410c";
    case "On-Line":             return "#738eb4";
    case "Packing":             return "#1e7773";
    case "Dispatched":          return "#1b6a66";
    case "Paused":              return "#92660e";
    case "Awaiting material":   return "#b47b09";
    case "Issued for cutting":  return "#5b7ba7";
    case "Outwork":             return "#56749f";
    case "Laundry":             return "#dc2626";
    case "Ready to Go":         return "#15524f";
    case "Part Delivered":      return "#3e5473";
    case "Production Complete": return "#475569";
    case "Cancelled":           return "#6b7280";
    default: return "#6b7280";
  }
}

function priorityLabel(deliveryDate: string): { label: string; cls: string } {
  if (!deliveryDate) return { label: "—", cls: "text-muted-foreground" };
  try {
    const d = parseISO(deliveryDate);
    const today = startOfDay(new Date());
    const diff = Math.ceil((d.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    if (diff < 0) return { label: "OVERDUE", cls: "text-red-600 font-semibold" };
    if (diff <= 7) return { label: "URGENT", cls: "text-amber-500 font-semibold" };
    if (diff <= 14) return { label: "HIGH", cls: "text-amber-500 font-semibold" };
    return { label: "NORMAL", cls: "text-slate-400" };
  } catch {
    return { label: "—", cls: "text-muted-foreground" };
  }
}

function SortableRow({ order }: { order: any }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: order.id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
    position: isDragging ? "relative" : undefined,
    zIndex: isDragging ? 999 : undefined,
    background: isDragging ? "hsl(var(--muted))" : undefined,
  };

  return (
    <tr
      ref={setNodeRef}
      style={style}
      {...attributes}
      className="hover:bg-muted/20 transition-colors"
      data-testid={`row-order-summary-${order.id}`}
    >
      <td className="px-2 py-3 text-muted-foreground/50 hover:text-muted-foreground cursor-grab active:cursor-grabbing" {...listeners}>
        <GripVertical className="h-4 w-4" />
      </td>
      <td className="px-4 py-3 font-medium text-foreground">{order.client}</td>
      <td className="px-4 py-3 text-muted-foreground"><OrderLink id={order.id}>{order.orderNo}</OrderLink></td>
      <td className="px-4 py-3 font-medium">{order.styleName}</td>
      <td className="px-4 py-3 text-muted-foreground">{order.colour || "-"}</td>
      <td className="px-4 py-3 text-right font-medium">{order.orderedQuantity}</td>
      <td className="px-4 py-3 text-right">{order.cutQuantity}</td>
      <td className="px-4 py-3 text-right font-semibold text-foreground">{calcBalance(order)}</td>
      <td className="px-4 py-3">
        <span className={`badge-status ${getStatusBadgeClass(order.status)}`}>{order.status}</span>
      </td>
      <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
        {order.deliveryDate ? format(new Date(order.deliveryDate), "dd MMM yyyy") : "-"}
      </td>
      <td className="px-4 py-3 whitespace-nowrap">
        {(() => { const p = priorityLabel(order.deliveryDate); return <span className={`text-xs font-semibold ${p.cls}`}>{p.label}</span>; })()}
      </td>
    </tr>
  );
}

// Shared print styles
const PRINT_STYLES = `
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: 'DM Sans', Arial, sans-serif; font-size: 12px; color: #111; background: #fff; padding: 24px; }
  .doc-header { background: #1f2a3a; color: #fff; padding: 18px 24px; border-radius: 8px 8px 0 0; display: flex; justify-content: space-between; align-items: flex-end; }
  .doc-header h1 { font-size: 20px; font-weight: 700; color: #fff; }
  .doc-header p { font-size: 11px; color: rgba(255,255,255,0.65); margin-top: 2px; }
  .doc-meta { font-size: 11px; color: rgba(255,255,255,0.8); text-align: right; }
  .section { margin-top: 20px; border: 1px solid #e2e8f0; border-radius: 6px; overflow: hidden; page-break-inside: avoid; }
  .section-header { display: flex; justify-content: space-between; align-items: center; padding: 8px 14px; background: #f2f4f8; border-bottom: 1px solid #e2e8f0; }
  .section-title { font-weight: 700; font-size: 13px; color: #1f2a3a; }
  .section-count { font-size: 11px; color: #64748b; }
  table { width: 100%; border-collapse: collapse; }
  thead { background: #f9fafc; }
  th { padding: 7px 10px; font-size: 9px; text-transform: uppercase; letter-spacing: 0.05em; color: #475569; border-bottom: 1px solid #cbd4e1; text-align: left; }
  td { padding: 7px 10px; border-bottom: 1px solid #f2f4f8; vertical-align: middle; }
  tfoot td { font-weight: 600; background: #f9fafc; border-top: 1px solid #cbd4e1; border-bottom: none; }
  .text-right { text-align: right; }
  .fw { font-weight: 600; }
  .nowrap { white-space: nowrap; }
  @media print { body { padding: 0; } .section { page-break-inside: avoid; } }
`;

function buildTableRows(rows: any[]): string {
  return rows.map(order => `
    <tr>
      <td>${order.client}</td>
      <td>${order.orderNo}</td>
      <td>${order.styleName}</td>
      <td>${order.colour || "-"}</td>
      <td class="text-right">${order.orderedQuantity}</td>
      <td class="text-right">${order.cutQuantity}</td>
      <td class="text-right fw">${calcBalance(order)}</td>
      <td><span style="color:${getStatusPrintColor(order.status)};font-weight:600">${order.status}</span></td>
      <td class="nowrap">${order.deliveryDate ? format(new Date(order.deliveryDate), "dd MMM yyyy") : "-"}</td>
    </tr>
  `).join("");
}

function buildSection(title: string, rows: any[], countLabel: string): string {
  const totalOrdered = rows.reduce((s: number, o: any) => s + o.orderedQuantity, 0);
  const totalBalance = rows.reduce((s: number, o: any) => s + calcBalance(o), 0);
  return `
    <div class="section">
      <div class="section-header">
        <span class="section-title">${title}</span>
        <span class="section-count">${countLabel}</span>
      </div>
      <table>
        <thead>
          <tr>
            <th>Client</th>
            <th>Order No</th>
            <th>Style</th>
            <th>Colour</th>
            <th class="text-right">Ordered</th>
            <th class="text-right">Cut</th>
            <th class="text-right">Balance</th>
            <th>Status</th>
            <th class="nowrap">Delivery Date</th>
          </tr>
        </thead>
        <tbody>${buildTableRows(rows)}</tbody>
        <tfoot>
          <tr>
            <td colspan="4" class="fw">Totals</td>
            <td class="text-right fw">${totalOrdered.toLocaleString()}</td>
            <td></td>
            <td class="text-right fw">${totalBalance.toLocaleString()}</td>
            <td colspan="2"></td>
          </tr>
        </tfoot>
      </table>
    </div>
  `;
}

export default function OrderSummary() {
  const { data: orders = [], isLoading } = useOrders();

  const activeOrders = useMemo(() =>
    orders.filter((o: any) => o.status !== "Dispatched" && o.status !== "Cancelled"),
    [orders]
  );

  // One tab per client that has active orders, sorted alphabetically
  const clients = useMemo(() => {
    const set = new Set<string>();
    activeOrders.forEach((o: any) => set.add(o.client || "Unknown"));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeOrders]);

  const [activeTab, setActiveTab] = useState<string>("");
  useEffect(() => {
    if (clients.length > 0 && !clients.includes(activeTab)) setActiveTab(clients[0]);
  }, [clients, activeTab]);

  // Drag-and-drop order of rows within each client tab
  const [tabOrders, setTabOrders] = useState<Record<string, any[]>>({});
  useEffect(() => {
    setTabOrders(prev => {
      const next: Record<string, any[]> = {};
      for (const c of clients) {
        const ids = activeOrders.filter((o: any) => (o.client || "Unknown") === c).map((o: any) => o.id);
        const existing = (prev[c] || []).filter(id => ids.includes(id));
        const added = ids.filter((id: any) => !(prev[c] || []).includes(id));
        next[c] = [...existing, ...added];
      }
      return next;
    });
  }, [activeOrders, clients]);

  const countByClient = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const o of activeOrders as any[]) {
      const c = o.client || "Unknown";
      counts[c] = (counts[c] || 0) + 1;
    }
    return counts;
  }, [activeOrders]);

  const orderById = useMemo(() => {
    const map: Record<string, any> = {};
    for (const o of activeOrders as any[]) map[o.id] = o;
    return map;
  }, [activeOrders]);

  const sortedOrders = useMemo(() =>
    (tabOrders[activeTab] || []).filter(id => orderById[id]).map(id => orderById[id]),
    [tabOrders, activeTab, orderById]
  );

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setTabOrders(prev => {
      const ids = prev[activeTab] || [];
      const oldIndex = ids.indexOf(active.id);
      const newIndex = ids.indexOf(over.id);
      return { ...prev, [activeTab]: arrayMove(ids, oldIndex, newIndex) };
    });
  }

  const handlePrint = () => {
    const printWindow = window.open("", "_blank", "width=1000,height=750");
    if (!printWindow) return;
    const subtitle = "Active orders by client, excluding dispatched &amp; cancelled";
    const sections = clients.map(c => {
      const rows = (tabOrders[c] || []).filter(id => orderById[id]).map(id => orderById[id]);
      if (rows.length === 0) return "";
      return buildSection(c, rows, `${rows.length} order${rows.length !== 1 ? "s" : ""}`);
    }).join("");

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Active Order Summary - ${format(new Date(), "dd MMM yyyy")}</title>
        <style>${PRINT_STYLES}</style>
      </head>
      <body>
        <div class="doc-header">
          <div>
            <h1>Active Order Summary</h1>
            <p>${subtitle}</p>
          </div>
          <div class="doc-meta">
            <p>Printed: ${format(new Date(), "dd MMM yyyy, h:mm a")}</p>
            <p>Total active orders: ${activeOrders.length}</p>
          </div>
        </div>
        ${sections}
      </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => { printWindow.print(); printWindow.close(); }, 400);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-foreground">Active Order Summary</h1>
          <p className="text-muted-foreground mt-1 text-sm">Active orders by client, excluding dispatched &amp; cancelled. Drag rows to set the running order.</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={handlePrint}
            disabled={isLoading || activeOrders.length === 0}
            className="gap-2"
            data-testid="button-print-order-summary"
          >
            <Printer className="h-4 w-4" />
            Print Summary
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1 border-b border-border">
        {clients.map((c) => (
          <button
            key={c}
            onClick={() => setActiveTab(c)}
            data-testid={`tab-client-${c}`}
            className={`px-5 py-2.5 text-sm font-medium transition-colors flex items-center gap-2 border-b-2 -mb-px ${
              activeTab === c
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground hover:border-border"
            }`}
          >
            {c}
            <span className={`text-xs px-1.5 py-0.5 rounded-full font-semibold ${
              activeTab === c ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"
            }`}>
              {countByClient[c] || 0}
            </span>
          </button>
        ))}
      </div>

      <div className="rounded-xl border overflow-hidden bg-background">
        <div className="overflow-x-auto">
          {isLoading ? (
            <div className="p-12 text-center text-muted-foreground">
              <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" />
              Loading orders...
            </div>
          ) : sortedOrders.length === 0 ? (
            <div className="p-12 text-center">
              <div className="flex flex-col items-center gap-3 text-muted-foreground">
                <Package className="w-10 h-10 opacity-30" />
                <p className="font-medium text-base">No active orders</p>
                <p className="text-sm">Active orders will appear here, grouped by client.</p>
              </div>
            </div>
          ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <table className="w-full text-sm text-left">
                <thead className="bg-secondary/50 text-secondary-foreground font-medium  text-xs">
                  <tr>
                    <th className="px-2 py-3 w-8"></th>
                    <th className="px-4 py-3">Client</th>
                    <th className="px-4 py-3">Order No</th>
                    <th className="px-4 py-3">Style</th>
                    <th className="px-4 py-3">Colour</th>
                    <th className="px-4 py-3 text-right">Ordered</th>
                    <th className="px-4 py-3 text-right">Cut</th>
                    <th className="px-4 py-3 text-right">Balance</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Delivery Date</th>
                    <th className="px-4 py-3">Priority</th>
                  </tr>
                </thead>
                <SortableContext items={tabOrders[activeTab] || []} strategy={verticalListSortingStrategy}>
                  <tbody className="divide-y divide-border">
                    {sortedOrders.map((order: any) => (
                      <SortableRow key={order.id} order={order} />
                    ))}
                  </tbody>
                </SortableContext>
              </table>
            </DndContext>
          )}
        </div>
      </div>
    </div>
  );
}
