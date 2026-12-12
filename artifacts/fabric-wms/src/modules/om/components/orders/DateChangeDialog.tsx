import { useEffect, useState } from "react";
import { format, parseISO } from "date-fns";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { DATE_CHANGE_REASONS, INTERNAL_DATE_REASONS, type DateCause } from "@/modules/om/hooks/use-date-changes";

const show = (s: string) => {
  if (!s) return "no date";
  try {
    return format(parseISO(s), "d MMM yyyy");
  } catch {
    return s;
  }
};

// Asked whenever the required delivery date of an existing order is changed.
// With allowDateEdit the dialog also lets the user pick the new date (used by the Change delivery date button).
export function DateChangeDialog(props: {
  open: boolean;
  orderNo: string;
  oldDate: string;
  newDate: string;
  allowDateEdit?: boolean;
  onCancel: () => void;
  onConfirm: (reason: string, notes: string, newDate: string, cause: DateCause) => void;
}) {
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [cause, setCause] = useState<DateCause | "">("");
  const [date, setDate] = useState(props.newDate);
  useEffect(() => {
    if (props.open) {
      setReason("");
      setNotes("");
      setCause("");
      setDate(props.newDate);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open]);
  const pickReason = (r: string) => {
    setReason(r);
    // Suggest who caused it from the reason; "Other" leaves the choice to the user.
    if (/^other/i.test(r)) setCause("");
    else setCause(INTERNAL_DATE_REASONS.includes(r) ? "internal" : "customer");
  };
  const needsNotes = /^other/i.test(reason);
  const changed = !!date && date !== props.oldDate;
  const ok = !!reason && !!cause && (!needsNotes || !!notes.trim()) && (props.allowDateEdit ? changed : true);
  return (
    <Dialog open={props.open} onOpenChange={(o) => !o && props.onCancel()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{props.allowDateEdit ? "Change delivery date: " : "Delivery date changed: "}{props.orderNo}</DialogTitle>
          <DialogDescription>
            {props.allowDateEdit
              ? "Current date: " + show(props.oldDate) + ". Choose the new date and say why, so the order keeps a record of every move."
              : show(props.oldDate) + " to " + show(props.newDate) + ". Say why, so the order keeps a record of every move."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {props.allowDateEdit && (
            <label className="block text-sm font-medium">
              New delivery date
              <input type="date" className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={date} onChange={(e) => setDate(e.target.value)} data-testid="input-new-delivery-date" />
            </label>
          )}
          <label className="block text-sm font-medium">
            Reason
            <select className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={reason} onChange={(e) => pickReason(e.target.value)} data-testid="select-date-change-reason">
              <option value="">Choose a reason...</option>
              {DATE_CHANGE_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </label>
          <fieldset className="space-y-1 text-sm">
            <legend className="font-medium">Who caused the move?</legend>
            <label className="flex items-start gap-2">
              <input type="radio" name="date-cause" className="mt-1" checked={cause === "customer"} onChange={() => setCause("customer")} data-testid="radio-cause-customer" />
              <span>The customer. OTIF uses the new date{props.allowDateEdit && date ? " (" + show(date) + ")" : ""}.</span>
            </label>
            <label className="flex items-start gap-2">
              <input type="radio" name="date-cause" className="mt-1" checked={cause === "internal"} onChange={() => setCause("internal")} data-testid="radio-cause-internal" />
              <span>Us, an internal issue. OTIF keeps the date the customer agreed to ({show(props.oldDate)}).</span>
            </label>
          </fieldset>
          <label className="block text-sm font-medium">
            Notes {needsNotes ? <span className="text-red-600">(required)</span> : <span className="font-normal text-muted-foreground">(optional)</span>}
            <Textarea className="mt-1 resize-none" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} data-testid="input-date-change-notes" />
          </label>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" onClick={props.onCancel}>Cancel</Button>
            <Button disabled={!ok} onClick={() => cause && props.onConfirm(reason, notes.trim(), date, cause)} data-testid="button-confirm-date-change">Save change</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
