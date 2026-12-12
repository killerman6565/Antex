import { useState, useMemo, useRef } from "react";
import { useForm, useFieldArray } from "react-hook-form";
import { useLoad } from "@/components/erp";
import { purchasingApi } from "@/lib/erpApi";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useCreateReceiving, useGetReceivings, getGetReceivingsQueryKey, getGetRollsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { SignaturePad } from "@/components/signature-pad";
import { AuthenticatedImage } from "@/components/authenticated-asset";
import { useCustomers } from "@/lib/useCustomers";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Plus, Trash2, CheckCircle2, Camera, ImageIcon, Copy, Package } from "lucide-react";
import { useFabricTypes } from "@/lib/useFabricTypes";
import { useBins } from "@/lib/useBins";
import { useToast } from "@/hooks/use-toast";
import { formatDate } from "@/lib/utils";
import { HelpTip } from "@/components/help-tip";
import { usePermissions } from "@/lib/permissions";
import { RollLabelsDialog } from "@/components/roll-labels-dialog";
import { saveLotCard } from "@/components/lot-cards";
import { uploadPhoto } from "@/lib/uploadPhoto";

const PATTERNS = ["Plain", "Print", "Check"] as const;

// One line is one lot: the supplier's lot number for a shade, how many rolls came in that lot, and the total metres.
const blankLot = () => ({ type: "", colour: "", pattern: "", storageLoc: "", rolls: 1, actual: 0, rollLens: undefined as string[] | undefined, custom: false, lotPhoto: "", lotNote: "" });

const r2 = (n: number) => Math.round(n * 100) / 100;

// The metres shown for each roll: the edited ones, or the total shared equally (the last roll takes the rounding).
function rollValues(line: { rolls?: any; actual?: any; rollLens?: string[]; custom?: boolean } | undefined): string[] {
  const n = Math.max(1, Math.floor(Number(line?.rolls) || 1));
  if (line?.custom && line.rollLens && line.rollLens.length === n) return line.rollLens;
  const total = Number(line?.actual) || 0;
  const each = Math.floor((total / n) * 100) / 100;
  return Array.from({ length: n }, (_, k) => String(k === n - 1 ? r2(total - each * (n - 1)) : each));
}


const receivingSchema = z.object({
  supplier: z.string().min(1, "Supplier is required"),
  dn: z.string().optional(),
  date: z.string(),
  receivedBy: z.string().min(1, "Receiver name required"),
  qtyConfirmed: z.boolean().optional(),
  customer: z.string().min(1, "Customer required"),
  location: z.string().optional(),
  guardSignature: z.string().nullable().optional(),
  managerSignature: z.string().nullable().optional(),
  lines: z.array(z.object({
    type: z.string().min(1, "Type required"),
    colour: z.string().min(1, "Lot number required"),
    pattern: z.string().min(1, "Pattern required"),
    storageLoc: z.string().min(1, "Storage location required"),
    rolls: z.coerce.number().int("Whole rolls only").min(1, "At least 1 roll"),
    actual: z.coerce.number().min(0.1, "Must be > 0"),
    // Per-roll metres (only used once somebody edits a single roll), plus the lot's swatch photo and note.
    rollLens: z.array(z.string()).optional(),
    custom: z.boolean().optional(),
    lotPhoto: z.string().optional(),
    lotNote: z.string().optional(),
  })).min(1, "Add at least one lot"),
  qcColour: z.string().optional(),
  qcShade: z.string().optional(),
  qcWidth: z.string().optional(),
  qcPackaging: z.string().optional(),
  qcNotes: z.string().optional(),
  qcInspector: z.string().optional(),
  qcSupervisor: z.string().optional(),
  // CMT Trims checklist
  trimsCutSheet: z.boolean().optional(),
  trimsReceived: z.boolean().optional(),
  trimsSampleChecked: z.boolean().optional(),
  trimsBoxesReceived: z.boolean().optional(),
  trimsPolyBagsReceived: z.boolean().optional(),
});

async function compressImage(file: File, maxPx = 1400, quality = 0.82): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width > maxPx || height > maxPx) {
        if (width > height) { height = Math.round((height / width) * maxPx); width = maxPx; }
        else { width = Math.round((width / height) * maxPx); height = maxPx; }
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) { reject(new Error("Canvas unavailable")); return; }
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Compression failed")), "image/jpeg", quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Image load failed")); };
    img.src = url;
  });
}

function RollPhotoUpload({ photoPath, onPhotoUploaded }: {
  photoPath?: string;
  onPhotoUploaded: (path: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [compressionInfo, setCompressionInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    setError(null);
    setCompressionInfo(null);
    try {
      const compressed = await compressImage(file);
      const savedPct = Math.round((1 - compressed.size / file.size) * 100);
      if (savedPct > 5) {
        setCompressionInfo(`Compressed ${(file.size / 1024).toFixed(0)} KB → ${(compressed.size / 1024).toFixed(0)} KB (${savedPct}% smaller)`);
      }
      const res = await fetch("/api/storage/uploads/request-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: file.name.replace(/\.[^.]+$/, ".jpg"), size: compressed.size, contentType: "image/jpeg" }),
      });
      if (!res.ok) throw new Error("Failed to get upload URL");
      const { uploadURL, objectPath } = await res.json();
      const putRes = await fetch(uploadURL, {
        method: "PUT",
        body: compressed,
        headers: { "Content-Type": "image/jpeg" },
      });
      if (!putRes.ok) throw new Error("Failed to upload photo");
      onPhotoUploaded(objectPath);
    } catch (err) {
      setError("Upload failed. Try again.");
    } finally {
      setIsUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div className="mt-2">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={handleFileChange}
      />
      {photoPath ? (
        <div className="relative rounded-md overflow-hidden border">
          <AuthenticatedImage
            path={photoPath}
            alt="Roll photo"
            className="w-full h-28 object-cover"
          />
          <div className="absolute inset-0 bg-black/0 hover:bg-black/20 transition-colors flex items-center justify-center opacity-0 hover:opacity-100">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="bg-white text-black text-xs font-medium px-2 py-1 rounded shadow"
            >
              Retake
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={isUploading}
          className="w-full h-20 border-2 border-dashed rounded-md flex flex-col items-center justify-center gap-1.5 text-muted-foreground hover:border-primary/40 hover:bg-muted/30 transition-colors disabled:opacity-50"
        >
          {isUploading ? (
            <><ImageIcon className="h-5 w-5 animate-pulse" /><span className="text-xs">Uploading…</span></>
          ) : (
            <><Camera className="h-5 w-5" /><span className="text-xs">Add Photo</span></>
          )}
        </button>
      )}
      {error && <p className="text-xs text-destructive mt-1">{error}</p>}
      {compressionInfo && !error && (
        <p className="text-xs text-green-700 mt-1">{compressionInfo}</p>
      )}
    </div>
  );
}

export default function Receive() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [filterSupplier, setFilterSupplier] = useState("ALL");
  const [filterMonth, setFilterMonth] = useState("ALL");
  // The suppliers are one list (Purchasing, Suppliers): a delivery picks from it, and a new name is added to it by the server.
  const vendors = useLoad<{ name: string; active?: boolean }[]>(() => purchasingApi("/vendors"), []);
  const vendorNames = (Array.isArray(vendors.data) ? vendors.data : []).filter((v) => v.active !== false).map((v) => v.name).sort();

  const { data: receivings, isLoading: receivingsLoading } = useGetReceivings({}, {
    query: { queryKey: getGetReceivingsQueryKey({}) }
  });

  const uniqueSuppliers = useMemo(() => {
    const s = new Set<string>();
    for (const r of receivings || []) if (r.supplier) s.add(r.supplier);
    return Array.from(s).sort();
  }, [receivings]);

  const uniqueMonths = useMemo(() => {
    const s = new Set<string>();
    for (const r of receivings || []) {
      if (r.date && r.date.length >= 10) s.add(r.date.substring(3));
    }
    return Array.from(s).sort((a, b) => {
      const [am, ay] = a.split("/");
      const [bm, by] = b.split("/");
      return Number(by) - Number(ay) || Number(bm) - Number(am);
    });
  }, [receivings]);

  const filteredReceivings = useMemo(() => {
    return (receivings || []).filter((r) => {
      if (filterSupplier !== "ALL" && r.supplier !== filterSupplier) return false;
      if (filterMonth !== "ALL" && r.date?.substring(3) !== filterMonth) return false;
      return true;
    });
  }, [receivings, filterSupplier, filterMonth]);

  const { isAdmin } = usePermissions();

  // Administrator only. Removes a receiving that was entered wrongly (or was test data) with the rolls it created that nobody
  // has issued from. The server says first what will be removed.
  const deleteReceiving = async (rec: any) => {
    try {
      const base = rec.deliveryId != null ? "/api/deliveries/" + rec.deliveryId : "/api/receivings/" + rec.id;
      const pre = await fetch(base + "/delete-preview");
      if (!pre.ok) throw new Error("Could not check what would be deleted");
      const info = await pre.json();
      const msg =
        "Delete this receiving?\n\n" + rec.supplier + (rec.dn ? " / " + rec.dn : "") + " (" + rec.date + ")\n\n" +
        "This removes " + info.rolls + " roll" + (info.rolls === 1 ? "" : "s") + " from stock, with their history." +
        (info.issuedKept ? "\n" + info.issuedKept + " roll(s) that have already been issued from are kept." : "") +
        (rec.deliveryId != null ? "\nThe expected delivery " + (rec.deliveryRef || "") + " is removed too." : "") +
        "\n\nThis cannot be undone.";
      if (!window.confirm(msg)) return;
      const del = await fetch(base, { method: "DELETE" });
      if (!del.ok) throw new Error((await del.json().catch(() => ({}))).error || "Delete failed");
      toast({ title: "Receiving deleted" });
      queryClient.invalidateQueries();
    } catch (e: any) {
      toast({ title: "Could not delete", description: String(e && e.message ? e.message : e), variant: "destructive" });
    }
  };

  const { customers } = useCustomers();
  const { fabricTypes } = useFabricTypes();
  const { binNames } = useBins();
  const form = useForm<z.infer<typeof receivingSchema>>({
    resolver: zodResolver(receivingSchema),
    defaultValues: {
      date: new Date().toISOString().split('T')[0],
      customer: "Karoo Outfitters",
      location: "Main",
      guardSignature: null,
      managerSignature: null,
      qtyConfirmed: false,
      lines: [blankLot()],
      // The receiving inspection is optional: unless somebody actually checks, nothing is recorded as passed.
      qcColour: "N/A",
      qcShade: "N/A",
      qcWidth: "N/A",
      qcPackaging: "N/A",
      // CMT trims defaults
      trimsCutSheet: undefined,
      trimsReceived: undefined,
      trimsSampleChecked: undefined,
      trimsBoxesReceived: undefined,
      trimsPolyBagsReceived: undefined,
    }
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "lines",
  });

  const createReceiving = useCreateReceiving();

  const onSubmit = (data: z.infer<typeof receivingSchema>) => {
    if (!data.guardSignature || !data.managerSignature) {
      toast({ title: "Signatures required", description: "Both the security guard and fabric stores manager must sign before this receiving can be saved.", variant: "destructive" });
      return;
    }
    const enrichedData = {
      ...data,
      qcShade: data.qcShade || "N/A",
      lines: data.lines.map((line, index) => {
        const { rollLens, custom, lotPhoto, lotNote, ...rest } = line;
        const lens = custom && rollLens && rollLens.length === Number(line.rolls) ? rollLens.map((v) => Number(v) || 0) : undefined;
        return {
          ...rest,
          ...(lens ? { rollLengths: lens, actual: r2(lens.reduce((s, v) => s + v, 0)) } : {}),
          shade: "",
          photoPath: sharedPhotoEnabled ? (sharedPhotoPath || "") : (photosByIndex[index] || ""),
        };
      }),
    };
    createReceiving.mutate({ data: enrichedData as any }, {
      onSuccess: async (res: any) => {
        // Dye lot cards: one swatch photo and note for each lot, so the Dye lots page shows them.
        const cardFails: string[] = [];
        for (const l of data.lines) {
          if (!l.lotPhoto && !(l.lotNote || "").trim()) continue;
          try {
            await saveLotCard({ supplier: data.supplier, type: l.type, lot: l.colour.trim(), photoPath: l.lotPhoto || undefined, note: (l.lotNote || "").trim() || undefined, deliveryRef: data.dn || "", by: data.receivedBy });
          } catch { cardFails.push(l.colour); }
        }
        if (cardFails.length) toast({ title: "Receiving saved, but a dye lot card was not", description: "Lot " + cardFails.join(", ") + ": add it again from the Dye lots page.", variant: "destructive" });
        const ids: string[] = Array.isArray(res?.rollIds) ? res.rollIds.map(String) : [];
        if (ids.length) setLabelIds(ids);
        toast({
          title: "Receiving successful",
          description: `Saved ${data.lines.length} lot${data.lines.length === 1 ? "" : "s"} (${data.lines.reduce((s, l) => s + (Number(l.rolls) || 1), 0)} rolls) from ${data.supplier}`,
        });
        queryClient.invalidateQueries({ queryKey: getGetReceivingsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetRollsQueryKey() });
        setPhotosByIndex({});
        setSharedPhotoPath("");
        form.reset({
          date: new Date().toISOString().split('T')[0],
          customer: "Karoo Outfitters",
          location: "Main",
          guardSignature: null,
          managerSignature: null,
          qtyConfirmed: false,
          lines: [blankLot()],
          qcColour: "N/A",
          qcShade: "N/A",
          qcWidth: "N/A",
          qcPackaging: "N/A",
          trimsCutSheet: undefined,
          trimsReceived: undefined,
          trimsSampleChecked: undefined,
          trimsBoxesReceived: undefined,
          trimsPolyBagsReceived: undefined,
        });
      },
      onError: (error) => {
        toast({
          title: "Error submitting receiving",
          description: String(error),
          variant: "destructive"
        });
      }
    });
  };

  const [labelIds, setLabelIds] = useState<string[] | null>(null);
  const [lotBusy, setLotBusy] = useState<number | null>(null);
  const [photosByIndex, setPhotosByIndex] = useState<Record<number, string>>({});
  const [sharedPhotoEnabled, setSharedPhotoEnabled] = useState(false);
  const [sharedPhotoPath, setSharedPhotoPath] = useState("");

  const watchLines = form.watch("lines");
  const qcValues = form.watch(["qcColour", "qcShade", "qcWidth", "qcPackaging"]);
  const qcFailed = qcValues.some((v) => v === "FAIL");
  const guardSignature = form.watch("guardSignature");
  const managerSignature = form.watch("managerSignature");

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Receive Fabric</h1>
          <p className="text-muted-foreground text-sm">Register incoming shipments and print labels.</p>
        </div>
        <Button variant="outline" onClick={() => form.reset()}>Clear Form</Button>
      </div>

      <Form {...form}>
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Left Panel - Header Data */}
          <div className="xl:col-span-4 space-y-6">
            <Card>
              <CardHeader className="pb-4">
                <CardTitle className="text-lg">Delivery Details</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField
                  control={form.control}
                  name="supplier"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Supplier</FormLabel>
                      <FormControl><Input {...field} list="vendor-names" autoComplete="off" placeholder="Pick a supplier, or type a new one" data-testid="receive-supplier" /></FormControl>
                      <datalist id="vendor-names">{vendorNames.map((n) => <option key={n} value={n} />)}</datalist>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="dn"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Delivery Note</FormLabel>
                        <FormControl><Input {...field} placeholder="DN / Invoice #" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="date"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Date</FormLabel>
                        <FormControl><Input type="date" {...field} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <div className="grid grid-cols-1 gap-4">
                  <FormField
                    control={form.control}
                    name="receivedBy"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Received By</FormLabel>
                        <FormControl><Input {...field} placeholder="Operator name" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-4">
                <CardTitle className="text-lg">Customer</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField
                  control={form.control}
                  name="customer"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Customer</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                        <SelectContent>
                          {customers.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>


            {/* QC Inspection */}
            <Card>
              <CardHeader className="pb-4">
                <CardTitle className="text-lg">Receiving inspection</CardTitle>
                <CardDescription>Optional. If you cannot check these, leave them on "Not checked": nothing is recorded as passed unless somebody chose Pass.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {qcFailed && <div className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">A check (colour, shade, width or weight, or packaging) is marked FAIL. When you save, every roll in this receiving goes to Quarantine instead of its storage location, and someone decides what happens to it there. A non-conformance is also raised on the quality register (Order Management, Quality) so the cause and the decision are followed up.</div>}
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="qcColour"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs">Colour</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl><SelectTrigger className="h-9"><SelectValue /></SelectTrigger></FormControl>
                          <SelectContent>
                            <SelectItem value="PASS">PASS</SelectItem>
                            <SelectItem value="FAIL">FAIL</SelectItem>
                            <SelectItem value="N/A">Not checked</SelectItem>
                          </SelectContent>
                        </Select>
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="qcWidth"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs">Width/Weight</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl><SelectTrigger className="h-9"><SelectValue /></SelectTrigger></FormControl>
                          <SelectContent>
                            <SelectItem value="PASS">PASS</SelectItem>
                            <SelectItem value="FAIL">FAIL</SelectItem>
                            <SelectItem value="N/A">Not checked</SelectItem>
                          </SelectContent>
                        </Select>
                      </FormItem>
                    )}
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="qcShade"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs">Shade (matches within each dye lot)</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl><SelectTrigger className="h-9"><SelectValue /></SelectTrigger></FormControl>
                          <SelectContent>
                            <SelectItem value="PASS">PASS</SelectItem>
                            <SelectItem value="FAIL">FAIL</SelectItem>
                            <SelectItem value="N/A">Not checked</SelectItem>
                          </SelectContent>
                        </Select>
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="qcPackaging"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs">Fabric Packaging</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl><SelectTrigger className="h-9"><SelectValue /></SelectTrigger></FormControl>
                          <SelectContent>
                            <SelectItem value="PASS">PASS</SelectItem>
                            <SelectItem value="FAIL">FAIL</SelectItem>
                            <SelectItem value="N/A">Not checked</SelectItem>
                          </SelectContent>
                        </Select>
                      </FormItem>
                    )}
                  />
                </div>
                <FormField
                  control={form.control}
                  name="qcNotes"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">QC Notes</FormLabel>
                      <FormControl>
                        <Textarea className="min-h-[60px] text-sm" placeholder="Any defects found..." {...field} />
                      </FormControl>
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-4">
                <CardTitle className="text-lg">Sign-off</CardTitle>
                <CardDescription>Both signatures are required before this receiving can be saved.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField
                  control={form.control}
                  name="guardSignature"
                  render={({ field }) => (
                    <SignaturePad label="Security Guard" value={field.value ?? null} onChange={field.onChange} />
                  )}
                />
                <FormField
                  control={form.control}
                  name="managerSignature"
                  render={({ field }) => (
                    <SignaturePad label="Fabric Stores Manager" value={field.value ?? null} onChange={field.onChange} />
                  )}
                />
              </CardContent>
            </Card>

          </div>

          {/* Right Panel - Line Items */}
          <div className="xl:col-span-8 space-y-4">
            <Card>
              <CardHeader className="pb-3 flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-lg">Line Items</CardTitle>
                  <CardDescription>
                    {fields.length} lot{fields.length === 1 ? "" : "s"} · {watchLines.reduce((s, l) => s + (Number(l?.rolls) || 0), 0)} rolls
                    <HelpTip text="One line for each lot number. Enter the lot number from the supplier's label, how many rolls arrived in that lot, and the total metres for the lot. Each roll still gets its own roll ID and label." />
                  </CardDescription>
                </div>
                <Button type="button" size="sm" onClick={() => append(blankLot())}>
                  <Plus className="h-4 w-4 mr-1" /> Add lot
                </Button>
              </CardHeader>
              <CardContent className="space-y-1 p-0">
                {/* Shared photo toggle */}
                <div className="px-4 py-2 border-b bg-muted/30 flex items-center gap-3">
                  <Checkbox
                    id="shared-photo"
                    checked={sharedPhotoEnabled}
                    onCheckedChange={(v) => setSharedPhotoEnabled(!!v)}
                  />
                  <label htmlFor="shared-photo" className="flex items-center gap-2 text-sm cursor-pointer">
                    <Copy className="h-4 w-4 text-muted-foreground" />
                    Apply one photo to all rolls in this order
                  </label>
                  {sharedPhotoEnabled && (
                    <div className="ml-auto w-32">
                      <RollPhotoUpload
                        photoPath={sharedPhotoPath}
                        onPhotoUploaded={setSharedPhotoPath}
                      />
                    </div>
                  )}
                </div>

                <datalist id="bin-options">{binNames.map((b) => <option key={b} value={b} />)}</datalist>

      {fields.map((item, index) => {
                  const actual = watchLines[index]?.actual || 0;
                  return (
                    <div key={item.id} className="px-4 py-4 border-b last:border-b-0 hover:bg-muted/20 transition-colors">
                      <div className="flex items-center justify-between mb-3">
                        <Badge variant="outline" className="font-mono text-xs">Lot {index + 1}{watchLines[index]?.colour ? ": " + watchLines[index].colour : ""}</Badge>
                        {fields.length > 1 && (
                          <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => remove(index)}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                      <div className="flex flex-col lg:flex-row gap-4">
                        <div className="flex-1 grid grid-cols-2 sm:grid-cols-3 gap-3">
                          <FormField control={form.control} name={`lines.${index}.type`} render={({ field }) => (
                            <FormItem>
                              <FormLabel className="text-xs">Fabric Type</FormLabel>
                              <Select onValueChange={field.onChange} value={field.value}>
                                <FormControl><SelectTrigger className="h-9"><SelectValue placeholder="Select type" /></SelectTrigger></FormControl>
                                <SelectContent>
                                  {fabricTypes.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                                </SelectContent>
                              </Select>
                              <FormMessage className="text-xs" />
                            </FormItem>
                          )} />
                          <FormField control={form.control} name={`lines.${index}.colour`} render={({ field }) => (
                            <FormItem>
                              <FormLabel className="text-xs">Lot number<HelpTip text="The lot number printed on the supplier's label for this shade. Each shade has its own lot number, so this is also how you tell the shades apart." /></FormLabel>
                              <FormControl><Input className="h-9" placeholder="e.g. LOT 059 or BN122779" {...field} /></FormControl>
                              <FormMessage className="text-xs" />
                            </FormItem>
                          )} />
                          <FormField control={form.control} name={`lines.${index}.pattern`} render={({ field }) => (
                            <FormItem>
                              <FormLabel className="text-xs">Pattern</FormLabel>
                              <Select onValueChange={field.onChange} value={field.value}>
                                <FormControl><SelectTrigger className="h-9"><SelectValue placeholder="Pattern" /></SelectTrigger></FormControl>
                                <SelectContent>
                                  {PATTERNS.map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}
                                </SelectContent>
                              </Select>
                              <FormMessage className="text-xs" />
                            </FormItem>
                          )} />
                          <FormField control={form.control} name={`lines.${index}.rolls`} render={({ field }) => (
                            <FormItem>
                              <FormLabel className="text-xs">Number of rolls<HelpTip text="How many rolls arrived in this lot." /></FormLabel>
                              <FormControl><Input type="number" min={1} step={1} className="h-9 text-right font-mono" {...field} value={field.value ?? ""} /></FormControl>
                              <FormMessage className="text-xs" />
                            </FormItem>
                          )} />
                          <FormField control={form.control} name={`lines.${index}.storageLoc`} render={({ field }) => (
                            <FormItem>
                              <FormLabel className="text-xs">Storage location<HelpTip text="Where in the fabric store this lot is put: the shelf or bin, for example A-1-1 (aisle, bay, level). Pick one from the list. Use RECEIVING if it has not been put away yet." /></FormLabel>
                              <FormControl>
                                <Input {...field} list="bin-options" placeholder="e.g. A-1-1" className="h-9" />
                              </FormControl>
                              <FormMessage className="text-xs" />
                            </FormItem>
                          )} />
                          <FormField control={form.control} name={`lines.${index}.actual`} render={({ field }) => (
                            <FormItem>
                              <FormLabel className="text-xs">Total metres (all rolls in the lot)<HelpTip text="The total length of all the rolls in this lot together. It is shared equally between the rolls; you can correct the length of any single roll later in Stock." /></FormLabel>
                              <FormControl>
                                <div className="relative">
                                  <Input type="number" step="0.1" className="h-9 text-right font-mono pr-8 font-semibold text-sm" placeholder="0.0" {...field} value={field.value || ''} onChange={(e) => { field.onChange(e); form.setValue(`lines.${index}.custom`, false); }} />
                                  <div className="absolute right-2 top-2">{actual > 0 && <CheckCircle2 className="h-5 w-5 text-green-500" />}</div>
                                </div>
                              </FormControl>
                              <FormMessage className="text-xs" />
                            </FormItem>
                          )} />
                        </div>

                        {/* Photo upload — right side on large screens, full width below on small */}
                        {!sharedPhotoEnabled && (
                          <div className="lg:w-32">
                            <p className="text-xs font-medium mb-1 text-muted-foreground">Photo</p>
                            <RollPhotoUpload
                              photoPath={photosByIndex[index]}
                              onPhotoUploaded={(path) => setPhotosByIndex(prev => ({ ...prev, [index]: path }))}
                            />
                          </div>
                        )}
                        {sharedPhotoEnabled && (
                          <div className="lg:w-32">
                            <p className="text-xs font-medium mb-1 text-muted-foreground">Photo</p>
                            {sharedPhotoPath ? (
                              <div className="mt-2 relative rounded-md overflow-hidden border">
                                <AuthenticatedImage
                                  path={sharedPhotoPath}
                                  alt="Shared roll photo"
                                  className="w-full h-28 object-cover opacity-75"
                                />
                                <div className="absolute bottom-0 inset-x-0 bg-primary/80 text-white text-[11px] font-medium text-center py-1 flex items-center justify-center gap-1">
                                  <Copy className="h-3 w-3" /> Shared
                                </div>
                              </div>
                            ) : (
                              <div className="mt-2 h-20 border-2 border-dashed rounded-md flex flex-col items-center justify-center gap-1 text-muted-foreground/50">
                                <Copy className="h-4 w-4" />
                                <span className="text-[11px]">Shared</span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {Number(watchLines[index]?.rolls) > 1 && (
                        <details className="mt-3 rounded-md border bg-muted/20 px-3 py-2">
                          <summary className="cursor-pointer text-xs font-medium">Metres for each roll ({watchLines[index]?.rolls} rolls){watchLines[index]?.custom ? ": edited" : ": shared equally"}</summary>
                          <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
                            {rollValues(watchLines[index]).map((v, k) => (
                              <label key={k} className="text-xs text-muted-foreground">
                                Roll {k + 1}
                                <Input
                                  type="number" step="0.01" className="h-8 text-right font-mono text-foreground" value={v}
                                  onChange={(e) => {
                                    const vals = [...rollValues(form.getValues(`lines.${index}`))];
                                    vals[k] = e.target.value;
                                    form.setValue(`lines.${index}.rollLens`, vals);
                                    form.setValue(`lines.${index}.custom`, true);
                                    form.setValue(`lines.${index}.actual`, r2(vals.reduce((s, x) => s + (Number(x) || 0), 0)), { shouldValidate: true });
                                  }}
                                />
                              </label>
                            ))}
                          </div>
                          <p className="mt-1 text-[11px] text-muted-foreground">Changing a roll changes the lot total. Changing the total shares it equally again.</p>
                        </details>
                      )}

                      {/* Dye lot card: one swatch photo and note for this lot, saved with the receiving. */}
                      <div className="mt-3 flex flex-col sm:flex-row sm:items-center gap-2">
                        <Input className="h-8 text-xs sm:max-w-sm" placeholder="Shade note for this dye lot (optional)" value={watchLines[index]?.lotNote || ""} onChange={(e) => form.setValue(`lines.${index}.lotNote`, e.target.value)} />
                        <label className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-md border px-3 text-xs hover:bg-muted">
                          <Camera className="h-4 w-4" />
                          {lotBusy === index ? "Uploading" : watchLines[index]?.lotPhoto ? "Replace swatch photo" : "Add swatch photo"}
                          <input type="file" accept="image/*" capture="environment" className="hidden" disabled={lotBusy === index}
                            onChange={async (e) => {
                              const f = e.target.files?.[0]; e.target.value = "";
                              if (!f) return;
                              setLotBusy(index);
                              try { form.setValue(`lines.${index}.lotPhoto`, await uploadPhoto(f)); }
                              catch (err: any) { toast({ title: "Photo not uploaded", description: String(err?.message || err), variant: "destructive" }); }
                              setLotBusy(null);
                            }} />
                        </label>
                        {watchLines[index]?.lotPhoto && <AuthenticatedImage path={watchLines[index].lotPhoto!} alt="Dye lot swatch" className="h-8 w-8 rounded object-cover" />}
                      </div>
                    </div>
                  );
                })}
                
                {form.formState.errors.lines?.root && (
                  <div className="p-4 text-sm text-destructive text-center bg-destructive/10 border-t border-destructive/20">
                    {form.formState.errors.lines.root.message}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>

        <div className="flex flex-col items-end gap-2 pt-2 pb-4">
          {(!guardSignature || !managerSignature) && (
            <p className="text-xs text-muted-foreground">Both signatures are required before you can save.</p>
          )}
          <Button
            size="lg"
            onClick={form.handleSubmit(onSubmit)}
            disabled={createReceiving.isPending || !guardSignature || !managerSignature}
            className="min-w-[180px]"
          >
            {createReceiving.isPending ? "Saving..." : "Confirm and Save"}
          </Button>
        </div>
      </Form>

      <Separator className="my-6" />

      {/* Receiving Register */}
      <div className="space-y-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Receiving Register</h2>
          <p className="text-muted-foreground text-sm">Log of all fabric intake sessions.</p>
        </div>

        <Card>
          <CardContent className="p-4">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="flex-1">
                <label className="text-xs font-medium text-muted-foreground mb-1 block">Supplier</label>
                <Select value={filterSupplier} onValueChange={setFilterSupplier}>
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="All suppliers" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Suppliers</SelectItem>
                    {uniqueSuppliers.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex-1">
                <label className="text-xs font-medium text-muted-foreground mb-1 block">Month</label>
                <Select value={filterMonth} onValueChange={setFilterMonth}>
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="All months" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Months</SelectItem>
                    {uniqueMonths.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50">
                  <TableHead>Date</TableHead>
                  <TableHead>Supplier</TableHead>
                  <TableHead>DN / Ref</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead className="text-center">Rolls</TableHead>
                  <TableHead className="text-center">Issues</TableHead>
                  <TableHead>Received By</TableHead>
                  {isAdmin && <TableHead className="w-16"></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {receivingsLoading ? (
                  <TableRow><TableCell colSpan={9} className="h-24 text-center">Loading register...</TableCell></TableRow>
                ) : filteredReceivings.length === 0 ? (
                  <TableRow><TableCell colSpan={9} className="h-24 text-center text-muted-foreground">No receivings found.</TableCell></TableRow>
                ) : (
                  filteredReceivings.map((rec) => (
                    <TableRow key={rec.id} className="hover:bg-muted/30">
                      <TableCell className="text-sm font-medium">{formatDate(rec.date)}</TableCell>
                      <TableCell>
                        <div className="font-semibold">{rec.supplier}</div>
                        {rec.customer && <div className="text-xs text-muted-foreground">For: {rec.customer}</div>}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{rec.dn || "-"}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[11px] bg-primary/10 text-primary border-primary/20">
                          {rec.customer || "-"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{rec.location}</TableCell>
                      <TableCell className="text-center font-mono font-medium">{rec.lineCount}</TableCell>
                      <TableCell className="text-center">
                        {rec.discCount > 0 ? (
                          <Badge variant="outline" className="bg-amber-100 text-amber-800 border-amber-200 font-mono text-xs">
                            {rec.discCount}
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground">-</span>
                        )}
                      </TableCell>
                      <TableCell className="text-sm">{rec.receivedBy}</TableCell>
                      {isAdmin && (
                        <TableCell>
                          <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" title="Delete this receiving (administrator)" onClick={() => deleteReceiving(rec)}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </Card>
      </div>

      {labelIds && <RollLabelsDialog rollIds={labelIds} title={"Receiving saved: print " + labelIds.length + " roll label" + (labelIds.length === 1 ? "" : "s")} onClose={() => setLabelIds(null)} />}
    </div>
  );
}
