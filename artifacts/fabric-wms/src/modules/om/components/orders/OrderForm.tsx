import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { insertOrderSchema, PRODUCTION_LINES as FB_LINES, CUSTOMERS as FB_CUSTOMERS, PRIORITIES } from "@/modules/om/shared/schema";
import { useConfig } from "@/modules/om/hooks/use-config";
import { reasonOptions } from "@/modules/om/lib/lateReasons";
import { type z } from "zod";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
} from "@/components/ui/alert-dialog";
import { Loader2, AlertCircle, Clock, CalendarX } from "lucide-react";
import { isBefore, isAfter, startOfDay, parseISO } from "date-fns";
import { useState, useRef } from "react";
import { SettingsLink } from "@/components/settings-link";

type OrderFormValues = z.infer<typeof insertOrderSchema>;

const FALLBACK_GARMENTS = ["T-shirts", "Boxers", "Shorts", "Chinos", "Durban", "Sample", "Other"];

interface OrderFormProps {
  defaultValues?: Partial<OrderFormValues>;
  onSubmit: (data: OrderFormValues) => void;
  isPending: boolean;
  submitLabel?: string;
}

export function OrderForm({ defaultValues, onSubmit, isPending, submitLabel = "Save Order" }: OrderFormProps) {
  const { data: cfg } = useConfig();
  const CUSTOMERS: string[] = cfg ? cfg.customers.filter((c) => c.active).map((c) => c.name) : [...FB_CUSTOMERS];
  const PRODUCTION_LINES: string[] = cfg ? cfg.lines.filter((l) => l.active).map((l) => l.name) : [...FB_LINES];
  // Garment types come from Settings. The old fixed list is only used until the central list loads or when it is empty.
  const GARMENT_OPTIONS: string[] = cfg?.garments && cfg.garments.length ? cfg.garments : FALLBACK_GARMENTS;
  const [showDateDialog, setShowDateDialog] = useState(false);
  const [pendingData, setPendingData] = useState<OrderFormValues | null>(null);
  const deliveryDateRef = useRef<HTMLInputElement>(null);

  const form = useForm<OrderFormValues>({
    resolver: zodResolver(insertOrderSchema),
    defaultValues: (() => {
      const dv = defaultValues as any;
      return {
        client: dv?.client ?? "",
        orderNo: dv?.orderNo ?? "",
        styleName: dv?.styleName ?? "",
        description: dv?.description ?? "",
        colour: dv?.colour ?? "",
        orderedQuantity: dv?.orderedQuantity ?? 0,
        cutQuantity: dv?.cutQuantity ?? 0,
        dispatchedQuantity: dv?.dispatchedQuantity ?? 0,
        variances: dv?.variances ?? 0,
        garmentType: dv?.garmentType ?? "Other",
        productionLines: dv?.productionLines ?? [],
        priority: dv ? (dv.priority ?? "") : "Medium",
        orderType: dv?.orderType ?? "CMT",
        status: dv?.status ?? "Awaiting material",
        comments: dv?.comments ?? "",
        deliveryDate: dv?.deliveryDate ?? "",
        materialDeliveryDate: dv?.materialDeliveryDate ?? "",
        dispatchedDate: dv?.dispatchedDate ?? "",
        lateReason: dv?.lateReason ?? "",
        noDeliveryDate: dv?.noDeliveryDate ?? false,
        trimsOnTime: dv?.trimsOnTime ?? null,
        productionStartDate: dv?.productionStartDate ?? "",
        productionEndDate: dv?.productionEndDate ?? "",
      };
    })(),
  });

  const watchedStatus = form.watch("status");
  const watchedOrdered = form.watch("orderedQuantity") || 0;
  const watchedDispatched = form.watch("dispatchedQuantity") || 0;
  const watchedDeliveryDate = form.watch("deliveryDate");
  const watchedDispatchedDate = form.watch("dispatchedDate");
  const watchedNoDeliveryDate = form.watch("noDeliveryDate");
  const isPartDelivered = watchedStatus === "Part Delivered";
  const partBalance = watchedOrdered - watchedDispatched;

  const today = startOfDay(new Date());
  const isLate = (() => {
    if (!watchedDeliveryDate || watchedNoDeliveryDate) return false;
    if (watchedStatus === "Production Complete") return false;
    if (watchedStatus === "Dispatched") {
      if (!watchedDispatchedDate) return false;
      try { return isAfter(parseISO(watchedDispatchedDate), parseISO(watchedDeliveryDate)); } catch { return false; }
    }
    try { return isBefore(parseISO(watchedDeliveryDate), today); } catch { return false; }
  })();

  // The shared late reasons list (Control Panel > Late reasons). A reason already on the order that is no longer on the list stays selectable.
  const LATE_REASONS = reasonOptions(cfg?.settings.lateReasons, form.watch("lateReason"));

  const handleFormSubmit = (data: OrderFormValues) => {
    if (!data.deliveryDate && !data.noDeliveryDate) {
      setPendingData(data);
      setShowDateDialog(true);
      return;
    }
    onSubmit(data);
  };

  const handleDialogEnterDate = () => {
    setShowDateDialog(false);
    setPendingData(null);
    setTimeout(() => deliveryDateRef.current?.focus(), 50);
  };

  const handleDialogNoDate = () => {
    form.setValue("noDeliveryDate", true, { shouldDirty: true });
    form.setValue("deliveryDate", "", { shouldDirty: true });
    setShowDateDialog(false);
    if (pendingData) {
      onSubmit({ ...pendingData, noDeliveryDate: true, deliveryDate: "" });
    }
    setPendingData(null);
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(handleFormSubmit)} className="space-y-6">

        {/* Row 1: Client, Order No, Style Name */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          <FormField
            control={form.control}
            name="client"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Customer</FormLabel>
                <Select onValueChange={field.onChange} value={field.value || undefined}>
                  <FormControl>
                    <SelectTrigger data-testid="select-customer">
                      <SelectValue placeholder="Select customer" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {[...CUSTOMERS, ...(field.value && !CUSTOMERS.includes(field.value) ? [field.value] : [])].map((c) => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  <SettingsLink tab="customers">Add or edit customers in Settings.</SettingsLink>
                </p>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="orderNo"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Order No.</FormLabel>
                <FormControl>
                  <Input placeholder="ORD-12345" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="styleName"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Style Name</FormLabel>
                <FormControl>
                  <Input placeholder="e.g. Summer Dress" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        {/* Description — full width, directly under the top row */}
        <FormField
          control={form.control}
          name="description"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Style Code</FormLabel>
              <FormControl>
                <Input placeholder="e.g. ST-1042" data-testid="input-style-code" {...field} value={field.value ?? ""} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        {/* Row 2: Colour, Ordered Qty, Cut Qty, Dispatched Qty */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          <FormField
            control={form.control}
            name="colour"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Colour</FormLabel>
                <FormControl>
                  <Input placeholder="e.g. Navy Blue" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="orderedQuantity"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Ordered Qty</FormLabel>
                <FormControl>
                  <Input type="number" min="0" {...field} onChange={e => field.onChange(parseInt(e.target.value) || 0)} value={field.value ?? ""} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="cutQuantity"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Cut Qty</FormLabel>
                <FormControl>
                  <Input type="number" min="0" {...field} onChange={e => field.onChange(parseInt(e.target.value) || 0)} value={field.value ?? ""} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="dispatchedQuantity"
            render={({ field }) => (
              <FormItem>
                <FormLabel className={isPartDelivered ? "text-red-600 font-semibold flex items-center gap-1" : ""}>
                  {isPartDelivered && <AlertCircle className="w-4 h-4" />}
                  {isPartDelivered ? "Qty Delivered" : "Dispatched Qty"}
                </FormLabel>
                <FormControl>
                  <Input
                    type="number"
                    min="0"
                    {...field}
                    onChange={e => field.onChange(parseInt(e.target.value) || 0)}
                    value={field.value ?? ""}
                    className={isPartDelivered ? "border-red-400 focus-visible:ring-red-400" : ""}
                  />
                </FormControl>
                {isPartDelivered && (
                  <p className="text-sm font-semibold text-red-600 flex items-center gap-1 mt-1">
                    <AlertCircle className="w-3.5 h-3.5" />
                    Balance: {partBalance < 0 ? 0 : partBalance} units
                  </p>
                )}
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        {/* Row 3: Line, Order Type, Status */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          <FormField
            control={form.control}
            name="garmentType"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Garment Type</FormLabel>
                <Select onValueChange={field.onChange} defaultValue={field.value}>
                  <FormControl>
                    <SelectTrigger data-testid="select-garment-type">
                      <SelectValue placeholder="Select garment type" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {[...GARMENT_OPTIONS, ...(field.value && !GARMENT_OPTIONS.includes(field.value) ? [field.value] : [])].map((g) => (
                      <SelectItem key={g} value={g}>{g}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  <SettingsLink tab="garments">Add or edit garment types in Settings.</SettingsLink>
                </p>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="productionLines"
            render={({ field }) => {
              const selected: string[] = field.value ?? [];
              const toggle = (l: string) =>
                field.onChange(PRODUCTION_LINES.filter((p) => (p === l ? !selected.includes(l) : selected.includes(p))));
              return (
                <FormItem className="md:col-span-2 lg:col-span-3">
                  <FormLabel>Production Lines</FormLabel>
                  <div className="flex flex-wrap gap-2" data-testid="production-lines">
                    {PRODUCTION_LINES.map((l) => {
                      const on = selected.includes(l);
                      return (
                        <button
                          key={l}
                          type="button"
                          onClick={() => toggle(l)}
                          aria-pressed={on}
                          data-testid={`chip-line-${l.replace(/\s+/g, "-").toLowerCase()}`}
                          className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors ${on ? "bg-[#006600] border-[#006600] text-white shadow-sm" : "bg-background border-input text-foreground hover:bg-muted"}`}
                        >
                          <span className={`flex h-4 w-4 items-center justify-center rounded-[4px] border text-[11px] leading-none ${on ? "border-white bg-white text-[#006600]" : "border-muted-foreground/40"}`}>
                            {on ? "\u2713" : ""}
                          </span>
                          {l}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-xs text-muted-foreground">Select every line this order will run on (one or more).</p>
                  <p className="text-xs text-muted-foreground">
                    <SettingsLink tab="lines">Add or edit production lines in Settings.</SettingsLink>
                  </p>
                  <FormMessage />
                </FormItem>
              );
            }}
          />

          <FormField
            control={form.control}
            name="priority"
            render={({ field }) => {
              const tone: Record<string, string> = {
                Low: "bg-green-600 border-green-600 text-white",
                Medium: "bg-amber-500 border-amber-500 text-white",
                High: "bg-red-600 border-red-600 text-white",
              };
              return (
                <FormItem>
                  <FormLabel>Priority</FormLabel>
                  <div className="flex gap-2" data-testid="priority">
                    {PRIORITIES.map((p) => {
                      const on = field.value === p;
                      return (
                        <button
                          key={p}
                          type="button"
                          onClick={() => field.onChange(p)}
                          aria-pressed={on}
                          data-testid={`chip-priority-${p.toLowerCase()}`}
                          className={`flex-1 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${on ? tone[p] + " shadow-sm" : "bg-background border-input text-foreground hover:bg-muted"}`}
                        >
                          {p}
                        </button>
                      );
                    })}
                  </div>
                  <FormMessage />
                </FormItem>
              );
            }}
          />

          <FormField
            control={form.control}
            name="status"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Status</FormLabel>
                <Select
                  onValueChange={(val) => {
                    const prev = field.value;
                    field.onChange(val);
                    if (prev === "Dispatched" && val !== "Dispatched") {
                      form.setValue("dispatchedDate", "", { shouldDirty: true });
                    }
                    if (val === "Dispatched" && !form.getValues("dispatchedDate")) {
                      form.setValue("dispatchedDate", new Date().toLocaleDateString("en-CA"), { shouldDirty: true });
                    }
                  }}
                  value={field.value}
                >
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue placeholder="Select a status" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="Awaiting material">Awaiting material</SelectItem>
                    <SelectItem value="Material received">Material received</SelectItem>
                    <SelectItem value="Issued for cutting">Issued for cutting</SelectItem>
                    <SelectItem value="Prepping">Prepping</SelectItem>
                    <SelectItem value="Cut">Cut</SelectItem>
                    <SelectItem value="On-Line">On-Line</SelectItem>
                    <SelectItem value="Outwork">Outwork</SelectItem>
                    <SelectItem value="Laundry">Laundry</SelectItem>
                    <SelectItem value="Packing">Packing</SelectItem>
                    <SelectItem value="Production Complete">Production Complete</SelectItem>
                    <SelectItem value="Ready to Go">Ready to Go</SelectItem>
                    <SelectItem value="Part Delivered">Part Delivered</SelectItem>
                    <SelectItem value="Dispatched">Dispatched</SelectItem>
                    <SelectItem value="Paused">Paused</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        {/* Row 4: Required Delivery Date */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">

          <FormField
            control={form.control}
            name="deliveryDate"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Required Delivery Date <span className="text-red-600">*</span></FormLabel>
                <FormControl>
                  <Input required
                    type="date"
                    {...field}
                    ref={deliveryDateRef}
                    disabled={!!watchedNoDeliveryDate}
                    value={watchedNoDeliveryDate ? "" : (field.value || "")}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

            {/* Predicted Delivery Date - placeholder until the line/quantity logic is built */}
            <div className="space-y-2">
              <p className="text-sm font-medium leading-none">Predicted Delivery Date</p>
              <div
                className="flex h-10 items-center rounded-md border border-dashed border-input bg-muted/40 px-3 text-sm text-muted-foreground"
                data-testid="predicted-delivery-date"
              >
                {(form.watch("productionLines") ?? []).length > 0 && Number(form.watch("orderedQuantity")) > 0
                  ? "Calculation coming soon"
                  : "Select line(s) and enter ordered qty"}
              </div>
              <p className="text-xs text-muted-foreground">Will be predicted from the selected line(s) and order quantity.</p>
            </div>

        </div>


        {isLate && (
          <div className="rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/30 dark:border-red-800 p-4">
            <div className="flex items-center gap-2 mb-3 text-red-700 dark:text-red-400 font-semibold">
              <Clock className="w-4 h-4" />
              This order is overdue — please select a reason for late delivery
            </div>
            <FormField
              control={form.control}
              name="lateReason"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-red-700 dark:text-red-400">Reason for Late Delivery</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value || ""}>
                    <FormControl>
                      <SelectTrigger className="border-red-300 focus:ring-red-400 bg-white dark:bg-background" data-testid="select-late-reason">
                        <SelectValue placeholder="Select a reason..." />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {LATE_REASONS.map(r => (
                        <SelectItem key={r} value={r}>{r}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
        )}


        <FormField
          control={form.control}
          name="comments"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Comments</FormLabel>
              <FormControl>
                <Textarea placeholder="Any additional comments..." className="resize-none" {...field} value={field.value || ""} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <div className="flex justify-end pt-4">
          <Button type="submit" disabled={isPending} className="px-8 bg-primary hover:bg-primary/90 text-primary-foreground transition-colors">
            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {submitLabel}
          </Button>
        </div>
      </form>

      <AlertDialog open={showDateDialog} onOpenChange={setShowDateDialog}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <CalendarX className="w-5 h-5 text-amber-500" />
              No delivery date entered
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-muted-foreground pt-1">
              This order does not have an expected delivery date. Please choose one of the following options before saving.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2 pt-2">
            <Button
              variant="outline"
              onClick={handleDialogEnterDate}
              className="w-full sm:w-auto"
              data-testid="dialog-enter-date"
            >
              Enter a delivery date
            </Button>
            <Button
              onClick={handleDialogNoDate}
              className="w-full sm:w-auto bg-primary"
              data-testid="dialog-no-date"
            >
              No delivery date given
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Form>
  );
}
