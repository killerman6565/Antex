import { useState, useRef, useEffect, useMemo } from "react";
import { Link } from "wouter";
import {
  useGetRolls, getGetRollsQueryKey,
  useGetRoll, getGetRollQueryKey,
  type GetRollsCategory, type GetRollsStatus
} from "@workspace/api-client-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SortSelect } from "@/components/SortSelect";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow
} from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Search, Printer, Scissors, FilterX, AlertCircle, ArrowLeftRight, MapPin, Download, Trash2, X, Package, Pencil, ChevronRight, TriangleAlert } from "lucide-react";
import { LOGO_URL } from "@/lib/brand";
import { useToast } from "@/hooks/use-toast";
import { RollThumb } from "@/components/roll-thumb";
import { AuthenticatedImage } from "@/components/authenticated-asset";
import { EditRollDialog } from "@/components/edit-roll-dialog";
import { format } from "date-fns";
import { useBins } from "@/lib/useBins";
import { qrSvg } from "@/lib/qr";
import { rollScanUrl } from "@/lib/rollLabel";
import { RollLabelsDialog } from "@/components/roll-labels-dialog";

// A real QR code (see lib/qr.ts): the roll's scan link, readable by a phone camera, an iPad and the in-app scanner.
function RollQr({ rollId, size = 88 }: { rollId: string; size?: number }) {
  return <div className="border-4 border-black bg-white" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: qrSvg(rollScanUrl(rollId), { quiet: 1 }).replace("<svg ", "<svg style='width:100%;height:100%' ") }} />;
}

function exportCSV(rolls: any[]) {
  const headers = [
    "Roll ID", "Type", "Colour", "Site", "Bin", "Category",
    "Length (m)", "Balance (m)", "Status", "Supplier", "Customer",
    "PO", "Width", "GSM", "Date In", "Notes",
  ];
  const esc = (v: any) => {
    const s = String(v ?? "");
    return s.includes(",") || s.includes('"') || s.includes("\n")
      ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = rolls.map(r => [
    esc(r.rollId), esc(r.type), esc(r.colour), esc(r.loc),
    esc(r.storageLoc ?? ""), esc(r.cat),
    typeof r.len === "number" ? r.len.toFixed(1) : r.len,
    typeof r.remain === "number" ? r.remain.toFixed(1) : r.remain,
    esc(r.status), esc(r.supplier ?? ""), esc(r.customer ?? ""),
    esc(r.po ?? ""), esc(r.width ?? ""), esc(r.gsm ?? ""),
    esc(r.date ?? ""), esc(r.notes ?? ""),
  ].join(","));
  const csv = [headers.join(","), ...lines].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `fabric-stock-${format(new Date(), "yyyy-MM-dd")}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function Stock() {
  const [search, setSearch] = useState("");
  // The search is sent to the server a moment after typing stops, not on every key (the server returns the whole matching stock).
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(t);
  }, [search]);
  const [location, setLocation] = useState<string>("ALL");
  const [category, setCategory] = useState<GetRollsCategory | "ALL">("ALL");
  const [status, setStatus] = useState<GetRollsStatus | "ALL">("ALL");

  const [selectedRollId, setSelectedRollId] = useState<string | null>(null);
  const [editRoll, setEditRoll] = useState<any | null>(null);

  const [relocateRoll, setRelocateRoll] = useState<{ rollId: string; current: string } | null>(null);
  const [newStorageLoc, setNewStorageLoc] = useState("");
  const [relocating, setRelocating] = useState(false);
  const [deleteRoll, setDeleteRoll] = useState<{ rollId: string; type: string; colour: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [labelSearchInput, setLabelSearchInput] = useState("");
  const [thermal, setThermal] = useState<string[] | null>(null);
  // Many rolls at once: the rows already on the page are passed straight to the label dialog (no request per roll).
  const [thermalRolls, setThermalRolls] = useState<any[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [labelRollId, setLabelRollId] = useState("");
  const labelRef = useRef<HTMLDivElement>(null);

  const { data: labelRoll, isLoading: labelLoading, isError: labelError } = useGetRoll(labelRollId, {
    query: { enabled: labelRollId.length >= 3, queryKey: getGetRollQueryKey(labelRollId), retry: false }
  });

  const queryParams = {
    ...(debouncedSearch ? { search: debouncedSearch } : {}),
    ...(location !== "ALL" ? { location } : {}),
    ...(category !== "ALL" ? { category: category as GetRollsCategory } : {}),
    ...(status !== "ALL" ? { status: status as GetRollsStatus } : {})
  };

  const { data: rolls, isLoading } = useGetRolls(queryParams, {
    query: { queryKey: getGetRollsQueryKey(queryParams) }
  });
  // How the list is ordered. The default is oldest first (FIFO): the oldest roll is issued first. A person can look at it another way, including the fabrics used most.
  const [rollSort, setRollSort] = useState("oldest");
  const usage = useQuery<{ rows: { type: string; metres: number }[] }>({ queryKey: ["/api/rolls/usage"], queryFn: () => fetch("/api/rolls/usage?days=90").then((r) => (r.ok ? r.json() : { rows: [] })), staleTime: 5 * 60_000 });
  const usedBy = useMemo(() => new Map((usage.data ? usage.data.rows : []).map((u) => [u.type, u.metres])), [usage.data]);
  // The roll's date is written day/month/year ("07/08/2026"); read it that way (the browser would read it month first).
  const dayOf = (r: any) => { const m = String(r.date || "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); if (m) return Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])); const t = r.date ? new Date(r.date).getTime() : NaN; return isNaN(t) ? (r.createdAt ? new Date(r.createdAt).getTime() : 0) : t; };
  const sortedRolls = useMemo(() => {
    const l = [...(rolls ?? [])] as any[];
    if (rollSort === "oldest") l.sort((a, b) => dayOf(a) - dayOf(b));
    else if (rollSort === "newest") l.sort((a, b) => dayOf(b) - dayOf(a));
    else if (rollSort === "most") l.sort((a, b) => (b.remain || 0) - (a.remain || 0));
    else if (rollSort === "least") l.sort((a, b) => (a.remain || 0) - (b.remain || 0));
    else if (rollSort === "used") l.sort((a, b) => (usedBy.get(b.type) || 0) - (usedBy.get(a.type) || 0) || dayOf(a) - dayOf(b));
    else if (rollSort === "type") l.sort((a, b) => String(a.type).localeCompare(String(b.type)) || dayOf(a) - dayOf(b));
    return l;
  }, [rolls, rollSort, usedBy]);

  const pickedRolls = useMemo(() => sortedRolls.filter((r: any) => picked.has(r.rollId)), [sortedRolls, picked]);
  const allPicked = sortedRolls.length > 0 && pickedRolls.length === sortedRolls.length;
  const lots = useMemo(() => Array.from(new Set(sortedRolls.map((r: any) => r.colour).filter(Boolean))).sort() as string[], [sortedRolls]);
  const togglePick = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const { data: allRolls } = useGetRolls({}, {
    query: { queryKey: getGetRollsQueryKey({}) }
  });

  const { data: selectedRollDetail, isLoading: isDetailLoading } = useQuery<any>({
    queryKey: ["/api/rolls", selectedRollId],
    queryFn: () => fetch(`/api/rolls/${selectedRollId}`).then(r => r.json()),
    enabled: !!selectedRollId,
  });

  const { binNames } = useBins();
  const binOccupancy = (() => {
    const map: Record<string, number> = {};
    for (const r of allRolls || []) {
      const bin = (r as any).storageLoc;
      if (bin) map[bin] = (map[bin] || 0) + 1;
    }
    return map;
  })();

  const hasFilters = !!(search || location !== "ALL" || category !== "ALL" || status !== "ALL");

  const openRelocate = (rollId: string, current: string) => {
    setRelocateRoll({ rollId, current });
    setNewStorageLoc(current || "");
  };

  const handleRelocate = async () => {
    if (!relocateRoll || !newStorageLoc) return;
    setRelocating(true);
    try {
      const resp = await fetch(`/api/rolls/${relocateRoll.rollId}/relocate`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storageLoc: newStorageLoc, operator: "Stock" }),
      });
      if (!resp.ok) {
        const err = await resp.json();
        throw new Error(err.error || "Relocate failed");
      }
      const updatedRoll = await resp.json();
      queryClient.setQueriesData<any[]>(
        { queryKey: ["/api/rolls"], exact: false },
        (old) => old?.map((r) => r.rollId === relocateRoll.rollId ? updatedRoll : r)
      );
      queryClient.invalidateQueries({ queryKey: ["/api/rolls"] });
      toast({ title: "Roll relocated", description: `${relocateRoll.rollId} moved to bin ${newStorageLoc}` });
      setRelocateRoll(null);
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setRelocating(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteRoll) return;
    setDeleting(true);
    try {
      const resp = await fetch(`/api/rolls/${deleteRoll.rollId}`, { method: "DELETE" });
      if (!resp.ok) {
        const err = await resp.json();
        throw new Error(err.error || "Delete failed");
      }
      queryClient.setQueriesData<any[]>(
        { queryKey: ["/api/rolls"], exact: false },
        (old) => old?.filter((r) => r.rollId !== deleteRoll.rollId)
      );
      queryClient.invalidateQueries({ queryKey: ["/api/rolls"] });
      toast({ title: "Roll deleted", description: `${deleteRoll.rollId} has been removed from the system.` });
      setDeleteRoll(null);
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setDeleting(false);
    }
  };

  const getStatusColor = (s?: string) => {
    switch (s) {
      case "ok":  return "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400 border-green-200 dark:border-green-800";
      case "low": return "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400 border-amber-200 dark:border-amber-800";
      case "out": return "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400 border-red-200 dark:border-red-800";
      default:    return "bg-muted text-muted-foreground";
    }
  };

  const getCategoryColor = (cat: string) => {
    switch (cat) {
      case "STOCK":   return "bg-primary/10 text-primary border-primary/20";
      case "CMT":     return "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400 border-blue-200";
      case "REMNANT": return "bg-slate-100 text-slate-800 dark:bg-slate-900/30 dark:text-slate-400 border-slate-200";
      default:        return "bg-muted";
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Stock Inventory</h1>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="gap-2"
            disabled={!rolls || rolls.length === 0}
            onClick={() => rolls && exportCSV(rolls)}
          >
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
          <Button variant="outline" asChild>
            <Link href="/receive">Receive New</Link>
          </Button>
        </div>
      </div>

      {/* Print Bin Card */}
      <div ref={labelRef} className="no-print order-last">
        <Card>
          <CardContent className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Printer className="h-4 w-4 text-muted-foreground" />
                <span className="font-semibold text-sm">Print Bin Card</span>
              </div>
              {labelRoll && (
                <Button size="sm" onClick={() => window.print()} className="bg-primary text-primary-foreground">
                  <Printer className="h-3.5 w-3.5 mr-1.5" /> Print Card
                </Button>
              )}
            </div>
            <div className="flex gap-2 max-w-sm">
              <div className="relative flex-1">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Enter Roll ID…"
                  className="pl-9 font-mono "
                  value={labelSearchInput}
                  onChange={(e) => setLabelSearchInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") setLabelRollId(labelSearchInput); }}
                />
              </div>
              <Button variant="secondary" onClick={() => setLabelRollId(labelSearchInput)}>Load</Button>
            </div>
            {labelLoading && labelRollId && <p className="text-sm text-muted-foreground">Loading…</p>}
            {labelError && labelRollId && <p className="text-sm text-destructive">Roll not found.</p>}
          </CardContent>
        </Card>
      </div>

      {/* Printable Bin Card */}
      {labelRoll && (
        <div className="print-area order-last bg-white text-black p-8 shadow-xl mx-auto max-w-[800px] border">
          <div className="flex justify-between items-start border-b-2 border-black pb-4 mb-4">
            <div>
              <img src={LOGO_URL} alt="BMA" className="h-10 mb-1" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} onLoad={(e) => { const n = e.currentTarget.nextElementSibling as HTMLElement | null; if (n) n.style.display = "none"; }} />
              <h2 className="text-xl font-semibold  tracking-tighter mb-1">BMA</h2>
              <div className="text-sm font-semibold ">{labelRoll.cat} Fabric Bin Card</div>
            </div>
            <div className="text-right flex flex-col items-end">
              <div className="font-mono text-5xl font-semibold tracking-tighter">{labelRoll.rollId}</div>
              {labelRoll.isRemnant && <div className="bg-black text-white text-xs font-semibold px-2 py-1 mt-1">Remnant</div>}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-x-8 gap-y-4 mb-6">
            <div className="space-y-3 text-sm">
              <div className="flex border-b border-gray-300 pb-1">
                <span className="w-24 font-semibold text-gray-600  text-xs pt-0.5">Type</span>
                <span className="font-semibold flex-1 text-base leading-none">{labelRoll.type}</span>
              </div>
              <div className="flex border-b border-gray-300 pb-1">
                <span className="w-24 font-semibold text-gray-600  text-xs pt-0.5">Dye Lot</span>
                <span className="font-semibold flex-1 text-base leading-none">{labelRoll.colour} {labelRoll.colourCode && `(${labelRoll.colourCode})`}</span>
              </div>
              <div className="flex border-b border-gray-300 pb-1">
                <span className="w-24 font-semibold text-gray-600  text-xs pt-0.5">Supplier</span>
                <span className="font-semibold flex-1">{labelRoll.supplier || "-"}</span>
              </div>
              {labelRoll.customer && (
                <div className="flex border-b border-gray-300 pb-1">
                  <span className="w-24 font-semibold text-gray-600  text-xs pt-0.5">Customer</span>
                  <span className="font-semibold flex-1">{labelRoll.customer}</span>
                </div>
              )}
            </div>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between items-end border-b border-gray-300 pb-1">
                <span className="font-semibold text-gray-600  text-xs">P/L Length (m)</span>
                <span className="font-mono font-semibold text-lg leading-none">{labelRoll.len.toFixed(1)}</span>
              </div>
              <div className="flex justify-between items-end border-b-2 border-black pb-1">
                <span className="font-semibold text-black  text-xs">Current Bal (m)</span>
                <span className="font-mono font-semibold text-2xl leading-none">{labelRoll.remain.toFixed(1)}</span>
              </div>
              <div className="grid grid-cols-2 gap-4 mt-2">
                <div>
                  <div className="font-semibold text-gray-600  text-[11px]">Width</div>
                  <div className="font-semibold text-sm">{labelRoll.width || "-"}</div>
                </div>
                <div>
                  <div className="font-semibold text-gray-600  text-[11px]">GSM</div>
                  <div className="font-semibold text-sm">{labelRoll.gsm || "-"}</div>
                </div>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-4 mb-6">
            {/* REAL SCANNABLE QR CODE */}
            <RollQr rollId={labelRoll.rollId} size={88} />
            <div className="flex-1 text-xs space-y-1">
              <div className="flex"><span className="w-20 font-semibold ">Date In:</span> <span>{labelRoll.date ? new Date(labelRoll.date).toLocaleDateString() : "-"}</span></div>
              <div className="flex"><span className="w-20 font-semibold ">Bin:</span> <span>{(labelRoll as any).storageLoc || "-"}</span></div>
              <div className="flex"><span className="w-20 font-semibold ">PO/DN:</span> <span>{labelRoll.po || "-"}</span></div>
              <div className="flex"><span className="w-20 font-semibold ">Comp:</span> <span>{labelRoll.comp || "-"}</span></div>
            </div>
          </div>
          <div>
            <div className="font-semibold  text-xs bg-black text-white px-2 py-1 mb-2">Usage Log</div>
            <table className="w-full border-collapse border border-black text-sm font-mono">
              <thead>
                <tr className="bg-gray-100">
                  <th className="border border-black p-1 text-left w-24">Date</th>
                  <th className="border border-black p-1 text-right w-16">Issued</th>
                  <th className="border border-black p-1 text-right w-16">Ret'd</th>
                  <th className="border border-black p-1 text-right w-20">Balance</th>
                  <th className="border border-black p-1 text-left">Operator / CO</th>
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: 9 }).map((_, i) => (
                  <tr key={i} className="h-8">
                    <td className="border border-black p-1"></td>
                    <td className="border border-black p-1 bg-gray-50/50"></td>
                    <td className="border border-black p-1"></td>
                    <td className="border border-black p-1 bg-gray-50/50"></td>
                    <td className="border border-black p-1 text-xs tracking-tight"></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Card>
        <CardContent className="p-4 space-y-4">

          <div className="flex flex-col sm:flex-row gap-4 items-center">
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search roll ID, type, colour, supplier..."
                className="pl-9"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2 w-full sm:w-auto items-center">
              <Select value={category} onValueChange={(v: any) => setCategory(v)}>
                <SelectTrigger className="w-[140px]">
                  <SelectValue placeholder="Category" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Categories</SelectItem>
                  <SelectItem value="STOCK">STOCK</SelectItem>
                  <SelectItem value="CMT">CMT</SelectItem>
                  <SelectItem value="REMNANT">REMNANT</SelectItem>
                </SelectContent>
              </Select>
              <Select value={status} onValueChange={(v: any) => setStatus(v)}>
                <SelectTrigger className="w-[140px]">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Statuses</SelectItem>
                  <SelectItem value="ok">OK</SelectItem>
                  <SelectItem value="low">Low</SelectItem>
                  <SelectItem value="out">Depleted</SelectItem>
                </SelectContent>
              </Select>
              <SortSelect value={rollSort} onChange={setRollSort} options={[{ value: "oldest", label: "Oldest first (FIFO)" }, { value: "newest", label: "Newest first" }, { value: "used", label: "Most used fabric first" }, { value: "most", label: "Most metres left" }, { value: "least", label: "Fewest metres left" }, { value: "type", label: "Fabric A to Z" }]} />
              {hasFilters && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => { setSearch(""); setLocation("ALL"); setCategory("ALL"); setStatus("ALL"); }}
                  title="Clear filters"
                >
                  <FilterX className="h-4 w-4" />
                </Button>
              )}
              {/* Row count */}
              {!isLoading && rolls !== undefined && (
                <span className="text-sm text-muted-foreground shrink-0 ml-1">
                  {rolls.length.toLocaleString()} roll{rolls.length !== 1 ? "s" : ""}
                </span>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      <div className={selectedRollId ? "flex flex-col md:flex-row gap-4 items-start" : ""}>
      <div className={selectedRollId ? "flex-1 min-w-0" : "w-full"}>
      <div className="flex items-center gap-2 mb-2 px-3 py-1.5 bg-amber-50 border border-amber-200 rounded-md">
        <span className="text-[11px] text-amber-800 font-medium"><TriangleAlert className="mr-1 inline h-3 w-3 align-[-2px]" strokeWidth={1.75} aria-hidden /> First In, First Out (FIFO) — rolls are sorted oldest to newest by date received. Always issue from the oldest roll first to prevent stock expiry and maintain traceability.</span>
      </div>
      {sortedRolls.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-2 text-sm no-print">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" className="h-4 w-4" checked={allPicked} onChange={() => setPicked(allPicked ? new Set() : new Set(sortedRolls.map((r: any) => r.rollId)))} data-testid="checkbox-select-all-rolls" />
            Select all {sortedRolls.length.toLocaleString()} matching
          </label>
          {lots.length > 1 && (
            <select
              className="h-8 rounded-md border border-input bg-background px-2 text-sm max-w-[220px]"
              value=""
              onChange={(e) => { const lot = e.target.value; if (lot) setPicked((p) => { const n = new Set(p); sortedRolls.forEach((r: any) => { if (r.colour === lot) n.add(r.rollId); }); return n; }); }}
              title="Add every roll of one dye lot to the selection"
            >
              <option value="">Select by dye lot…</option>
              {lots.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          )}
          {pickedRolls.length > 0 && (
            <>
              <span className="text-muted-foreground">{pickedRolls.length.toLocaleString()} selected</span>
              <Button size="sm" onClick={() => setThermalRolls(pickedRolls)} data-testid="button-print-selected-labels">
                <Printer className="h-3.5 w-3.5 mr-1.5" /> Print labels for {pickedRolls.length.toLocaleString()}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>Clear selection</Button>
            </>
          )}
        </div>
      )}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50">
                <TableHead className="w-8"></TableHead>
                <TableHead className="w-[120px] font-semibold">Roll ID</TableHead>
                <TableHead>Type & Dye Lot</TableHead>
                <TableHead>Bin</TableHead>
                <TableHead>Category</TableHead>
                <TableHead className="text-right">Balance (m)</TableHead>
                <TableHead className="text-center">Status</TableHead>
                <TableHead className="text-right w-[260px]">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i}>
                    {Array.from({ length: 8 }).map((_, j) => (
                      <TableCell key={j}>
                        <div className="h-5 bg-muted rounded animate-pulse" />
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              ) : !rolls || rolls.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center text-muted-foreground h-24">
                    <div className="flex flex-col items-center justify-center">
                      <AlertCircle className="h-8 w-8 mb-2 opacity-20" />
                      <p>No rolls found matching your filters.</p>
                      {hasFilters && (
                        <button
                          className="text-xs text-primary underline mt-1"
                          onClick={() => { setSearch(""); setLocation("ALL"); setCategory("ALL"); setStatus("ALL"); }}
                        >
                          Clear all filters
                        </button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                sortedRolls.map((roll) => (
                  <TableRow
                    key={roll.id}
                    className={`hover:bg-muted/30 transition-colors cursor-pointer ${selectedRollId === roll.rollId ? "bg-primary/5 border-l-2 border-l-primary" : ""}`}
                    onClick={() => setSelectedRollId(prev => prev === roll.rollId ? null : roll.rollId)}
                  >
                    <TableCell className="w-8 pr-0" onClick={e => e.stopPropagation()}>
                      <input type="checkbox" className="h-4 w-4" checked={picked.has(roll.rollId)} onChange={() => togglePick(roll.rollId)} aria-label={"Select " + roll.rollId} />
                    </TableCell>
                    <TableCell className="font-mono font-medium text-sm">
                      <div className="flex items-center gap-2">
                        <RollThumb photoPath={(roll as any).photoPath} rollId={roll.rollId} size="sm" />
                        {roll.rollId}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{roll.type}</div>
                      <div className="text-xs text-muted-foreground">Dye lot: {roll.colour || "—"}</div>
                    </TableCell>
                    <TableCell>
                      <button
                        className="flex items-center gap-1.5 group rounded px-1 py-0.5 hover:bg-muted/60 transition-colors"
                        title="Change storage location"
                        onClick={() => openRelocate(roll.rollId, (roll as any).storageLoc || "")}
                      >
                        <ArrowLeftRight className="h-3.5 w-3.5 text-primary/60 group-hover:text-primary shrink-0" />
                        {(roll as any).storageLoc ? (
                          <span className="font-mono text-xs font-semibold text-foreground">{(roll as any).storageLoc}</span>
                        ) : (
                          <span className="text-xs text-muted-foreground italic">—</span>
                        )}
                      </button>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={`text-[11px] font-medium px-1.5 py-0 h-5 ${getCategoryColor(roll.cat)}`}>
                        {roll.cat}
                      </Badge>
                    </TableCell>
                    {/* toFixed(1) for consistent decimal display */}
                    <TableCell className="text-right font-mono text-sm">
                      {typeof roll.remain === "number" ? roll.remain.toFixed(1) : roll.remain}
                    </TableCell>
                    <TableCell className="text-center">
                      <Badge variant="outline" className={`text-[11px]  font-semibold px-1.5 py-0 h-5 ${getStatusColor(roll.status)}`}>
                        {roll.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right" onClick={e => e.stopPropagation()}>
                      <div className="flex justify-end items-center gap-1.5 flex-nowrap">
                        <Button variant="ghost" size="sm" className="h-8 px-2 text-primary" asChild>
                          <Link href={`/issue?rollId=${roll.rollId}`}>
                            <Scissors className="h-3.5 w-3.5 mr-1" />
                            Use
                          </Link>
                        </Button>
                        <Button
                          variant="ghost" size="sm" className="h-8 px-2 text-muted-foreground"
                          onClick={() => setEditRoll(roll)}
                          title="Edit this roll"
                          data-testid={"button-edit-" + roll.rollId}
                        >
                          <Pencil className="h-3.5 w-3.5 mr-1" />
                          Edit
                        </Button>
                        <Button
                          variant="ghost" size="sm" className="h-8 px-2 text-muted-foreground"
                          onClick={() => setThermal([roll.rollId])}
                          title="Print the roll label (QR code and barcode) on the label printer"
                        >
                          <Printer className="h-3.5 w-3.5 mr-1" />
                          Label
                        </Button>
                        <Button
                          variant="ghost" size="sm" className="h-8 px-2 text-destructive hover:text-destructive hover:bg-destructive/10"
                          onClick={() => setDeleteRoll({ rollId: roll.rollId, type: roll.type, colour: roll.colour ?? "Unknown" })}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </Card>
      </div>

      {/* Roll Detail Side Panel */}
      {selectedRollId && (
        <div className="w-full md:w-80 shrink-0 md:sticky md:top-4 md:self-start">
        <Card className="border-primary/20 shadow-md">
          <CardHeader className="pb-2 pt-4 px-4 flex flex-row items-start justify-between space-y-0">
            <CardTitle className="text-sm font-semibold font-mono text-primary flex items-center gap-2">
              <ChevronRight className="h-4 w-4" />
              {selectedRollId}
            </CardTitle>
            <button
              onClick={() => setSelectedRollId(null)}
              className="text-muted-foreground hover:text-foreground transition-colors p-0.5 rounded"
            >
              <X className="h-4 w-4" />
            </button>
          </CardHeader>

          {isDetailLoading ? (
            <CardContent className="pb-4">
              <div className="space-y-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="h-4 bg-muted rounded animate-pulse" />
                ))}
              </div>
            </CardContent>
          ) : selectedRollDetail ? (
            <>
              {/* Photo */}
              {selectedRollDetail.photoPath && (
                <div className="px-4 pb-3">
                  <AuthenticatedImage
                    path={selectedRollDetail.photoPath}
                    alt={selectedRollDetail.rollId}
                    className="w-full h-48 object-cover rounded-lg border"
                  />
                </div>
              )}
              {!selectedRollDetail.photoPath && (
                <div className="mx-4 mb-3 h-32 rounded-lg border-2 border-dashed border-muted-foreground/20 flex items-center justify-center bg-muted/10">
                  <Package className="h-10 w-10 text-muted-foreground/20" />
                </div>
              )}

              {/* Balance hero */}
              <div className="mx-4 mb-3 rounded-lg bg-primary/5 border border-primary/10 p-3 text-center">
                <div className="text-3xl font-semibold font-mono text-primary">
                  {typeof selectedRollDetail.remain === "number" ? selectedRollDetail.remain.toFixed(1) : "—"} m
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  of {typeof selectedRollDetail.len === "number" ? selectedRollDetail.len.toFixed(1) : "—"} m original
                </div>
              </div>

              <Separator />

              {/* Fields */}
              <CardContent className="px-4 py-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
                {[
                  { label: "Type", value: selectedRollDetail.type },
                  { label: "Dye lot", value: selectedRollDetail.colour },
                  { label: "Colour Code", value: selectedRollDetail.colourCode },
                  { label: "Category", value: selectedRollDetail.cat },
                  { label: "Site", value: selectedRollDetail.loc },
                  { label: "Bin", value: selectedRollDetail.storageLoc || "—" },
                  { label: "Width", value: selectedRollDetail.width || "—" },
                  { label: "GSM", value: selectedRollDetail.gsm || "—" },
                  { label: "Composition", value: selectedRollDetail.comp || "—" },
                  { label: "Garment Type", value: selectedRollDetail.garmentType || "—" },
                  { label: "Shade", value: selectedRollDetail.shade || "—" },
                  { label: "Supplier", value: selectedRollDetail.supplier || "—" },
                  { label: "Customer", value: selectedRollDetail.customer || "—" },
                  { label: "PO / DN", value: selectedRollDetail.po || "—" },
                  { label: "Date In", value: selectedRollDetail.date ? (() => { try { return format(new Date(selectedRollDetail.date), "dd MMM yyyy"); } catch { return selectedRollDetail.date; } })() : "—" },
                ].map(({ label, value }) => (
                  <div key={label} className="flex flex-col gap-0.5">
                    <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
                    <span className="font-medium text-sm truncate" title={value}>{value || "—"}</span>
                  </div>
                ))}
                {selectedRollDetail.notes && (
                  <div className="col-span-2 flex flex-col gap-0.5">
                    <span className="text-[11px] font-medium text-muted-foreground">Notes</span>
                    <span className="text-sm text-muted-foreground">{selectedRollDetail.notes}</span>
                  </div>
                )}
              </CardContent>

              <Separator />

              {/* Quick actions */}
              <div className="px-4 py-3 space-y-2">
                <p className="text-xs font-medium text-muted-foreground">Quick Actions</p>
                <Button className="w-full" size="sm" asChild>
                  <Link href={`/issue?rollId=${selectedRollDetail.rollId}`}>
                    <Scissors className="h-3.5 w-3.5 mr-2" /> Issue / Use
                  </Link>
                </Button>
                <Button variant="outline" className="w-full" size="sm"
                  onClick={() => setEditRoll(selectedRollDetail)}
                >
                  <Pencil className="h-3.5 w-3.5 mr-2" /> Edit Roll Details
                </Button>
                <Button variant="outline" className="w-full" size="sm"
                  onClick={() => openRelocate(selectedRollDetail.rollId, selectedRollDetail.storageLoc || "")}
                >
                  <ArrowLeftRight className="h-3.5 w-3.5 mr-2" /> Relocate Bin
                </Button>
                <Button variant="outline" className="w-full" size="sm"
                  onClick={() => setThermal([selectedRollDetail.rollId])}
                >
                  <Printer className="h-3.5 w-3.5 mr-2" /> Print Roll Label
                </Button>
                <Button variant="outline" className="w-full" size="sm"
                  onClick={() => {
                    setLabelSearchInput(selectedRollDetail.rollId);
                    setLabelRollId(selectedRollDetail.rollId);
                    labelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                >
                  <Printer className="h-3.5 w-3.5 mr-2" /> Print Bin Card (A4)
                </Button>
                <Button variant="outline" className="w-full text-destructive hover:text-destructive hover:bg-destructive/10 border-destructive/30" size="sm"
                  onClick={() => setDeleteRoll({ rollId: selectedRollDetail.rollId, type: selectedRollDetail.type, colour: selectedRollDetail.colour })}
                >
                  <Trash2 className="h-3.5 w-3.5 mr-2" /> Delete Roll
                </Button>
              </div>
            </>
          ) : null}
        </Card>
        </div>
      )}
      </div>

      {thermal && <RollLabelsDialog rollIds={thermal} title="Roll label" onClose={() => setThermal(null)} />}
      {thermalRolls && <RollLabelsDialog rolls={thermalRolls} title={"Roll labels (" + thermalRolls.length + ")"} onClose={() => setThermalRolls(null)} />}

      {/* Edit Roll Dialog */}
      {editRoll && (
        <EditRollDialog
          roll={editRoll}
          open={!!editRoll}
          onOpenChange={(open) => { if (!open) setEditRoll(null); }}
          onSaved={(updated) => {
            queryClient.setQueriesData<any[]>(
              { queryKey: ["/api/rolls"], exact: false },
              (old) => old?.map((r) => r.rollId === editRoll.rollId ? updated : r)
            );
            queryClient.invalidateQueries({ queryKey: ["/api/rolls"] });
            queryClient.invalidateQueries({ queryKey: ["/api/rolls", editRoll.rollId] });
            setEditRoll(null);
          }}
        />
      )}

      {/* Relocate Dialog */}
      <Dialog open={!!relocateRoll} onOpenChange={(open) => !open && setRelocateRoll(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ArrowLeftRight className="h-5 w-5 text-primary" />
              Move Roll — {relocateRoll?.rollId}
            </DialogTitle>
            <DialogDescription>
              {relocateRoll?.current
                ? `Currently in bin ${relocateRoll.current}. Select a new storage location.`
                : "Select a storage bin for this roll."}{" "}
              Multiple rolls can share a bin.
            </DialogDescription>
          </DialogHeader>

          <div className="py-3">
            <label className="text-sm font-medium mb-2 flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
              Storage Bin
              <span className="ml-auto text-xs font-normal text-muted-foreground">Badge = rolls in bin</span>
            </label>
            <div className="grid grid-cols-6 gap-1.5 max-h-48 overflow-y-auto">
              {binNames.map(loc => {
                const count = binOccupancy[loc] || 0;
                const isSelected = newStorageLoc === loc;
                return (
                  <button
                    key={loc}
                    type="button"
                    onClick={() => setNewStorageLoc(loc)}
                    className={`relative rounded text-xs font-mono font-semibold py-2 transition-colors border flex flex-col items-center gap-0.5
                      ${isSelected
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-muted/50 text-muted-foreground border-border hover:bg-muted hover:text-foreground"
                      }`}
                  >
                    {loc}
                    {count > 0 && (
                      <span className={`text-[11px] leading-none font-semibold px-1 rounded-full
                        ${isSelected ? "bg-primary-foreground/20 text-primary-foreground" : "bg-foreground/10 text-foreground/60"}`}>
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setRelocateRoll(null)}>Cancel</Button>
            <Button
              disabled={!newStorageLoc || newStorageLoc === relocateRoll?.current || relocating}
              onClick={handleRelocate}
            >
              {relocating ? "Moving..." : `Move to ${newStorageLoc || "…"}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={!!deleteRoll} onOpenChange={(open) => !open && setDeleteRoll(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <Trash2 className="h-5 w-5" />
              Delete Roll — {deleteRoll?.rollId}
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to delete <span className="font-semibold text-foreground">{deleteRoll?.rollId}</span>?{" "}
              This is <span className="font-semibold text-foreground">{deleteRoll?.type} / {deleteRoll?.colour}</span>.
              This action cannot be undone and the roll will be permanently removed from the system.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setDeleteRoll(null)} disabled={deleting}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
              {deleting ? "Deleting..." : "Yes, delete roll"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <style dangerouslySetInnerHTML={{__html: `
        @media print {
          @page { size: portrait; margin: 10mm; }
          body { background: white; }
          .no-print { display: none !important; }
          .print-area { box-shadow: none !important; border: none !important; width: 100% !important; max-width: none !important; margin: 0 !important; padding: 0 !important; }
        }
      `}} />
    </div>
  );
}
