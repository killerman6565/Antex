import { useState, useEffect, useMemo } from "react";
import { RollThumb } from "@/components/roll-thumb";
import { useLocation } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { 
  useGetRoll, 
  useIssueRoll, 
  useReturnRoll, 
  useGetRolls,
  getGetRollQueryKey,
  getGetRollsQueryKey
} from "@workspace/api-client-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { ScanBox } from "@/components/scan-box";
import { apiJson } from "@/lib/jobTypes";
import { issueSchema, returnSchema, RETURN_REASONS, QUALITY_REASONS, STATUS_COLORS, RollRow } from "./issue-parts";
import { Search, Scissors, ArrowDownToLine, Barcode, SlidersHorizontal, X, ChevronRight, TriangleAlert, Check, Layers, AlertCircle, CheckCircle2, ShieldAlert } from "lucide-react";

const today = new Date().toISOString().slice(0, 10);


export default function IssueReturn() {
  const [searchMode, setSearchMode] = useState<"barcode" | "filter">("filter");

  // Barcode mode state
  const [barcodeInput, setBarcodeInput] = useState("");
  const [barcodeSearch, setBarcodeSearch] = useState("");

  // Filter mode state
  const [filterType, setFilterType] = useState("ALL");
  const [filterColour, setFilterColour] = useState("ALL");
  const [filterCode, setFilterCode] = useState("");

  const [selectedRollId, setSelectedRollId] = useState<string>(() =>
    new URLSearchParams(window.location.search).get("rollId") || ""
  );
  // A roll counts as verified once its label has been scanned (or its ID typed in full). A link from a label's QR code
  // (?scan=1) arrives verified; picking a roll from a list does not, so the right roll has to be confirmed at the rack.
  const [verified, setVerified] = useState<boolean>(() => new URLSearchParams(window.location.search).get("scan") === "1");
  const [mismatch, setMismatch] = useState("");
  const [scanMsg, setScanMsg] = useState("");
  // When a label cannot be scanned the roll can be confirmed by hand, but only with a reason and a name, and the issue is recorded as such.
  const [manual, setManual] = useState<{ reason: string; by: string } | null>(null);
  const [mReason, setMReason] = useState("");
  const [mBy, setMBy] = useState("");
  const [mTick, setMTick] = useState(false);
  const manualTag = manual ? "MANUAL CONFIRMATION (label not scanned): " + manual.reason + " - confirmed by " + manual.by : "";
  const withManual = <T extends { notes?: string }>(d: T): T => (manual ? ({ ...d, notes: [d.notes, manualTag].filter(Boolean).join(" | ") } as T) : d);

  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Fetch ALL rolls to derive dynamic filter options
  const { data: allRolls } = useGetRolls({}, {
    query: { queryKey: getGetRollsQueryKey({}) }
  });

  // Derive unique fabric types and colours from current stock (with stock > 0)
  const { uniqueTypes, uniqueColours } = useMemo(() => {
    const types = new Set<string>();
    const colours = new Set<string>();
    for (const r of allRolls || []) {
      if (r.remain > 0) {
        if (r.type) types.add(r.type);
        if (r.colour) colours.add(r.colour);
      }
    }
    return {
      uniqueTypes: Array.from(types).sort(),
      uniqueColours: Array.from(colours).sort(),
    };
  }, [allRolls]);

  // Load selected roll
  const { data: roll, isLoading: isRollLoading, isError: isRollError } = useGetRoll(selectedRollId, {
    query: { enabled: !!selectedRollId, queryKey: getGetRollQueryKey(selectedRollId) }
  });

  // Barcode mode: search by typed text
  const barcodeParams = { search: barcodeSearch };
  const { data: barcodeResults } = useGetRolls(barcodeParams, {
    query: {
      enabled: barcodeSearch.length > 1 && !selectedRollId,
      queryKey: getGetRollsQueryKey(barcodeParams)
    }
  });

  // Filter mode: search by type / colour / code
  const filterParams = {
    ...(filterType !== "ALL" ? { type: filterType } : {}),
    ...(filterColour !== "ALL" ? { colour: filterColour } : {}),
    ...(filterCode ? { search: filterCode } : {}),
  };
  const hasFilterParams = filterType !== "ALL" || filterColour !== "ALL" || filterCode.length > 0;
  const { data: filterResults, isLoading: isFilterLoading } = useGetRolls(filterParams, {
    query: {
      enabled: hasFilterParams && !selectedRollId,
      queryKey: getGetRollsQueryKey(filterParams)
    }
  });

  // Multi-roll issue state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSelectedIds, setPickerSelectedIds] = useState<string[]>([]);
  const [shadingDialog, setShadingDialog] = useState({ open: false, managerName: "" });
  const [pendingIssue, setPendingIssue] = useState<z.infer<typeof issueSchema> | null>(null);
  const [multiIssuing, setMultiIssuing] = useState(false);

  const issueRoll = useIssueRoll();
  const returnRoll = useReturnRoll();

  const issueForm = useForm<z.infer<typeof issueSchema>>({
    resolver: zodResolver(issueSchema),
    defaultValues: { qty: 0, operator: "", cutOrder: "", date: today }
  });

  const returnForm = useForm<z.infer<typeof returnSchema>>({
    resolver: zodResolver(returnSchema),
    defaultValues: { qty: 0, operator: "", reason: "", notes: "", date: today }
  });

  const watchedReason = returnForm.watch("reason");
  const isQualityReturn = QUALITY_REASONS.has(watchedReason);
  const watchedIssueQty = issueForm.watch("qty");
  const needsMultiRoll = !!roll && Number(watchedIssueQty) > roll.remain && Number(watchedIssueQty) > 0;

  // Candidate rolls for multi-roll picker (same type + dye lot as selected roll, so a cut never mixes shades)
  const candidateParams = roll ? { type: roll.type, colour: roll.colour } : {};
  const { data: candidateRolls } = useGetRolls(candidateParams as any, {
    query: {
      enabled: !!roll && pickerOpen,
      queryKey: getGetRollsQueryKey(candidateParams as any),
    }
  });

  // Auto-select best 2 rolls when picker opens
  useEffect(() => {
    if (!candidateRolls || !roll || !pickerOpen) return;
    const active = candidateRolls.filter((r: any) => r.remain > 0);
    const primaryShade: string = (roll as any).shade || "";
    const others = active.filter((r: any) => r.rollId !== roll.rollId);
    const sorted = [...others].sort((a: any, b: any) => {
      const aMatch = a.shade && a.shade === primaryShade ? 1 : 0;
      const bMatch = b.shade && b.shade === primaryShade ? 1 : 0;
      if (bMatch !== aMatch) return bMatch - aMatch;
      return b.remain - a.remain;
    });
    const ids: string[] = [roll.rollId];
    if (sorted[0]) ids.push(sorted[0].rollId);
    setPickerSelectedIds(ids);
  }, [candidateRolls, roll?.rollId, pickerOpen]);

  // Compute how many metres to take from each selected roll
  function computeAllocations(ids: string[], totalQty: number, rolls: any[]) {
    const allocs: { rollId: string; qty: number; shade: string }[] = [];
    let remaining = totalQty;
    for (const id of ids) {
      const r = rolls.find((r: any) => r.rollId === id);
      if (!r || remaining <= 0) continue;
      const take = parseFloat(Math.min(r.remain, remaining).toFixed(2));
      allocs.push({ rollId: id, qty: take, shade: (r as any).shade || "" });
      remaining = parseFloat((remaining - take).toFixed(2));
    }
    return allocs;
  }

  function hasShadeMismatch(ids: string[], rolls: any[]) {
    const shades = ids
      .map(id => (rolls.find((r: any) => r.rollId === id) as any)?.shade || "")
      .filter(Boolean);
    if (shades.length < 2) return false;
    return new Set(shades).size > 1;
  }

  function togglePickerRoll(rollId: string) {
    setPickerSelectedIds(prev => {
      if (prev.includes(rollId)) {
        if (rollId === roll?.rollId) return prev; // can't deselect primary
        return prev.filter(id => id !== rollId);
      }
      if (prev.length >= 2) return [prev[0], rollId]; // replace second
      return [...prev, rollId];
    });
  }

  const selectRoll = (rollId: string, viaScan = false) => {
    setSelectedRollId(rollId);
    setManual(null); setMReason(""); setMBy(""); setMTick(false);
    setVerified(viaScan);
    setMismatch("");
    setScanMsg("");
    setBarcodeInput("");
    setBarcodeSearch("");
  };

  const clearRoll = () => {
    setSelectedRollId("");
    setManual(null); setMReason(""); setMBy(""); setMTick(false);
    setVerified(false);
    setMismatch("");
    setScanMsg("");
    setBarcodeInput("");
    setBarcodeSearch("");
  };

  // A scanned or typed Roll ID has to be a roll that exists. Nothing is guessed from part of an ID.
  const scanToSelect = async (id: string) => {
    setScanMsg("");
    try {
      const found = await apiJson("/api/rolls/" + encodeURIComponent(id));
      selectRoll(String(found && found.rollId ? found.rollId : id), true);
    } catch {
      setScanMsg("No roll has the ID " + id + ". Check the label and scan again, or use Search & Filter.");
    }
  };

  // Scanning the label of the roll that is selected confirms it. Any other label is a different roll: say so.
  const scanToVerify = (id: string) => {
    if (roll && id === String(roll.rollId).toUpperCase()) {
      setMismatch("");
      setVerified(true);
    } else {
      setMismatch(id);
    }
  };

  const onIssue = (data: z.infer<typeof issueSchema>) => {
    if (!roll) return;
    // Single roll: qty fits on this roll
    if (data.qty <= roll.remain) {
      issueRoll.mutate({ id: roll.rollId, data: withManual(data) }, {
        onSuccess: () => {
          toast({ title: "Fabric issued", description: `Issued ${data.qty}m from ${roll.rollId}` });
          queryClient.invalidateQueries({ queryKey: getGetRollQueryKey(roll.rollId) });
          queryClient.invalidateQueries({ queryKey: getGetRollsQueryKey() });
          issueForm.reset({ ...issueForm.getValues(), qty: 0 });
        },
        onError: (err: any) => {
          const msg = err?.message || String(err);
          toast({ title: "Error", description: msg, variant: "destructive" });
        }
      });
      return;
    }
    // Multi-roll: open the picker
    setPendingIssue(data);
    setPickerOpen(true);
  };

  const confirmMultiRollIssue = async (managerApproval?: string) => {
    if (!pendingIssue || !candidateRolls || !roll) return;
    const allRolls = candidateRolls.filter((r: any) => r.remain > 0);
    const allocations = computeAllocations(pickerSelectedIds, pendingIssue.qty, allRolls);
    const totalCovered = allocations.reduce((s, a) => s + a.qty, 0);
    const multiNote = `Multi-roll issue: [${pickerSelectedIds.join(", ")}] for ${pendingIssue.qty}m total`;
    setMultiIssuing(true);
    try {
      for (const alloc of allocations) {
        const resp = await fetch(`/api/rolls/${alloc.rollId}/issue`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            qty: alloc.qty,
            operator: pendingIssue.operator,
            cutOrder: pendingIssue.cutOrder,
            date: pendingIssue.date,
            multiRollNote: multiNote,
            ...(managerApproval ? { managementApproval: managerApproval } : {}),
          }),
        });
        if (!resp.ok) {
          const err = await resp.json();
          throw new Error(err.error || "Issue failed");
        }
      }
      toast({
        title: "Multi-roll issue complete",
        description: `Issued ${totalCovered}m across ${allocations.length} roll(s)${managerApproval ? ` — approved by ${managerApproval}` : ""}`,
      });
      queryClient.invalidateQueries({ queryKey: getGetRollsQueryKey() });
      queryClient.invalidateQueries({ queryKey: getGetRollQueryKey(roll.rollId) });
      setPickerOpen(false);
      setShadingDialog({ open: false, managerName: "" });
      setPendingIssue(null);
      setPickerSelectedIds([]);
      issueForm.reset({ ...issueForm.getValues(), qty: 0 });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setMultiIssuing(false);
    }
  };

  const handleMultiRollConfirm = () => {
    if (!candidateRolls || !roll) return;
    const allRolls = candidateRolls.filter((r: any) => r.remain > 0);
    const mismatch = hasShadeMismatch(pickerSelectedIds, allRolls);
    if (mismatch) {
      setShadingDialog({ open: true, managerName: "" });
    } else {
      confirmMultiRollIssue();
    }
  };

  const onReturn = (data: z.infer<typeof returnSchema>) => {
    if (!roll) return;
    returnRoll.mutate({ id: roll.rollId, data: withManual(data) }, {
      onSuccess: (r: any) => {
        toast({ title: QUALITY_REASONS.has(data.reason) ? "Written off" : "Returned " + data.qty + " m", description: QUALITY_REASONS.has(data.reason) ? data.qty + " m written off as " + data.reason.toLowerCase() + ". The roll still has " + Number(r?.remain ?? roll.remain).toFixed(1) + " m." : typeof r?.remain === "number" ? "The roll now has " + r.remain.toFixed(1) + " m." : undefined });
        queryClient.invalidateQueries({ queryKey: getGetRollQueryKey(roll.rollId) });
        queryClient.invalidateQueries({ queryKey: getGetRollsQueryKey() });
        returnForm.reset({ ...returnForm.getValues(), qty: 0, notes: "" });
      },
      onError: (err: any) => {
        toast({ title: "Error", description: String(err?.message || err), variant: "destructive" });
      }
    });
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Issue / Return</h1>
        <p className="text-muted-foreground text-sm">Issue fabric to production, return balances, or split remnants.</p>
      </div>

      {/* Step 1: Roll Selection */}
      {!selectedRollId ? (
        <Card>
          <CardHeader className="pb-3 border-b">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base font-semibold">Step 1 — Select a Roll</CardTitle>
              <div className="flex rounded-md border overflow-hidden text-sm">
                <button
                  onClick={() => setSearchMode("filter")}
                  className={`flex items-center gap-1.5 px-3 py-1.5 transition-colors ${
                    searchMode === "filter"
                      ? "bg-primary text-primary-foreground"
                      : "bg-background text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Search & Filter
                </button>
                <button
                  onClick={() => setSearchMode("barcode")}
                  className={`flex items-center gap-1.5 px-3 py-1.5 border-l transition-colors ${
                    searchMode === "barcode"
                      ? "bg-primary text-primary-foreground"
                      : "bg-background text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Barcode className="h-3.5 w-3.5" />
                  Scan / Type ID
                </button>
              </div>
            </div>
          </CardHeader>

          <CardContent className="pt-4 space-y-4">
            {/* ── OPTION 1: Barcode / ID ── */}
            {searchMode === "barcode" && (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  Scan the roll label with a scanner or the camera, or type the full Roll ID and press Enter. A roll only loads when that ID exists. Picking a roll from the list below asks you to scan its label to confirm it.
                </p>
                <ScanBox autoFocus onScan={scanToSelect} onType={setBarcodeSearch} />
                {scanMsg && <div className="rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800" data-testid="scan-error">{scanMsg}</div>}

                {/* Dropdown suggestions */}
                {barcodeSearch.length > 1 && barcodeResults && barcodeResults.length > 0 && (
                  <div className="border rounded-md overflow-hidden divide-y">
                    <div className="flex items-center gap-2 px-3 py-1.5 bg-amber-50 border-b border-amber-200">
                      <span className="text-[11px] text-amber-800 font-medium"><TriangleAlert className="mr-1 inline h-3 w-3 align-[-2px]" strokeWidth={1.75} aria-hidden /> FIFO enforced — oldest rolls listed first. Issue from the top of the list.</span>
                    </div>
                    {[...barcodeResults].sort((a: any, b: any) => {
                      const da = a.date ? new Date(a.date).getTime() : 0;
                      const db = b.date ? new Date(b.date).getTime() : 0;
                      return da - db;
                    }).slice(0, 8).map((r) => (
                      <RollRow key={r.id} roll={r} onSelect={() => selectRoll(r.rollId)} />
                    ))}
                  </div>
                )}
                {barcodeSearch.length > 1 && barcodeResults?.length === 0 && (
                  <p className="text-sm text-muted-foreground text-center py-3">No rolls matched "{barcodeSearch}"</p>
                )}
              </div>
            )}

            {/* ── OPTION 2: Search & Filter ── */}
            {searchMode === "filter" && (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Filter by fabric type, colour, or material code to find the right roll.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">Fabric Type</label>
                    <Select value={filterType} onValueChange={setFilterType}>
                      <SelectTrigger>
                        <SelectValue placeholder="All types" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ALL">All Types</SelectItem>
                        {uniqueTypes.map((t) => (
                          <SelectItem key={t} value={t}>{t}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">Dye Lot</label>
                    <Select value={filterColour} onValueChange={setFilterColour}>
                      <SelectTrigger>
                        <SelectValue placeholder="All dye lots" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ALL">All Dye Lots</SelectItem>
                        {uniqueColours.map((c) => (
                          <SelectItem key={c} value={c}>{c}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">Material Code / ID</label>
                    <div className="relative">
                      <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                      <Input
                        placeholder="e.g. FLWH..."
                        className="pl-9 font-mono "
                        value={filterCode}
                        onChange={(e) => setFilterCode(e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                {/* Filter results */}
                {hasFilterParams && (
                  <div>
                    {isFilterLoading ? (
                      <div className="py-6 text-center text-sm text-muted-foreground">Searching...</div>
                    ) : filterResults && filterResults.length > 0 ? (
                      <>
                        <div className="flex items-center gap-2 mb-2 px-1 py-1.5 bg-amber-50 border border-amber-200 rounded-md">
                          <span className="text-[11px] text-amber-800 font-medium"><TriangleAlert className="mr-1 inline h-3 w-3 align-[-2px]" strokeWidth={1.75} aria-hidden /> FIFO enforced — oldest rolls listed first. Issue from the top of the list.</span>
                        </div>
                        <div className="border rounded-md overflow-hidden divide-y">
                          {[...filterResults].sort((a: any, b: any) => {
                            const da = a.date ? new Date(a.date).getTime() : 0;
                            const db = b.date ? new Date(b.date).getTime() : 0;
                            return da - db;
                          }).map((r) => (
                            <RollRow key={r.id} roll={r} onSelect={() => selectRoll(r.rollId)} />
                          ))}
                        </div>
                      </>
                    ) : (
                      <div className="py-6 text-center text-sm text-muted-foreground">
                        No rolls found for the selected filters.
                      </div>
                    )}
                  </div>
                )}

                {!hasFilterParams && (
                  <div className="py-6 text-center text-sm text-muted-foreground border rounded-md border-dashed">
                    Select at least one filter above to browse rolls.
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        /* Selected roll confirmation bar */
        <div className="flex items-center gap-3 bg-primary/5 border border-primary/20 rounded-lg px-4 py-3">
          <div className="flex-1 flex items-center gap-3">
            <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center">
              <Scissors className="h-4 w-4 text-primary" />
            </div>
            <div>
              <span className="font-mono font-semibold text-sm">{selectedRollId}</span>
              {roll && (
                <span className="text-muted-foreground text-sm ml-2">
                  {roll.type} · {roll.colour}
                </span>
              )}
              {roll && verified && <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-semibold text-green-800"><CheckCircle2 className="h-3 w-3" /> label scanned</span>}
            </div>
          </div>
          <Button variant="ghost" size="sm" onClick={clearRoll} className="text-muted-foreground hover:text-foreground gap-1">
            <X className="h-4 w-4" /> Change Roll
          </Button>
        </div>
      )}

      {/* Loading */}
      {isRollLoading && selectedRollId && (
        <div className="h-40 flex items-center justify-center bg-muted/20 rounded-lg border">
          <div className="animate-pulse text-sm text-muted-foreground">Loading roll data...</div>
        </div>
      )}

      {/* The selected ID is not a roll */}
      {selectedRollId && isRollError && !isRollLoading && (
        <div className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800" data-testid="roll-not-found">
          No roll has the ID <span className="font-mono font-semibold">{selectedRollId}</span>. Check the label and scan it again.
        </div>
      )}

      {/* Step 2a: confirm it is the right roll by scanning its label */}
      {roll && !verified && (
        <Card className="border-amber-300 bg-amber-50" data-testid="verify-roll">
          <CardContent className="space-y-3 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-amber-900">
              <ShieldAlert className="h-4 w-4" /> Scan the label on the roll to confirm it before you issue or return
            </div>
            <div className="text-sm text-amber-950">
              You should be holding <span className="font-mono font-semibold">{roll.rollId}</span> ({roll.type}, dye lot {roll.colour}
              {(roll as any).storageLoc ? ", bin " + (roll as any).storageLoc : ""}). If the label says anything else it is the wrong roll.
            </div>
            <ScanBox autoFocus onScan={scanToVerify} placeholder="Scan the label on the roll, or type its Roll ID" />
            {mismatch && (
              <div className="space-y-2 rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800" data-testid="wrong-roll">
                <div>
                  <b>Wrong roll.</b> That label is <span className="font-mono font-semibold">{mismatch}</span>, not <span className="font-mono font-semibold">{roll.rollId}</span>. Put it back and find the roll that matches.
                </div>
                <Button type="button" size="sm" variant="outline" onClick={() => scanToSelect(mismatch)}>
                  Use {mismatch} instead
                </Button>
              </div>
            )}
            <details className="rounded border border-amber-300 bg-white/60 p-2 text-sm" data-testid="manual-confirm">
              <summary className="cursor-pointer font-medium text-amber-900">Cannot scan the label?</summary>
              <div className="mt-2 space-y-2">
                <p className="text-xs text-amber-950">Only use this if the label is damaged or missing, or the scanner or camera will not work. Check the roll in your hands against the details above first. The issue is recorded as confirmed by hand, with your reason and name.</p>
                <select className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={mReason} onChange={(e) => setMReason(e.target.value)}>
                  <option value="">Why can you not scan it?</option>
                  <option value="Label damaged">Label damaged</option>
                  <option value="Label missing">Label missing</option>
                  <option value="Scanner or camera not working">Scanner or camera not working</option>
                  <option value="Other">Other</option>
                </select>
                <Input className="h-9" placeholder="Your name" value={mBy} onChange={(e) => setMBy(e.target.value)} />
                <label className="flex items-start gap-2 text-xs text-amber-950">
                  <input type="checkbox" className="mt-0.5" checked={mTick} onChange={(e) => setMTick(e.target.checked)} />
                  I have checked that this roll is {roll.rollId} ({roll.type}, lot {roll.colour}).
                </label>
                <Button type="button" size="sm" variant="outline" disabled={!mReason || !mBy.trim() || !mTick} onClick={() => { setManual({ reason: mReason, by: mBy.trim() }); setMismatch(""); setVerified(true); }}>
                  Confirm without scanning
                </Button>
              </div>
            </details>
          </CardContent>
        </Card>
      )}

      {/* Step 2: Actions */}
      {roll && verified && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Roll info panel */}
          <Card className="md:col-span-1 h-fit bg-primary/5 border-primary/20">
            <CardHeader className="pb-2">
              <CardTitle className="text-lg flex justify-between items-center">
                <span className="font-mono tracking-tight">{roll.rollId}</span>
                <Badge variant="outline" className={`text-[11px] font-semibold  ${roll.status ? STATUS_COLORS[roll.status] || "" : ""}`}>
                  {roll.status}
                </Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {(roll as any).photoPath && (
                <RollThumb photoPath={(roll as any).photoPath} rollId={roll.rollId} size="lg" />
              )}
              <div className="text-center p-4 bg-background rounded-md border shadow-sm">
                <div className="text-xs text-muted-foreground  font-semibold mb-1">Available Balance</div>
                <div className="text-4xl font-mono font-semibold text-primary tracking-tighter">
                  {roll.remain}<span className="text-xl text-muted-foreground ml-1">m</span>
                </div>
              </div>
              <div className="space-y-2 text-sm">
                {[
                  ["Type", roll.type],
                  ["Dye Lot", roll.colour],
                  ["Category", roll.cat],
                  ...(roll.supplier ? [["Supplier", roll.supplier]] : []),
                ].map(([label, val]) => (
                  <div key={label} className="flex justify-between py-1 border-b last:border-0">
                    <span className="text-muted-foreground">{label}</span>
                    <span className="font-medium text-right">{val}</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Action tabs */}
          <Card className="md:col-span-2">
            <Tabs defaultValue="issue" className="w-full h-full flex flex-col">
              <TabsList className="grid w-full grid-cols-2 rounded-none rounded-t-lg h-12 border-b bg-muted/50 p-0">
                <TabsTrigger value="issue" className="rounded-none data-[state=active]:bg-background data-[state=active]:border-b-2 data-[state=active]:border-primary h-full">
                  <Scissors className="w-4 h-4 mr-2" /> Issue
                </TabsTrigger>
                <TabsTrigger value="return" className="rounded-none data-[state=active]:bg-background data-[state=active]:border-b-2 data-[state=active]:border-primary h-full">
                  <ArrowDownToLine className="w-4 h-4 mr-2" /> Return
                </TabsTrigger>
              </TabsList>

              <div className="p-6 flex-1">
                <TabsContent value="issue" className="mt-0 space-y-4">
                  <div className="mb-4">
                    <h3 className="text-lg font-medium">Issue to Production</h3>
                    <p className="text-sm text-muted-foreground">Deduct metres from this roll for a cut order.</p>
                  </div>
                  <Form {...issueForm}>
                    <form onSubmit={issueForm.handleSubmit(onIssue)} className="space-y-4">
                      <div className="grid grid-cols-2 gap-4">
                        <FormField
                          control={issueForm.control}
                          name="qty"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Metres to Issue</FormLabel>
                              <FormControl>
                                <Input type="number" step="0.1" className="font-mono text-lg h-12" {...field} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={issueForm.control}
                          name="operator"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Operator Name</FormLabel>
                              <FormControl>
                                <Input className="h-12" placeholder="Who is taking this?" {...field} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <FormField
                          control={issueForm.control}
                          name="cutOrder"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Cut Order / Job # (Optional)</FormLabel>
                              <FormControl>
                                <Input placeholder="e.g. CO-12345" {...field} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={issueForm.control}
                          name="date"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Date</FormLabel>
                              <FormControl>
                                <Input type="date" className="h-10" {...field} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </div>

                      {/* Multi-roll warning banner */}
                      {needsMultiRoll && (
                        <div className="flex items-start gap-2 rounded-md bg-amber-50 border border-amber-200 px-3 py-2.5 text-sm text-amber-800">
                          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0 text-amber-600" />
                          <div>
                            <span className="font-semibold">Multi-roll required.</span>{" "}
                            This roll only has <span className="font-mono font-semibold">{roll.remain}m</span> available. You need{" "}
                            <span className="font-mono font-semibold">{Number(watchedIssueQty).toFixed(1)}m</span>.
                            The system will find matching rolls to cover the shortfall.
                          </div>
                        </div>
                      )}

                      <Button
                        type="submit"
                        size="lg"
                        className="w-full"
                        disabled={issueRoll.isPending || roll.remain <= 0}
                      >
                        {issueRoll.isPending ? "Processing..." : needsMultiRoll ? (
                          <span className="flex items-center gap-2"><Layers className="h-4 w-4" />Find Matching Rolls</span>
                        ) : "Issue Fabric"}
                      </Button>
                    </form>
                  </Form>

                  {/* Multi-Roll Picker Panel */}
                  {pickerOpen && pendingIssue && (
                    <div className="mt-4 border rounded-lg overflow-hidden">
                      <div className="bg-muted/50 px-4 py-3 border-b flex items-center justify-between">
                        <div>
                          <h4 className="font-semibold text-sm flex items-center gap-2">
                            <Layers className="h-4 w-4 text-primary" />
                            Multi-Roll Fulfillment — {roll.type} · {roll.colour}
                          </h4>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            Select up to 2 rolls. Same shade is preferred. Primary roll is always included.
                          </p>
                        </div>
                        <Button variant="ghost" size="sm" onClick={() => { setPickerOpen(false); setPendingIssue(null); setPickerSelectedIds([]); }}>
                          <X className="h-4 w-4" />
                        </Button>
                      </div>

                      {!candidateRolls ? (
                        <div className="py-8 text-center text-sm text-muted-foreground animate-pulse">Loading matching rolls...</div>
                      ) : (
                        <>
                          {/* Allocation preview */}
                          {pickerSelectedIds.length > 0 && candidateRolls && (() => {
                            const active = (candidateRolls as any[]).filter(r => r.remain > 0);
                            const allocs = computeAllocations(pickerSelectedIds, pendingIssue.qty, active);
                            const covered = allocs.reduce((s, a) => s + a.qty, 0);
                            const shortfall = parseFloat((pendingIssue.qty - covered).toFixed(2));
                            const mismatch = hasShadeMismatch(pickerSelectedIds, active);
                            return (
                              <div className={`px-4 py-2 text-xs flex flex-col gap-1 ${mismatch ? "bg-amber-50 border-b border-amber-200" : "bg-green-50 border-b border-green-200"}`}>
                                <div className="flex items-center gap-2">
                                  {mismatch ? <TriangleAlert className="h-3.5 w-3.5 text-amber-600 shrink-0" /> : <CheckCircle2 className="h-3.5 w-3.5 text-green-600 shrink-0" />}
                                  <span className={mismatch ? "text-amber-800 font-medium" : "text-green-800 font-medium"}>
                                    {mismatch ? "Shade mismatch — management approval required" : "Shades match"}
                                  </span>
                                </div>
                                <div className="flex flex-wrap gap-3 mt-1">
                                  {allocs.map(a => (
                                    <span key={a.rollId} className="font-mono font-medium">
                                      {a.rollId}: <strong>{a.qty}m</strong>
                                    </span>
                                  ))}
                                  {shortfall > 0 && <span className="text-red-600 font-medium"><TriangleAlert className="mr-1 inline h-3.5 w-3.5 align-[-2px]" strokeWidth={1.75} aria-hidden /> {shortfall}m uncovered</span>}
                                </div>
                              </div>
                            );
                          })()}

                          {/* Roll list */}
                          <div className="divide-y max-h-64 overflow-y-auto">
                            {(candidateRolls as any[])
                              .filter(r => r.remain > 0)
                              .sort((a: any, b: any) => {
                                const primaryShade = (roll as any).shade || "";
                                const aMatch = a.shade && a.shade === primaryShade ? 1 : 0;
                                const bMatch = b.shade && b.shade === primaryShade ? 1 : 0;
                                if (bMatch !== aMatch) return bMatch - aMatch;
                                return b.remain - a.remain;
                              })
                              .map((r: any) => {
                                const isPrimary = r.rollId === roll.rollId;
                                const isSelected = pickerSelectedIds.includes(r.rollId);
                                const primaryShade = (roll as any).shade || "";
                                const sameShade = r.shade && primaryShade && r.shade === primaryShade;
                                return (
                                  <button
                                    key={r.rollId}
                                    type="button"
                                    onClick={() => togglePickerRoll(r.rollId)}
                                    className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors text-sm
                                      ${isSelected ? "bg-primary/5 border-l-4 border-l-primary" : "hover:bg-muted/30 border-l-4 border-l-transparent"}
                                      ${isPrimary ? "cursor-default" : ""}`}
                                  >
                                    <span aria-hidden="true" className={`shrink-0 size-4 rounded border flex items-center justify-center text-[11px] ${isSelected ? "bg-primary border-primary text-primary-foreground" : "border-input"}`}>
                                      {isSelected ? <Check className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden /> : ""}
                                    </span>
                                    <span className="font-mono font-semibold shrink-0 w-28">{r.rollId}</span>
                                    {isPrimary && <Badge variant="outline" className="text-[11px] px-1 h-4 shrink-0 bg-primary/10 text-primary border-primary/30">PRIMARY</Badge>}
                                    {r.shade ? (
                                      <Badge variant="outline" className={`text-[11px] px-1.5 h-4 shrink-0 ${sameShade ? "bg-green-50 text-green-700 border-green-200" : "bg-amber-50 text-amber-700 border-amber-200"}`}>
                                        {r.shade}
                                      </Badge>
                                    ) : (
                                      <Badge variant="outline" className="text-[11px] px-1.5 h-4 shrink-0 text-muted-foreground">No shade</Badge>
                                    )}
                                    <span className="text-muted-foreground flex-1">{r.loc}</span>
                                    <span className="font-mono font-semibold shrink-0">{r.remain}m</span>
                                  </button>
                                );
                              })}
                            {(candidateRolls as any[]).filter(r => r.remain > 0).length === 0 && (
                              <div className="py-6 text-center text-sm text-muted-foreground">No other rolls available for this fabric type and colour.</div>
                            )}
                          </div>

                          <div className="px-4 py-3 bg-muted/20 border-t">
                            <Button
                              className="w-full"
                              disabled={pickerSelectedIds.length === 0 || multiIssuing}
                              onClick={handleMultiRollConfirm}
                            >
                              {multiIssuing ? "Issuing..." : `Issue from ${pickerSelectedIds.length} Roll(s)`}
                            </Button>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </TabsContent>

                <TabsContent value="return" className="mt-0 space-y-4">
                  <div className="mb-4">
                    <h3 className="text-lg font-medium">Return Fabric</h3>
                    <p className="text-sm text-muted-foreground">Record fabric coming back from production.</p>
                  </div>
                  <Form {...returnForm}>
                    <form onSubmit={returnForm.handleSubmit(onReturn)} className="space-y-4">
                      <FormField
                        control={returnForm.control}
                        name="reason"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Reason for Return</FormLabel>
                            <Select onValueChange={field.onChange} value={field.value}>
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder="Select a reason..." />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {RETURN_REASONS.map((r) => (
                                  <SelectItem key={r} value={r}>{r}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      {isQualityReturn && (
                        <div className="flex items-start gap-2 rounded-md bg-amber-50 border border-amber-200 px-3 py-2.5 text-sm text-amber-800">
                          <TriangleAlert className="h-4 w-4 mt-0.5 shrink-0 text-amber-600" />
                          <span>
                            <strong>{watchedReason}</strong> is a write-off reason — these metres will be written off and will <strong>not</strong> be added back to the available balance. This will be tracked on the dashboard.
                          </span>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-4">
                        <FormField
                          control={returnForm.control}
                          name="qty"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Metres {isQualityReturn ? "Written Off" : "to Return"}</FormLabel>
                              <FormControl>
                                <Input type="number" step="0.1" className="font-mono text-lg h-12" {...field} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={returnForm.control}
                          name="operator"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Operator Name</FormLabel>
                              <FormControl>
                                <Input className="h-12" placeholder="Who is returning?" {...field} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <FormField
                          control={returnForm.control}
                          name="notes"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Notes (Optional)</FormLabel>
                              <FormControl>
                                <Input placeholder="Additional details..." {...field} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={returnForm.control}
                          name="date"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Date</FormLabel>
                              <FormControl>
                                <Input type="date" className="h-10" {...field} />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </div>
                      <Button
                        type="submit"
                        variant={isQualityReturn ? "destructive" : "secondary"}
                        size="lg"
                        className="w-full"
                        disabled={returnRoll.isPending}
                      >
                        {returnRoll.isPending ? "Processing..." : isQualityReturn ? "Write Off Fabric" : "Return Fabric"}
                      </Button>
                    </form>
                  </Form>
                </TabsContent>

              </div>
            </Tabs>
          </Card>
        </div>
      )}

      {/* Shading Approval Dialog */}
      <Dialog open={shadingDialog.open} onOpenChange={(open) => !open && setShadingDialog({ open: false, managerName: "" })}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-700">
              <ShieldAlert className="h-5 w-5" />
              Shading Mismatch — Management Approval Required
            </DialogTitle>
            <DialogDescription className="text-sm leading-relaxed pt-1">
              The rolls selected have <strong>different shading</strong>. Using fabric from different shade batches may result in visible shade variation in the finished garment.
              <br /><br />
              To proceed, a manager must approve this issue. Their name will be recorded in the system history.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <label className="text-sm font-medium">Manager / Supervisor Name</label>
            <Input
              placeholder="Enter manager name..."
              value={shadingDialog.managerName}
              onChange={(e) => setShadingDialog(prev => ({ ...prev, managerName: e.target.value }))}
              autoFocus
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => setShadingDialog({ open: false, managerName: "" })}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={!shadingDialog.managerName.trim() || multiIssuing}
              onClick={() => confirmMultiRollIssue(shadingDialog.managerName.trim())}
            >
              {multiIssuing ? "Issuing..." : "Approve & Issue"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
