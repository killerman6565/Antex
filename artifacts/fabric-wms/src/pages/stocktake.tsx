import { useState } from "react";
import { useGetRolls, getGetRollsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow
} from "@/components/ui/table";
import { Printer, ClipboardList, TriangleAlert, CheckCircle2, TrendingUp, TrendingDown } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { RollThumb } from "@/components/roll-thumb";
import { LOGO_URL } from "@/lib/brand";

type ConfirmItem = {
  rollId: string;
  type: string;
  colour: string;
  loc: string;
  system: number;
  actual: number;
  variance: number;
};


export default function StockTake() {
  const [site, setSite] = useState("ALL");
  const [actuals, setActuals] = useState<Record<string, string>>({});
  const [operator, setOperator] = useState("");
  const [confirmItem, setConfirmItem] = useState<ConfirmItem | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [updating, setUpdating] = useState(false);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const queryParams = site === "ALL" ? {} : { location: site };
  const { data: rolls, isLoading } = useGetRolls(queryParams as any, {
    query: { queryKey: getGetRollsQueryKey(queryParams as any) }
  });

  const allRolls = (rolls ?? []).filter(r => !r.isRemnant);

  const getActual = (rollId: string) => actuals[rollId] ?? "";

  const getVariance = (rollId: string, system: number): number | null => {
    const raw = actuals[rollId];
    if (raw === undefined || raw === "") return null;
    const val = parseFloat(raw);
    if (isNaN(val) || val < 0) return null;
    return parseFloat((val - system).toFixed(2));
  };

  const mismatches = allRolls.filter(r => {
    const v = getVariance(r.rollId, r.remain);
    return v !== null && v !== 0;
  });

  const totalVarianceMetres = mismatches.reduce((sum, r) => {
    return sum + (getVariance(r.rollId, r.remain) ?? 0);
  }, 0);

  const applyUpdate = async (rollId: string, actual: number, op: string) => {
    const resp = await fetch(`/api/rolls/${rollId}/stocktake`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actual, operator: op || "Stocktake" }),
    });
    if (!resp.ok) {
      const err = await resp.json();
      throw new Error(err.error || "Update failed");
    }
    const updated = await resp.json();
    queryClient.setQueriesData<any[]>(
      { queryKey: ["/api/rolls"], exact: false },
      (old) => old?.map(r => r.rollId === rollId ? updated : r)
    );
    return updated;
  };

  const handleSingleUpdate = async () => {
    if (!confirmItem) return;
    setUpdating(true);
    try {
      await applyUpdate(confirmItem.rollId, confirmItem.actual, operator);
      setActuals(prev => {
        const next = { ...prev };
        delete next[confirmItem.rollId];
        return next;
      });
      toast({ title: "Balance updated", description: `${confirmItem.rollId} set to ${confirmItem.actual}m` });
      setConfirmItem(null);
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setUpdating(false);
    }
  };

  const handleApplyAll = async () => {
    setUpdating(true);
    let success = 0;
    let failed = 0;
    const newActuals = { ...actuals };
    for (const roll of mismatches) {
      const actual = parseFloat(actuals[roll.rollId]);
      if (isNaN(actual)) continue;
      try {
        await applyUpdate(roll.rollId, actual, operator);
        delete newActuals[roll.rollId];
        success++;
      } catch {
        failed++;
      }
    }
    setActuals(newActuals);
    queryClient.invalidateQueries({ queryKey: ["/api/rolls"] });
    toast({
      title: "Stock take applied",
      description: `${success} roll(s) updated${failed ? `, ${failed} failed` : ""}`,
      variant: failed ? "destructive" : "default",
    });
    setConfirmAll(false);
    setUpdating(false);
  };

  const [blindPrint, setBlindPrint] = useState(true)
  const printWithMode = (blind: boolean) => {
    setBlindPrint(blind)
    requestAnimationFrame(() => requestAnimationFrame(() => window.print()))
  }

  const today = new Date().toLocaleDateString("en-ZA", {
    day: "2-digit", month: "long", year: "numeric"
  });

  return (
    <>
      {/* ── Print-only header ── */}
      <div className="hidden print:block print:mb-6">
        <div className="flex justify-between items-start mb-2">
          <div>
            <img src={LOGO_URL} alt="BMA" className="h-10 mb-1" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
            <h1 className="text-2xl font-semibold">Stock Take Sheet</h1>
            <p className="text-sm text-gray-600">BMA MMS</p>
          </div>
          <div className="text-right text-sm text-gray-600">
            <p>Date: {today}</p>
            <p className="mt-4">Fabric Stores Manager: _______________________</p>
            <p className="mt-4">Owner: _______________________</p>
          </div>
        </div>
        <hr className="border-gray-400 mt-2" />
      </div>

      {/* ── Screen header ── */}
      <div className="space-y-4 print:hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
              <ClipboardList className="h-6 w-6 text-primary" />
              Stock Take
            </h1>
            <p className="text-muted-foreground text-sm mt-0.5">
              Enter physical counts against system balances. Discrepancies are flagged for adjustment.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {mismatches.length > 0 && (
              <Button
                onClick={() => setConfirmAll(true)}
                disabled={!operator.trim()}
                className="bg-amber-600 hover:bg-amber-700 text-white"
                title={!operator.trim() ? "Enter operator name first" : undefined}
              >
                Apply {mismatches.length} Variance{mismatches.length !== 1 ? "s" : ""}
              </Button>
            )}
            <Button variant="outline" onClick={() => printWithMode(true)}>
              <Printer className="h-4 w-4 mr-2" />
              Print (Blind Count)
            </Button>
            <Button variant="outline" onClick={() => printWithMode(false)}>
              <Printer className="h-4 w-4 mr-2" />
              Print (With Values)
            </Button>
          </div>
        </div>

        {/* Operator field — always visible, not conditional on variances */}
        <Card>
          <CardContent className="p-4">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="flex-1 max-w-xs">
                <Label htmlFor="operator" className="text-sm font-medium mb-1.5 block">
                  Counted by <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="operator"
                  placeholder="Enter your name before applying changes..."
                  value={operator}
                  onChange={e => setOperator(e.target.value)}
                  className={!operator.trim() && mismatches.length > 0 ? "border-amber-400 focus-visible:ring-amber-400" : ""}
                />
              </div>
              {!operator.trim() && mismatches.length > 0 && (
                <p className="text-sm text-amber-700 flex items-center gap-1.5">
                  <TriangleAlert className="h-4 w-4 shrink-0" />
                  Required before applying variances
                </p>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Variance summary bar */}
        {mismatches.length > 0 && (
          <div className="flex flex-wrap items-center gap-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm">
            <TriangleAlert className="h-4 w-4 text-amber-600 shrink-0" />
            <span className="font-semibold text-amber-800">
              {mismatches.length} roll{mismatches.length !== 1 ? "s" : ""} with variances detected
            </span>
            <span className={`font-mono font-semibold ${totalVarianceMetres >= 0 ? "text-green-700" : "text-red-700"}`}>
              Total: {totalVarianceMetres >= 0 ? "+" : ""}{totalVarianceMetres.toFixed(2)}m
            </span>
          </div>
        )}
      </div>

      {/* ── Stock Take Table ── */}
      <Card className="overflow-hidden mt-6 print:shadow-none print:border-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50 print:bg-gray-100">
                <TableHead className="font-semibold">Roll ID</TableHead>
                <TableHead>Type & Dye Lot</TableHead>
                <TableHead>Bin</TableHead>
                <TableHead className={`text-right ${blindPrint ? "print:hidden" : ""}`}>System (m)</TableHead>
                <TableHead className="text-right">Actual (m)</TableHead>
                <TableHead className={`text-right ${blindPrint ? "print:hidden" : ""}`}>Variance</TableHead>
                <TableHead className="print:hidden text-right w-[100px]">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <TableRow key={i}>
                    {Array.from({ length: 7 }).map((_, j) => (
                      <TableCell key={j}>
                        <div className="h-5 bg-muted rounded animate-pulse w-full" />
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              ) : allRolls.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center text-muted-foreground h-24">
                    No rolls found.
                  </TableCell>
                </TableRow>
              ) : (
                allRolls.map(roll => {
                  const variance = getVariance(roll.rollId, roll.remain);
                  const hasMismatch = variance !== null && variance !== 0;
                  const isGain = variance !== null && variance > 0;
                  const isLoss = variance !== null && variance < 0;
                  const isMatch = variance !== null && variance === 0;
                  const rowBg = hasMismatch
                    ? isGain ? "bg-green-50/60" : "bg-red-50/60"
                    : isMatch ? "bg-green-50/30" : "";
                  return (
                    <TableRow key={roll.rollId} className={`transition-colors ${rowBg} print:bg-white`}>
                      <TableCell className="font-mono font-semibold text-sm">
                        <div className="flex items-center gap-2">
                          <RollThumb photoPath={(roll as any).photoPath} rollId={roll.rollId} size="sm" />
                          {roll.rollId}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="font-medium text-sm">{roll.type}</div>
                        <div className="text-xs text-muted-foreground">Dye lot: {roll.colour || "—"}</div>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {(roll as any).storageLoc || "—"}
                      </TableCell>
                      <TableCell className={`text-right font-mono font-semibold text-sm ${blindPrint ? "print:hidden" : ""}`}>
                        {typeof roll.remain === "number" ? roll.remain.toFixed(1) : roll.remain}
                      </TableCell>
                      <TableCell className="text-right">
                        {/* Screen: input field */}
                        <Input
                          type="number"
                          min="0"
                          step="0.1"
                          placeholder="—"
                          value={getActual(roll.rollId)}
                          onChange={e => setActuals(prev => ({ ...prev, [roll.rollId]: e.target.value }))}
                          className="w-24 text-right font-mono text-sm h-8 ml-auto print:hidden"
                        />
                        {/* Print: blank line for writing */}
                        <span className="hidden print:inline-block w-20 border-b border-gray-400 text-center">&nbsp;</span>
                      </TableCell>
                      <TableCell className={`text-right ${blindPrint ? "print:hidden" : ""}`}>
                        {variance === null ? (
                          <span className="text-muted-foreground text-xs">—</span>
                        ) : isMatch ? (
                          <span className="flex items-center justify-end gap-1 text-green-600 text-xs font-medium">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Match
                          </span>
                        ) : (
                          <span className={`flex items-center justify-end gap-1 font-mono text-sm font-semibold ${isGain ? "text-green-700" : "text-red-700"}`}>
                            {isGain ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
                            {variance > 0 ? "+" : ""}{variance}m
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right print:hidden">
                        {hasMismatch && (
                          <Button
                            size="sm"
                            variant={isGain ? "default" : "destructive"}
                            className="h-7 text-xs"
                            disabled={!operator.trim()}
                            title={!operator.trim() ? "Enter operator name first" : undefined}
                            onClick={() => setConfirmItem({
                              rollId: roll.rollId,
                              type: roll.type,
                              colour: roll.colour ?? "Unknown",
                              loc: roll.loc,
                              system: roll.remain,
                              actual: parseFloat(actuals[roll.rollId]),
                              variance: variance!,
                            })}
                          >
                            Update
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
        {/* Print footer */}
        <div className="hidden print:block px-4 py-4 border-t text-xs text-gray-500">
          <div className="flex justify-between">
            <span>Total rolls: {allRolls.length}</span>
            <span>System total: {allRolls.reduce((s, r) => s + r.remain, 0).toFixed(2)}m</span>
          </div>
          <p className="mt-3">Supervisor sign-off: _______________________</p>
        </div>
      </Card>

      {/* ── Single Update Confirm Dialog ── */}
      <Dialog open={!!confirmItem} onOpenChange={open => !open && setConfirmItem(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className={`flex items-center gap-2 ${confirmItem && confirmItem.variance > 0 ? "text-green-700" : "text-red-700"}`}>
              {confirmItem && confirmItem.variance > 0
                ? <TrendingUp className="h-5 w-5" />
                : <TrendingDown className="h-5 w-5" />}
              {confirmItem && confirmItem.variance > 0 ? "Stock Gain" : "Stock Loss"} — {confirmItem?.rollId}
            </DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-3 pt-1">
                <p className="text-sm">
                  A variance has been found on <strong>{confirmItem?.type} / {confirmItem?.colour}</strong> at {confirmItem?.loc}.
                  This will update the system balance and create a Stocktake record in History.
                </p>
                <div className="grid grid-cols-3 gap-2 text-sm rounded-lg bg-muted/50 p-3 font-mono">
                  <div className="text-center">
                    <p className="text-xs text-muted-foreground mb-0.5">System</p>
                    <p className="font-semibold text-lg">{confirmItem?.system}m</p>
                  </div>
                  <div className="text-center">
                    <p className="text-xs text-muted-foreground mb-0.5">Actual</p>
                    <p className="font-semibold text-lg">{confirmItem?.actual}m</p>
                  </div>
                  <div className="text-center">
                    <p className="text-xs text-muted-foreground mb-0.5">Variance</p>
                    <p className={`font-semibold text-lg ${confirmItem && confirmItem.variance > 0 ? "text-green-700" : "text-red-700"}`}>
                      {confirmItem && confirmItem.variance > 0 ? "+" : ""}{confirmItem?.variance}m
                    </p>
                  </div>
                </div>
              </div>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setConfirmItem(null)}>Cancel</Button>
            <Button
              disabled={!operator.trim() || updating}
              variant={confirmItem && confirmItem.variance < 0 ? "destructive" : "default"}
              onClick={handleSingleUpdate}
            >
              {updating ? "Updating..." : "Confirm & Update System"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Apply All Variances Confirm Dialog ── */}
      <Dialog open={confirmAll} onOpenChange={open => !open && setConfirmAll(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-700">
              <TriangleAlert className="h-5 w-5" />
              Apply All Variances
            </DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-3 pt-1">
                <p className="text-sm">
                  This will update <strong>{mismatches.length} roll{mismatches.length !== 1 ? "s" : ""}</strong> with the physical counts entered.
                  Each update will be logged in History as a Stocktake adjustment.
                </p>
                <div className="rounded-lg bg-muted/50 p-3 text-sm space-y-1 max-h-40 overflow-y-auto">
                  {mismatches.map(r => {
                    const v = getVariance(r.rollId, r.remain)!;
                    return (
                      <div key={r.rollId} className="flex justify-between font-mono text-xs">
                        <span className="text-foreground font-medium">{r.rollId}</span>
                        <span className="text-muted-foreground">{r.remain}m → {actuals[r.rollId]}m</span>
                        <span className={v > 0 ? "text-green-700 font-semibold" : "text-red-700 font-semibold"}>
                          {v > 0 ? "+" : ""}{v}m
                        </span>
                      </div>
                    );
                  })}
                </div>
                <p className="text-sm font-medium">
                  Counted by: <span className="text-primary">{operator}</span>
                </p>
              </div>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setConfirmAll(false)}>Cancel</Button>
            <Button
              disabled={!operator.trim() || updating}
              className="bg-amber-600 hover:bg-amber-700"
              onClick={handleApplyAll}
            >
              {updating ? "Applying..." : `Apply ${mismatches.length} Updates`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
