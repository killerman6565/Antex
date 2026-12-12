import { useState, useMemo } from "react";
import { useOrders } from "@/modules/om/hooks/use-orders";
import { useConfig } from "@/modules/om/hooks/use-config";
import { format, isAfter, isBefore, parseISO, startOfDay } from "date-fns";
import { Download, Database, Search, X, SlidersHorizontal, CalendarRange } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Loader2 } from "lucide-react";

const COLUMNS = [
  { key: "orderNo",             label: "Order No" },
  { key: "client",              label: "Client" },
  { key: "styleName",           label: "Style" },
  { key: "description",         label: "Description" },
  { key: "colour",              label: "Colour" },
  { key: "garmentType",         label: "Line" },
  { key: "orderType",           label: "Order Type" },
  { key: "status",              label: "Status" },
  { key: "orderedQuantity",     label: "Ordered" },
  { key: "cutQuantity",         label: "Cut" },
  { key: "dispatchedQuantity",  label: "Dispatched" },
  { key: "balance",             label: "Balance" },
  { key: "variances",           label: "Variances" },
  { key: "materialDeliveryDate",label: "Mat. Delivery" },
  { key: "deliveryDate",        label: "Delivery Date" },
  { key: "dispatchedDate",      label: "Dispatched Date" },
  { key: "isOnTimeFull",        label: "OTIF" },
  { key: "comments",            label: "Comments" },
];

const DATE_FIELDS = [
  { key: "deliveryDate",         label: "Delivery Date" },
  { key: "materialDeliveryDate", label: "Mat. Delivery Date" },
  { key: "dispatchedDate",       label: "Dispatched Date" },
];

const STATUSES = ["Cut","Prepping","On-Line","Packing","Dispatched","Paused","Awaiting material","Issued for cutting","Outwork","Laundry","Ready to Go","Part Delivered","Production Complete"];
const FALLBACK_GARMENT_TYPES = ["T-shirts", "Boxers", "Shorts", "Chinos", "Durban", "Sample", "Other"];
const ORDER_TYPES   = ["Stitch", "CMT", "Full Supply"];
const OTIF_OPTIONS  = ["Yes", "No"];

function fmtDate(v: any) {
  if (!v) return "—";
  try { return format(new Date(v), "dd MMM yyyy"); } catch { return v; }
}

function cellValue(key: string, val: any) {
  if (val === null || val === undefined || val === "") return "—";
  if (key === "isOnTimeFull") return val ? "Yes" : "No";
  if (key.toLowerCase().includes("date")) return fmtDate(val);
  return String(val);
}

function getStatusClass(status: string) {
  switch (status) {
    case "Cut":                 return "text-green-700 font-semibold";
    case "Prepping":            return "text-amber-700 font-semibold";
    case "On-Line":             return "text-slate-600 font-semibold";
    case "Packing":             return "text-green-700 font-semibold";
    case "Dispatched":          return "text-green-700 font-semibold";
    case "Paused":              return "text-amber-700 font-semibold";
    case "Awaiting material":   return "text-amber-600 font-semibold";
    case "Issued for cutting":  return "text-slate-700 font-semibold";
    case "Outwork":             return "text-green-600 font-semibold";
    case "Laundry":             return "text-red-600 font-semibold";
    case "Ready to Go":         return "text-green-800 font-semibold";
    case "Part Delivered":      return "text-red-700 font-semibold";
    case "Production Complete": return "text-slate-500 font-semibold";
    case "Cancelled":           return "text-slate-400 font-semibold";
    default: return "";
  }
}

function downloadCSV(orders: any[]) {
  const header = COLUMNS.map(c => c.label).join(",");
  const escape = (v: any) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    return s.includes(",") || s.includes('"') || s.includes("\n")
      ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = orders.map(o =>
    COLUMNS.map(c => {
      const v = o[c.key];
      if (c.key === "isOnTimeFull") return v ? "Yes" : "No";
      return escape(v);
    }).join(",")
  );
  const csv = [header, ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `all-data-${format(new Date(), "yyyy-MM-dd")}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

const ALL = "all";

function toDay(str: string): Date {
  return startOfDay(parseISO(str));
}

export default function DataView() {
  const { data: orders = [], isLoading } = useOrders();
  const { data: cfg } = useConfig();

  const [search,      setSearch]      = useState("");
  const [status,      setStatus]      = useState(ALL);
  const [garmentType, setGarmentType] = useState(ALL);
  const [orderType,   setOrderType]   = useState(ALL);
  const [otif,        setOtif]        = useState(ALL);
  const [client,      setClient]      = useState(ALL);

  // Date range
  const [dateField, setDateField] = useState("deliveryDate");
  const [dateFrom,  setDateFrom]  = useState("");
  const [dateTo,    setDateTo]    = useState("");

  const clients = useMemo(() => {
    const set = new Set<string>();
    orders.forEach((o: any) => { if (o.client) set.add(o.client); });
    return Array.from(set).sort();
  }, [orders]);

  // Garment types come from Settings. Any type already on an order stays filterable so no order is hidden.
  const garmentOptions = useMemo(() => {
    const central = cfg?.garments && cfg.garments.length ? cfg.garments : FALLBACK_GARMENT_TYPES;
    const set = new Set<string>(central);
    orders.forEach((o: any) => { if (o.garmentType) set.add(o.garmentType); });
    return Array.from(set);
  }, [cfg, orders]);

  const dateActive = !!(dateFrom || dateTo);
  const activeFilterCount =
    [status, garmentType, orderType, otif, client].filter(v => v !== ALL).length +
    (search.trim() ? 1 : 0) +
    (dateActive ? 1 : 0);

  const filtered = useMemo(() => {
    return orders.filter((o: any) => {
      if (status      !== ALL && o.status      !== status)                   return false;
      if (garmentType !== ALL && (o.garmentType || "Other") !== garmentType) return false;
      if (orderType   !== ALL && (o.orderType   || "CMT")   !== orderType)   return false;
      if (client      !== ALL && o.client       !== client)                   return false;
      if (otif        !== ALL) {
        if ((o.isOnTimeFull ? "Yes" : "No") !== otif) return false;
      }
      if (dateFrom || dateTo) {
        const raw = o[dateField];
        if (!raw) return false;
        try {
          const d = toDay(raw);
          if (dateFrom && isBefore(d, toDay(dateFrom))) return false;
          if (dateTo   && isAfter(d,  toDay(dateTo)))   return false;
        } catch { return false; }
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        const match = COLUMNS.some(c => {
          const v = o[c.key];
          return v !== null && v !== undefined && String(v).toLowerCase().includes(q);
        });
        if (!match) return false;
      }
      return true;
    });
  }, [orders, search, status, garmentType, orderType, otif, client, dateField, dateFrom, dateTo]);

  const clearAll = () => {
    setSearch(""); setStatus(ALL); setGarmentType(ALL);
    setOrderType(ALL); setOtif(ALL); setClient(ALL);
    setDateFrom(""); setDateTo(""); setDateField("deliveryDate");
  };

  return (
    <div className="space-y-5 pb-12">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-foreground flex items-center gap-2">
            <Database className="w-6 h-6 text-primary" />
            Data
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Complete record of all orders — every entry, every field.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => downloadCSV(filtered)}
          disabled={isLoading || filtered.length === 0}
          className="gap-2 shrink-0"
          data-testid="button-data-download-csv"
        >
          <Download className="h-4 w-4" />
          Export CSV
        </Button>
      </div>

      {/* Filter panel */}
      <div className="rounded-xl border bg-card px-4 py-3 space-y-3">
        {/* Panel header */}
        <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
          <SlidersHorizontal className="w-3.5 h-3.5" />
          Filters
          {activeFilterCount > 0 && (
            <span className="ml-1 px-1.5 py-0.5 rounded-full bg-primary/10 text-primary text-[11px] font-semibold">
              {activeFilterCount}
            </span>
          )}
          {activeFilterCount > 0 && (
            <button
              onClick={clearAll}
              className="ml-auto text-[11px] text-muted-foreground hover:text-destructive flex items-center gap-1 font-medium normal-case tracking-normal"
              data-testid="button-data-clear-filters"
            >
              <X className="w-3 h-3" /> Clear all
            </button>
          )}
        </div>

        {/* Row 1 — categorical filters */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {/* Search */}
          <div className="relative col-span-2 sm:col-span-3 lg:col-span-2">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <Input
              placeholder="Search any field…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="pl-8 pr-8 h-8 text-sm"
              data-testid="input-data-search"
            />
            {search && (
              <button
                onClick={() => setSearch("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <Select value={client} onValueChange={setClient}>
            <SelectTrigger className="h-8 text-sm" data-testid="filter-client">
              <SelectValue placeholder="Client" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All Clients</SelectItem>
              {clients.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>

          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="h-8 text-sm" data-testid="filter-status">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All Statuses</SelectItem>
              {STATUSES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
            </SelectContent>
          </Select>

          <Select value={garmentType} onValueChange={setGarmentType}>
            <SelectTrigger className="h-8 text-sm" data-testid="filter-garment-type">
              <SelectValue placeholder="Line" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All Lines</SelectItem>
              {garmentOptions.map(g => <SelectItem key={g} value={g}>{g}</SelectItem>)}
            </SelectContent>
          </Select>

          <Select value={orderType} onValueChange={setOrderType}>
            <SelectTrigger className="h-8 text-sm" data-testid="filter-order-type">
              <SelectValue placeholder="Order Type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All Types</SelectItem>
              {ORDER_TYPES.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
            </SelectContent>
          </Select>

          <Select value={otif} onValueChange={setOtif}>
            <SelectTrigger className="h-8 text-sm" data-testid="filter-otif">
              <SelectValue placeholder="OTIF" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Any OTIF</SelectItem>
              {OTIF_OPTIONS.map(o => <SelectItem key={o} value={o}>OTIF: {o}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        {/* Row 2 — date range */}
        <div className="border-t pt-3 flex flex-wrap items-end gap-3">
          <CalendarRange className="w-3.5 h-3.5 text-muted-foreground mt-5 shrink-0" />

          {/* Date field selector */}
          <div className="flex flex-col gap-1 min-w-[170px]">
            <Label className="text-[11px] text-muted-foreground font-semibold">Date field</Label>
            <Select value={dateField} onValueChange={setDateField}>
              <SelectTrigger className="h-8 text-sm" data-testid="filter-date-field">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DATE_FIELDS.map(f => <SelectItem key={f.key} value={f.key}>{f.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          {/* From */}
          <div className="flex flex-col gap-1">
            <Label className="text-[11px] text-muted-foreground font-semibold">From</Label>
            <Input
              type="date"
              value={dateFrom}
              onChange={e => setDateFrom(e.target.value)}
              className="h-8 text-sm w-36"
              data-testid="filter-date-from"
            />
          </div>

          {/* To */}
          <div className="flex flex-col gap-1">
            <Label className="text-[11px] text-muted-foreground font-semibold">To</Label>
            <Input
              type="date"
              value={dateTo}
              onChange={e => setDateTo(e.target.value)}
              className="h-8 text-sm w-36"
              data-testid="filter-date-to"
            />
          </div>

          {dateActive && (
            <button
              onClick={() => { setDateFrom(""); setDateTo(""); }}
              className="text-[11px] text-muted-foreground hover:text-destructive flex items-center gap-1 font-medium mb-0.5"
              data-testid="button-clear-date-range"
            >
              <X className="w-3 h-3" /> Clear dates
            </button>
          )}
        </div>

        {/* Result count */}
        <p className="text-xs text-muted-foreground pt-0.5">
          {isLoading ? "Loading…" : (
            <>
              Showing <span className="font-semibold text-foreground">{filtered.length}</span> of{" "}
              <span className="font-semibold text-foreground">{orders.length}</span> orders
            </>
          )}
        </p>
      </div>

      {/* Table */}
      <div className="rounded-xl border overflow-hidden bg-background shadow-sm">
        <div className="overflow-x-auto">
          {isLoading ? (
            <div className="p-12 text-center text-muted-foreground">
              <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" />
              Loading data…
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-12 text-center text-muted-foreground">
              <Database className="w-10 h-10 opacity-30 mx-auto mb-3" />
              <p className="font-medium">No records match your filters</p>
              <button onClick={clearAll} className="text-sm text-primary mt-2 hover:underline">
                Clear all filters
              </button>
            </div>
          ) : (
            <table className="w-full text-xs text-left">
              <thead className="bg-secondary/50 text-secondary-foreground font-semibold">
                <tr>
                  <th className="px-3 py-3 whitespace-nowrap">#</th>
                  {COLUMNS.map(c => (
                    <th key={c.key} className="px-3 py-3 whitespace-nowrap">{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((order: any, idx: number) => (
                  <tr
                    key={order.id}
                    className="hover:bg-muted/20 transition-colors"
                    data-testid={`row-data-${order.id}`}
                  >
                    <td className="px-3 py-2.5 text-muted-foreground font-medium">{idx + 1}</td>
                    {COLUMNS.map(c => (
                      <td
                        key={c.key}
                        className={`px-3 py-2.5 whitespace-nowrap ${
                          c.key === "status" ? getStatusClass(order[c.key]) :
                          c.key === "isOnTimeFull"
                            ? (order[c.key] ? "text-green-600 font-semibold" : "text-muted-foreground")
                            : ["orderedQuantity","cutQuantity","dispatchedQuantity","balance","variances"].includes(c.key)
                              ? "text-right font-medium tabular-nums" : ""
                        }`}
                      >
                        {cellValue(c.key, order[c.key])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-secondary/20 border-t-2 border-border font-semibold text-xs">
                <tr>
                  <td className="px-3 py-2.5 text-muted-foreground" colSpan={2}>Totals</td>
                  {COLUMNS.slice(1).map(c => {
                    const numericKeys = ["orderedQuantity","cutQuantity","dispatchedQuantity","balance","variances"];
                    if (numericKeys.includes(c.key)) {
                      const sum = filtered.reduce((s: number, o: any) => s + (Number(o[c.key]) || 0), 0);
                      return (
                        <td key={c.key} className="px-3 py-2.5 text-right tabular-nums">
                          {sum.toLocaleString()}
                        </td>
                      );
                    }
                    return <td key={c.key} className="px-3 py-2.5" />;
                  })}
                </tr>
              </tfoot>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
