import { useState, useMemo, Fragment } from "react";
import { SortSelect } from "@/components/SortSelect";
import { useOrders, useBulkUpdateStatus, useBulkDeleteOrders, useDeleteOrder, useUpdateOrder } from "@/modules/om/hooks/use-orders";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Search, Download, Edit, Trash2, CheckSquare, Loader2, PackageCheck, ListOrdered, Clock, Plus, Ruler } from "lucide-react";
import { JobSizesDialog } from "@/components/JobSizesDialog";
import { useLocation } from "wouter";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { DateChangeDialog } from "@/modules/om/components/orders/DateChangeDialog";
import { DATE_CHANGES_KEY, logDateChange, useDateChanges, type DateCause, type DateChange } from "@/modules/om/hooks/use-date-changes";
import { isBefore, startOfDay, format } from "date-fns";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { OrderForm } from "@/modules/om/components/orders/OrderForm";
import { OrderLink } from "@/modules/om/components/orders/OrderLink";

type TabType = "active" | "dispatched" | "late" | "cancelled";

function calcBalance(order: any): number {
  return Math.max(0, order.cutQuantity - order.dispatchedQuantity);
}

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

export default function OrdersList() {
  const { data: orders = [], isLoading } = useOrders();
  const bulkUpdateMutation = useBulkUpdateStatus();
  const deleteMutation = useDeleteOrder();
  const bulkDeleteMutation = useBulkDeleteOrders();
  const updateMutation = useUpdateOrder();

  // The dashboard tiles link here with ?tab=active|late|dispatched, &next7=1 and &client=<name>.
  const [initial] = useState(() => {
    const q = new URLSearchParams(window.location.search);
    const t = q.get("tab") || "";
    return {
      tab: (["active", "dispatched", "late", "cancelled"].includes(t) ? t : "active") as TabType,
      next7: q.get("next7") === "1",
      client: q.get("client") || "All",
    };
  });
  const [activeTab, setActiveTab] = useState<TabType>(initial.tab);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("All");
  const [clientFilter, setClientFilter] = useState<string>(initial.client);
  // How the list is ordered. Work still to do is soonest delivery first (what is overdue is on top); finished jobs are newest first. A person can change it.
  const [orderSort, setOrderSort] = useState<string>("");
  const [next7, setNext7] = useState(initial.next7);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [editingOrder, setEditingOrder] = useState<any | null>(null);
  const [sizesFor, setSizesFor] = useState<{ id: string; orderNo: string } | null>(null);
  const [pendingEdit, setPendingEdit] = useState<{ data: any; before: string; after: string } | null>(null);
  const [, setLocation] = useLocation();
  const { byOrder: dateChanges } = useDateChanges();
  const { toast } = useToast();
  // What the critical path says about each open job: overdue steps, the next step, and whether delivery is slipping. Read from the one record the job flow board uses.
  const cpFlags = useQuery<Record<string, any>>({ queryKey: ["cp-flags"], queryFn: async () => { const r = await fetch("/api/chain/cp-flags"); if (!r.ok) return {}; return r.json(); }, staleTime: 60_000 });
  const qc = useQueryClient();

  const today = startOfDay(new Date());

  // Saves an edit. When the delivery date moved, the reason is logged first; if the log cannot be written
  // (for example offline) the reason is kept in the order's comments instead so it is never lost.
  const saveEdit = async (data: any, change?: { before: string; after: string; reason: string; notes: string; cause: DateCause }) => {
    if (!editingOrder) return;
    let payload = data;
    if (change) {
      try {
        await logDateChange({ orderId: String(editingOrder.id), oldDate: change.before, newDate: change.after, reason: change.reason, notes: change.notes, cause: change.cause });
        qc.invalidateQueries({ queryKey: DATE_CHANGES_KEY });
      } catch (e: any) {
        const line = "Delivery date moved " + (change.before || "none") + " to " + (change.after || "none") + " (" + (change.cause === "internal" ? "our delay" : "customer") + "): " + change.reason + (change.notes ? " (" + change.notes + ")" : "");
        payload = { ...data, comments: data.comments ? data.comments + "\n" + line : line };
        toast({ title: "Date change saved in the comments", description: "The change log could not be reached (" + e.message + "), so the reason was added to the order comments.", variant: "destructive" });
      }
    }
    updateMutation.mutate({ id: editingOrder.id, data: payload }, { onSuccess: () => setEditingOrder(null) });
  };

  const submitEdit = (data: any) => {
    const before = String(editingOrder?.deliveryDate || "");
    const after = String(data.deliveryDate || "");
    if (before && before !== after) {
      setPendingEdit({ data, before, after });
      return;
    }
    saveEdit(data);
  };

  const movedBadge = (orderId: string) => {
    const list: DateChange[] = dateChanges.get(String(orderId)) || [];
    if (list.length === 0) return null;
    const tip = list
      .slice()
      .reverse()
      .map((c) => (c.oldDate || "none") + " to " + (c.newDate || "none") + (c.internal ? " (our delay)" : " (customer)") + ", " + c.reason + (c.notes ? " (" + c.notes + ")" : "") + ", " + c.by + " " + c.at.slice(0, 10))
      .join("\n");
    return (
      <span className="ml-2 rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800" title={tip} data-testid={"badge-moved-" + orderId}>
        moved {list.length}x
      </span>
    );
  };

  const handleTabChange = (tab: TabType) => {
    setActiveTab(tab);
    setSelectedIds(new Set());
    setStatusFilter("All");
    setSearchTerm("");
    setClientFilter("All");
  setNext7(false);
  };

  // Tab counts
  // Active is every order that is not dispatched or cancelled, the same count as Open Orders on the dashboard.
  const activeCount = useMemo(() => orders.filter(o => o.status !== "Dispatched" && o.status !== "Cancelled").length, [orders]);
  const dispatchedCount = useMemo(() => orders.filter(o => o.status === "Dispatched").length, [orders]);
  const cancelledCount = useMemo(() => orders.filter(o => o.status === "Cancelled").length, [orders]);
  const lateCount = useMemo(() => orders.filter(o =>
    isBefore(new Date(o.deliveryDate), today) &&
    o.balance > 0 &&
    o.status !== "Cancelled" &&
    o.status !== "Dispatched"
  ).length, [orders]);

  // Tab-split base orders
  const tabOrders = useMemo(() => {
    if (activeTab === "active") return orders.filter(o => o.status !== "Dispatched" && o.status !== "Cancelled");
    if (activeTab === "dispatched") return orders.filter(o => o.status === "Dispatched");
    if (activeTab === "cancelled") return orders.filter(o => o.status === "Cancelled");
    // late
    return orders.filter(o =>
      isBefore(new Date(o.deliveryDate), today) &&
      o.balance > 0 &&
      o.status !== "Cancelled" &&
      o.status !== "Dispatched"
    ).sort((a, b) => new Date(a.deliveryDate).getTime() - new Date(b.deliveryDate).getTime());
  }, [orders, activeTab, today]);

  // Unique clients for the current tab
  const clients = useMemo(() => {
    return Array.from(new Set(tabOrders.map(o => o.client))).sort();
  }, [tabOrders]);

  // Apply search + filters (late tab skips status filter)
  const filteredOrders = useMemo(() => {
    return tabOrders.filter(order => {
      const matchesSearch =
        order.orderNo.toLowerCase().includes(searchTerm.toLowerCase()) ||
        order.styleName.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesStatus = activeTab === "late" || statusFilter === "All" || order.status === statusFilter;
      const matchesClient = clientFilter === "All" || order.client === clientFilter;
      const todayIso = new Date().toLocaleDateString("en-CA");
      const in7Iso = new Date(Date.now() + 7 * 86400000).toLocaleDateString("en-CA");
      const matchesNext7 = !next7 || (!!order.deliveryDate && order.deliveryDate >= todayIso && order.deliveryDate <= in7Iso);
      return matchesSearch && matchesStatus && matchesClient && matchesNext7;
    });
  }, [tabOrders, searchTerm, statusFilter, clientFilter, activeTab, next7]);

  const sortKey = orderSort || (activeTab === "dispatched" || activeTab === "cancelled" ? "latest" : "soonest");
  const sortedOrders = useMemo(() => {
    const t = (o: any) => (o.deliveryDate ? new Date(o.deliveryDate).getTime() : Number.MAX_SAFE_INTEGER);
    const l = [...filteredOrders];
    if (sortKey === "soonest") l.sort((a: any, b: any) => t(a) - t(b));
    else if (sortKey === "latest") l.sort((a: any, b: any) => (b.deliveryDate ? t(b) : -1) - (a.deliveryDate ? t(a) : -1));
    else if (sortKey === "newest") l.sort((a: any, b: any) => Number(b.id) - Number(a.id));
    else if (sortKey === "biggest") l.sort((a: any, b: any) => (b.orderedQuantity || 0) - (a.orderedQuantity || 0));
    else if (sortKey === "no") l.sort((a: any, b: any) => String(a.orderNo).localeCompare(String(b.orderNo)));
    return l;
  }, [filteredOrders, sortKey]);

  // Group by client (customers appear in the order of their first job in the chosen sort)
  const groupedOrders = useMemo(() => {
    const groups: Record<string, typeof orders> = {};
    sortedOrders.forEach(order => {
      if (!groups[order.client]) groups[order.client] = [];
      groups[order.client].push(order);
    });
    return groups;
  }, [sortedOrders]);

  const handleSelectAll = (clientOrders: typeof orders) => {
    const newSelected = new Set(selectedIds);
    const allSelected = clientOrders.every(o => selectedIds.has(o.id));
    clientOrders.forEach(o => {
      if (allSelected) newSelected.delete(o.id);
      else newSelected.add(o.id);
    });
    setSelectedIds(newSelected);
  };

  const toggleSelect = (id: number) => {
    const newSelected = new Set(selectedIds);
    if (newSelected.has(id)) newSelected.delete(id);
    else newSelected.add(id);
    setSelectedIds(newSelected);
  };

  const handleBulkStatus = (newStatus: string) => {
    if (selectedIds.size === 0) return;
    bulkUpdateMutation.mutate(
      { ids: Array.from(selectedIds), status: newStatus },
      { onSuccess: () => setSelectedIds(new Set()) }
    );
  };

  const handleBulkDelete = () => {
    const ids = Array.from(selectedIds).map(String);
    if (ids.length === 0) return;
    const names = orders.filter((o) => ids.includes(String(o.id))).map((o) => o.orderNo);
    const list = names.slice(0, 8).join(", ") + (names.length > 8 ? " and " + (names.length - 8) + " more" : "");
    if (!window.confirm("Delete " + ids.length + (ids.length === 1 ? " order" : " orders") + "?\n\n" + list + "\n\nThis cannot be undone.")) return;
    bulkDeleteMutation.mutate(ids, { onSuccess: () => setSelectedIds(new Set()) });
  };

  const handleExportCsv = () => {
    if (filteredOrders.length === 0) return;
    const headers = [
      "Order No", "Client", "Style", "Colour", "Delivery Date", "Dispatched Date",
      "Status", "Ordered Qty", "Cut Qty", "Dispatched Qty", "Balance", "OTIF"
    ];
    const rows = filteredOrders.map(o => [
      o.orderNo, o.client, o.styleName, o.colour, o.deliveryDate,
      o.dispatchedDate || "",
      o.status, o.orderedQuantity, o.cutQuantity, o.dispatchedQuantity, o.balance, o.isOnTimeFull ? "Yes" : "No"
    ]);
    const csvContent = [
      headers.join(","),
      ...rows.map(r => r.map(cell => `"${cell}"`).join(","))
    ].join("\n");
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute("download", `orders_${activeTab}_${format(new Date(), 'yyyy-MM-dd')}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // ── Late Orders table (separate columns from active/dispatched) ──────────
  const renderLateTable = () => (
    <div className="rounded-xl border overflow-hidden bg-background">
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-secondary/50 text-secondary-foreground font-medium  text-xs">
            <tr>
              <th className="px-4 py-3 w-10"></th>
              <th className="px-4 py-3">Order No</th>
              <th className="px-4 py-3">Style / Colour</th>
              <th className="px-4 py-3">Garment / Lines</th>
              <th className="px-4 py-3">Order Type</th>
              <th className="px-4 py-3">Delivery Date</th>
              <th className="px-4 py-3">Days Overdue</th>
              <th className="px-4 py-3 text-right">Ordered</th>
              <th className="px-4 py-3 text-right">Dispatched</th>
              <th className="px-4 py-3 text-right">Balance</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Critical path</th>
              <th className="px-4 py-3">Comments</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {isLoading ? (
              <tr>
                <td colSpan={14} className="px-4 py-12 text-center text-muted-foreground">
                  <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" />
                  Loading orders...
                </td>
              </tr>
            ) : Object.keys(groupedOrders).length === 0 ? (
              <tr>
                <td colSpan={14} className="px-4 py-16 text-center">
                  <div className="flex flex-col items-center gap-3 text-muted-foreground">
                    <Clock className="w-10 h-10 opacity-30" />
                    <p className="font-medium text-base">No late orders</p>
                    <p className="text-sm">All orders are on track or have been dispatched.</p>
                  </div>
                </td>
              </tr>
            ) : (
              Object.entries(groupedOrders).map(([client, clientOrders]) => (
                <Fragment key={client}>
                  <tr className="bg-muted/30 border-y-2 border-border/80">
                    <td className="px-4 py-2">
                      <input
                        type="checkbox"
                        className="rounded border-gray-300 text-primary focus:ring-primary h-4 w-4"
                        checked={clientOrders.length > 0 && clientOrders.every(o => selectedIds.has(o.id))}
                        onChange={() => handleSelectAll(clientOrders)}
                        data-testid={`checkbox-select-all-late-${client}`}
                      />
                    </td>
                    <td colSpan={14} className="px-4 py-2 font-display font-semibold text-foreground text-base">
                      {client}
                      <span className="text-muted-foreground font-normal text-sm ml-2">
                        ({clientOrders.length} late {clientOrders.length === 1 ? "order" : "orders"})
                      </span>
                    </td>
                  </tr>
                  {clientOrders.map(order => {
                    const daysOverdue = Math.floor(
                      (today.getTime() - new Date(order.deliveryDate).getTime()) / (1000 * 60 * 60 * 24)
                    );
                    const isSelected = selectedIds.has(order.id);
                    return (
                      <tr
                        key={order.id}
                        data-testid={`row-late-order-${order.id}`}
                        className={`bg-destructive/5 hover:bg-destructive/10 transition-colors ${isSelected ? 'bg-primary/5' : ''}`}
                      >
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            className="rounded border-gray-300 text-primary focus:ring-primary h-4 w-4"
                            checked={isSelected}
                            onChange={() => toggleSelect(order.id)}
                            data-testid={`checkbox-late-order-${order.id}`}
                          />
                        </td>
                        <td className="px-4 py-3 font-medium text-foreground"><OrderLink id={order.id}>{order.orderNo}</OrderLink></td>
                        <td className="px-4 py-3">
                          <div className="font-medium">{order.styleName}</div>
                          <div className="text-xs text-muted-foreground">{order.colour}</div>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">{order.garmentType || "Other"}{(order as any).productionLines?.length > 0 && <div className="text-xs text-foreground/80 mt-0.5">{(order as any).productionLines.join(", ")}</div>}</td>
                        <td className="px-4 py-3 text-muted-foreground">{(order as any).orderType || "CMT"}</td>
                        <td className="px-4 py-3 whitespace-nowrap text-destructive font-semibold">
                          {order.deliveryDate ? format(new Date(order.deliveryDate), 'MMM dd, yyyy') : "-"}
                          {movedBadge(order.id)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 text-destructive font-semibold">
                            <Clock className="w-3.5 h-3.5" />
                            {daysOverdue} {daysOverdue === 1 ? "day" : "days"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-medium">{order.orderedQuantity}</td>
                        <td className="px-4 py-3 text-right">{order.dispatchedQuantity}</td>
                        <td className="px-4 py-3 text-right font-semibold text-destructive">{calcBalance(order)}</td>
                        <td className="px-4 py-3">
                          <span className={`badge-status ${getStatusBadgeClass(order.status)}`}>
                            {order.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs" data-testid="order-path">{(() => { const f = cpFlags.data ? cpFlags.data[String(order.id)] : null; if (!f) return <span className="text-muted-foreground">-</span>; return (<div className="leading-snug">{f.overdue > 0 ? <div className={f.colour === "red" ? "font-semibold text-destructive" : "font-medium text-amber-700"}>{f.overdue} overdue{f.worstStep ? ": " + f.worstStep : ""}</div> : <div className="text-muted-foreground">On track</div>}{f.nextStep && <div className="text-muted-foreground">Next: {f.nextStep}</div>}{f.slipDays > 0 && <div className="text-destructive">Slipping {f.slipDays} d</div>}</div>); })()}</td>
                        <td className="px-4 py-3 text-muted-foreground text-xs max-w-[180px] truncate">
                          {order.comments || "-"}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex justify-end gap-2">
                            <Button
                              variant="ghost" size="icon" className="h-8 w-8" title="Colours and sizes"
                              onClick={() => setSizesFor({ id: String(order.id), orderNo: order.orderNo })}
                              data-testid={`button-sizes-${order.id}`}
                            >
                              <Ruler className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost" size="icon" className="h-8 w-8"
                              onClick={() => setEditingOrder(order)}
                              data-testid={`button-edit-late-${order.id}`}
                            >
                              <Edit className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost" size="icon" className="h-8 w-8"
                              onClick={() => {
                                if (confirm('Are you sure you want to delete this order?')) {
                                  deleteMutation.mutate(order.id);
                                }
                              }}
                              data-testid={`button-delete-late-${order.id}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </Fragment>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );

  // ── Active / Dispatched table ────────────────────────────────────────────
  const renderMainTable = () => (
    <div className="rounded-xl border overflow-hidden bg-background">
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-secondary/50 text-secondary-foreground font-medium  text-xs">
            <tr>
              <th className="px-4 py-3 w-10"></th>
              <th className="px-4 py-3">Order No</th>
              <th className="px-4 py-3">Style / Colour</th>
              <th className="px-4 py-3">Garment / Lines</th>
              <th className="px-4 py-3">Order Type</th>
              <th className="px-4 py-3">Delivery Date</th>
              <th className="px-4 py-3">Dispatched Date</th>
              <th className="px-4 py-3 text-right">Ordered</th>
              <th className="px-4 py-3 text-right">Cut</th>
              <th className="px-4 py-3 text-right">Balance</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Critical path</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {isLoading ? (
              <tr>
                <td colSpan={13} className="px-4 py-12 text-center text-muted-foreground">
                  <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" />
                  Loading orders...
                </td>
              </tr>
            ) : Object.keys(groupedOrders).length === 0 ? (
              <tr>
                <td colSpan={13} className="px-4 py-12 text-center text-muted-foreground">
                  {activeTab === "dispatched"
                    ? "No dispatched orders yet."
                    : activeTab === "cancelled"
                      ? "No cancelled orders."
                      : "No active orders found matching criteria."}
                </td>
              </tr>
            ) : (
              Object.entries(groupedOrders).map(([client, clientOrders]) => (
                <Fragment key={client}>
                  <tr className="bg-muted/30 border-y-2 border-border/80">
                    <td className="px-4 py-2">
                      <input
                        type="checkbox"
                        className="rounded border-gray-300 text-primary focus:ring-primary h-4 w-4"
                        checked={clientOrders.length > 0 && clientOrders.every(o => selectedIds.has(o.id))}
                        onChange={() => handleSelectAll(clientOrders)}
                        data-testid={`checkbox-select-all-${client}`}
                      />
                    </td>
                    <td colSpan={13} className="px-4 py-2 font-display font-semibold text-foreground text-base">
                      {client} <span className="text-muted-foreground font-normal text-sm ml-2">({clientOrders.length} orders)</span>
                    </td>
                  </tr>
                  {clientOrders.map(order => {
                    const isOverdue = activeTab === "active" && !!order.deliveryDate && isBefore(new Date(order.deliveryDate), today) && calcBalance(order) > 0 && order.status !== "Cancelled";
                    const isSelected = selectedIds.has(order.id);
                    return (
                      <tr
                        key={order.id}
                        data-testid={`row-order-${order.id}`}
                        className={`hover:bg-muted/20 transition-colors ${isOverdue ? 'row-overdue' : ''} ${isSelected ? 'bg-primary/5' : ''}`}
                      >
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            className="rounded border-gray-300 text-primary focus:ring-primary h-4 w-4"
                            checked={isSelected}
                            onChange={() => toggleSelect(order.id)}
                            data-testid={`checkbox-order-${order.id}`}
                          />
                        </td>
                        <td className="px-4 py-3 font-medium text-foreground"><OrderLink id={order.id}>{order.orderNo}</OrderLink></td>
                        <td className="px-4 py-3">
                          <div className="font-medium">{order.styleName}</div>
                          <div className="text-xs text-muted-foreground">{order.colour}</div>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">{order.garmentType || "Other"}{(order as any).productionLines?.length > 0 && <div className="text-xs text-foreground/80 mt-0.5">{(order as any).productionLines.join(", ")}</div>}</td>
                        <td className="px-4 py-3 text-muted-foreground">{(order as any).orderType || "CMT"}</td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className={isOverdue ? 'text-red-600 font-semibold' : ''}>
                            {order.deliveryDate ? format(new Date(order.deliveryDate), 'MMM dd, yyyy') : "-"}
                          </span>
                          {movedBadge(order.id)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                          {order.dispatchedDate ? format(new Date(order.dispatchedDate), 'MMM dd, yyyy') : "-"}
                        </td>
                        <td className="px-4 py-3 text-right font-medium">{order.orderedQuantity}</td>
                        <td className="px-4 py-3 text-xs" data-testid="order-path">{(() => { const f = cpFlags.data ? cpFlags.data[String(order.id)] : null; if (!f) return <span className="text-muted-foreground">-</span>; return (<div className="leading-snug">{f.overdue > 0 ? <div className={f.colour === "red" ? "font-semibold text-destructive" : "font-medium text-amber-700"}>{f.overdue} overdue{f.worstStep ? ": " + f.worstStep : ""}</div> : <div className="text-muted-foreground">On track</div>}{f.nextStep && <div className="text-muted-foreground">Next: {f.nextStep}</div>}{f.slipDays > 0 && <div className="text-destructive">Slipping {f.slipDays} d</div>}</div>); })()}</td>
                        <td className="px-4 py-3 text-right">{order.cutQuantity}</td>
                        <td className="px-4 py-3 text-right font-semibold text-foreground">{calcBalance(order)}</td>
                        <td className="px-4 py-3">
                          <span className={`badge-status ${getStatusBadgeClass(order.status)}`}>
                            {order.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex justify-end gap-2">
                            <Button
                              variant="ghost" size="icon" className="h-8 w-8" title="Colours and sizes"
                              onClick={() => setSizesFor({ id: String(order.id), orderNo: order.orderNo })}
                              data-testid={`button-sizes-${order.id}`}
                            >
                              <Ruler className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost" size="icon" className="h-8 w-8"
                              onClick={() => setEditingOrder(order)}
                              data-testid={`button-edit-${order.id}`}
                            >
                              <Edit className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost" size="icon" className="h-8 w-8"
                              onClick={() => {
                                if (confirm('Are you sure you want to delete this order?')) {
                                  deleteMutation.mutate(order.id);
                                }
                              }}
                              data-testid={`button-delete-${order.id}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </Fragment>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <div className="space-y-6 pb-12">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-3xl font-display font-semibold text-foreground">Order Management</h2>
          <p className="text-muted-foreground mt-1">Track and update production orders.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" className="gap-2 shadow-sm" onClick={handleExportCsv} data-testid="button-export-csv">
            <Download className="w-4 h-4" /> Export CSV
          </Button>
          <Button className="gap-2 shadow-sm" onClick={() => setLocation("/orders/add")} data-testid="button-add-order">
            <Plus className="w-4 h-4" /> Add order
          </Button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-border">
        <button
          data-testid="tab-active-orders"
          onClick={() => handleTabChange("active")}
          className={`flex items-center gap-2 px-5 py-3 text-sm font-semibold transition-colors border-b-2 -mb-px ${
            activeTab === "active"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <ListOrdered className="w-4 h-4" />
          Active Orders
          <span className={`ml-1 px-2 py-0.5 rounded-full text-xs font-semibold ${
            activeTab === "active" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
          }`}>
            {activeCount}
          </span>
        </button>

        <button
          data-testid="tab-dispatched"
          onClick={() => handleTabChange("dispatched")}
          className={`flex items-center gap-2 px-5 py-3 text-sm font-semibold transition-colors border-b-2 -mb-px ${
            activeTab === "dispatched"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <PackageCheck className="w-4 h-4" />
          Dispatched
          <span className={`ml-1 px-2 py-0.5 rounded-full text-xs font-semibold ${
            activeTab === "dispatched" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
          }`}>
            {dispatchedCount}
          </span>
        </button>

        <button
          data-testid="tab-late-orders"
          onClick={() => handleTabChange("late")}
          className={`flex items-center gap-2 px-5 py-3 text-sm font-semibold transition-colors border-b-2 -mb-px ${
            activeTab === "late"
              ? "border-destructive text-destructive"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <Clock className="w-4 h-4" />
          Late Orders
          <span className={`ml-1 px-2 py-0.5 rounded-full text-xs font-semibold ${
            activeTab === "late"
              ? "bg-destructive text-destructive-foreground"
              : lateCount > 0
                ? "bg-destructive/15 text-destructive"
                : "bg-muted text-muted-foreground"
          }`}>
            {lateCount}
          </span>
        </button>

        <button
          data-testid="tab-cancelled"
          onClick={() => handleTabChange("cancelled")}
          className={`flex items-center gap-2 px-5 py-3 text-sm font-semibold transition-colors border-b-2 -mb-px ${
            activeTab === "cancelled"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          Cancelled
          <span className={`ml-1 px-2 py-0.5 rounded-full text-xs font-semibold ${
            activeTab === "cancelled" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
          }`}>
            {cancelledCount}
          </span>
        </button>
      </div>

      <Card className="shadow-md border-border/50 bg-card">
        <CardContent className="p-4 md:p-6">
          {/* Filters Bar */}
          <div className="flex flex-col lg:flex-row gap-4 mb-6">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder="Search orders or styles..."
                className="pl-9 bg-background"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                data-testid="input-search"
              />
            </div>
            <div className="flex flex-wrap gap-3">
              <label className="flex items-center gap-2 text-sm whitespace-nowrap"><input type="checkbox" checked={next7} onChange={(e) => setNext7(e.target.checked)} data-testid="filter-next-7-days" />Due in next 7 days</label>
              <Select value={clientFilter} onValueChange={setClientFilter}>
                <SelectTrigger className="w-[180px] bg-background" data-testid="select-client-filter">
                  <SelectValue placeholder="All Clients" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="All">All Clients</SelectItem>
                  {clients.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                </SelectContent>
              </Select>
              <SortSelect value={sortKey} onChange={setOrderSort} options={[{ value: "soonest", label: "Soonest delivery first" }, { value: "latest", label: "Latest delivery first" }, { value: "newest", label: "Newest loaded first" }, { value: "biggest", label: "Biggest first" }, { value: "no", label: "Order number" }]} />
              {activeTab === "active" && (
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="w-[180px] bg-background" data-testid="select-status-filter">
                    <SelectValue placeholder="All Statuses" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="All">All Statuses</SelectItem>
                    <SelectItem value="Cut">Cut</SelectItem>
                    <SelectItem value="Prepping">Prepping</SelectItem>
                    <SelectItem value="On-Line">On-Line</SelectItem>
                    <SelectItem value="Packing">Packing</SelectItem>
                    <SelectItem value="Paused">Paused</SelectItem>
                    <SelectItem value="Awaiting material">Awaiting material</SelectItem>
                    <SelectItem value="Issued for cutting">Issued for cutting</SelectItem>
                    <SelectItem value="Outwork">Outwork</SelectItem>
                    <SelectItem value="Laundry">Laundry</SelectItem>
                    <SelectItem value="Ready to Go">Ready to Go</SelectItem>
                    <SelectItem value="Part Delivered">Part Delivered</SelectItem>
                    <SelectItem value="Production Complete">Production Complete</SelectItem>
                  </SelectContent>
                </Select>
              )}
            </div>
          </div>

          {/* Bulk Actions */}
          {selectedIds.size > 0 && (
            <div className="bg-primary/5 border border-primary/20 rounded-lg p-3 mb-6 flex items-center justify-between animate-in fade-in slide-in-from-top-2">
              <div className="flex items-center gap-2 text-primary font-medium text-sm">
                <CheckSquare className="w-4 h-4" />
                {selectedIds.size} orders selected
              </div>
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground mr-2">Change status to:</span>
                <Select onValueChange={handleBulkStatus}>
                  <SelectTrigger className="w-[140px] h-8 text-xs bg-background" data-testid="select-bulk-status">
                    <SelectValue placeholder="Select..." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Cut">Cut</SelectItem>
                    <SelectItem value="Prepping">Prepping</SelectItem>
                    <SelectItem value="On-Line">On-Line</SelectItem>
                    <SelectItem value="Packing">Packing</SelectItem>
                    <SelectItem value="Dispatched">Dispatched</SelectItem>
                    <SelectItem value="Paused">Paused</SelectItem>
                    <SelectItem value="Awaiting material">Awaiting material</SelectItem>
                    <SelectItem value="Issued for cutting">Issued for cutting</SelectItem>
                    <SelectItem value="Outwork">Outwork</SelectItem>
                    <SelectItem value="Laundry">Laundry</SelectItem>
                    <SelectItem value="Ready to Go">Ready to Go</SelectItem>
                    <SelectItem value="Part Delivered">Part Delivered</SelectItem>
                    <SelectItem value="Production Complete">Production Complete</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  variant="outline"
                  size="sm"
                  className="ml-2 h-8 gap-1.5 border-destructive/40 text-xs text-destructive hover:bg-destructive/10"
                  disabled={bulkDeleteMutation.isPending}
                  onClick={handleBulkDelete}
                  data-testid="button-bulk-delete"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete selected
                </Button>
              </div>
            </div>
          )}

          {/* Table */}
          {activeTab === "late" ? renderLateTable() : renderMainTable()}
        </CardContent>
      </Card>

      {/* Edit Order Dialog */}
      <JobSizesDialog
        orderId={sizesFor ? sizesFor.id : null}
        orderNo={sizesFor ? sizesFor.orderNo : undefined}
        onClose={() => setSizesFor(null)}
        onSaved={() => qc.invalidateQueries({ queryKey: ["/api/orders"] })}
      />
      <Dialog open={!!editingOrder} onOpenChange={(open) => !open && setEditingOrder(null)}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl">Edit Order: {editingOrder?.orderNo}</DialogTitle>
          </DialogHeader>
          {editingOrder && (
            <div className="py-4">
              <OrderForm
                key={editingOrder.id}
                defaultValues={editingOrder}
                isPending={updateMutation.isPending}
                submitLabel="Update Order"
                onSubmit={submitEdit}
              />
            </div>
          )}
        </DialogContent>
      </Dialog>

      <DateChangeDialog
        open={!!pendingEdit}
        orderNo={editingOrder?.orderNo || ""}
        oldDate={pendingEdit?.before || ""}
        newDate={pendingEdit?.after || ""}
        onCancel={() => setPendingEdit(null)}
        onConfirm={(reason, notes, _newDate, cause) => {
          const p = pendingEdit;
          setPendingEdit(null);
          if (p) saveEdit(p.data, { before: p.before, after: p.after, reason, notes, cause });
        }}
      />
    </div>
  );
}
