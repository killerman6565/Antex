import { useState } from "react";
import { Mail, X } from "lucide-react";

export type CapacityRow = {
  id: string;
  customer: string;
  garment: string;
  units: number;
  incomingUnits: number;
  yieldM: number;
  dates: string[];
};

function parseDate(s: string): Date | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s || "");
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  const t = Date.parse(s || "");
  return isNaN(t) ? null : new Date(t);
}

function longDate(d: Date): string {
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

function approx(n: number): string {
  const v = Math.max(0, Math.floor(n));
  const r = v >= 1000 ? Math.round(v / 100) * 100 : v >= 100 ? Math.round(v / 50) * 50 : Math.round(v / 10) * 10;
  return r.toLocaleString("en-GB");
}

function dateText(dates: string[]): string {
  const ds = dates.map(parseDate).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime());
  if (!ds.length) return "";
  const first = longDate(ds[0]);
  const last = longDate(ds[ds.length - 1]);
  return first === last ? "on " + first : "between " + first + " and " + last;
}

export function buildCapacityEmail(row: CapacityRow, contact: string, sender: string): { subject: string; body: string } {
  const garment = row.garment.replace(/\s*\(assumed\)\s*/i, "").trim();
  const when = dateText(row.dates);
  const lines: string[] = [];
  lines.push("Good day" + (contact.trim() ? " " + contact.trim() : "") + ",");
  lines.push("");
  lines.push("I hope this finds you well. I wanted to give you an early view of our cutting capacity for " + garment + ", so that you can plan ahead with confidence.");
  lines.push("");
  if (row.units > 0) {
    lines.push("Based on the fabric we hold today, we can cut approximately " + approx(row.units) + " units of " + garment + " without waiting for any further deliveries.");
  } else {
    lines.push("At present we do not hold enough fabric to start a new " + garment + " run, so any new order would depend on the delivery below.");
  }
  if (row.incomingUnits > 0) {
    lines.push("");
    lines.push(
      "We also have a delivery of the fabric for this garment on its way, " +
        (when ? "expected " + when : "with the delivery date still to be confirmed with our supplier") +
        ". Once it has been received and checked into stores, we would be able to add approximately " + approx(row.incomingUnits) +
        " units, taking our total capacity to approximately " + approx(row.units + row.incomingUnits) + " units."
    );
  }
  lines.push("");
  lines.push("Please treat these figures as indicative. They are based on the fabric on hand and the expected delivery, before fabric that is reserved for confirmed orders, and delivery dates depend on our supplier.");
  lines.push("");
  lines.push("If you would like to place an order or reserve capacity, please send me the quantity and the delivery date you have in mind. I will confirm what we can commit to with our production team and come back to you promptly.");
  lines.push("");
  lines.push("Kind regards,");
  lines.push(sender.trim() || "[Your name]");
  lines.push("Demo Clothing Co");
  return { subject: "Cut capacity update: " + garment, body: lines.join("\n") };
}

export function CapacityEmailButton({ rows }: { rows: CapacityRow[] }) {
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState("");
  const [contact, setContact] = useState("");
  const [sender, setSender] = useState("");
  const [edited, setEdited] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const usable = rows.filter((r) => r.yieldM > 0);
  const row = usable.find((r) => r.id === sel) || null;
  const mail = row ? buildCapacityEmail(row, contact, sender) : null;
  const text = edited !== null ? edited : mail ? mail.body : "";

  function pick(id: string) {
    setSel(id);
    setEdited(null);
    setCopied(false);
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="h-8 rounded-md border px-3 text-xs font-medium hover:bg-muted inline-flex items-center gap-2">
        <Mail className="h-4 w-4" /> Email capacity to customer
      </button>
      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setOpen(false)}>
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-lg bg-background p-5 shadow-lg space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-lg font-semibold">Capacity email</div>
                <p className="text-xs text-muted-foreground">Choose a garment. The email states what we can cut now and, if fabric is on its way, when it arrives. You can edit the text before sending.</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="text-muted-foreground hover:text-foreground"><X className="h-5 w-5" /></button>
            </div>
            <select className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={sel} onChange={(e) => pick(e.target.value)}>
              <option value="">Choose a customer and garment</option>
              {usable.map((r) => (
                <option key={r.id} value={r.id}>{r.customer}: {r.garment.replace(/\s*\(assumed\)\s*/i, "")}</option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input className="h-9 rounded-md border border-input bg-background px-2 text-sm" placeholder="Customer contact first name (optional)" value={contact} onChange={(e) => { setContact(e.target.value); setEdited(null); }} />
              <input className="h-9 rounded-md border border-input bg-background px-2 text-sm" placeholder="Your name" value={sender} onChange={(e) => { setSender(e.target.value); setEdited(null); }} />
            </div>
            {row && mail ? (
              <>
                <div className="text-sm"><span className="text-muted-foreground">Subject: </span>{mail.subject}</div>
                <textarea className="w-full min-h-[300px] rounded-md border border-input bg-background p-3 text-sm" value={text} onChange={(e) => setEdited(e.target.value)} />
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="h-9 rounded-md bg-primary text-primary-foreground px-4 text-sm font-medium"
                    onClick={() => { window.location.href = "mailto:?subject=" + encodeURIComponent(mail.subject) + "&body=" + encodeURIComponent(text); }}>
                    Open in my email
                  </button>
                  <button type="button" className="h-9 rounded-md border px-4 text-sm hover:bg-muted"
                    onClick={() => { try { navigator.clipboard.writeText("Subject: " + mail.subject + "\n\n" + text); setCopied(true); } catch (e) { /* ignore */ } }}>
                    {copied ? "Copied" : "Copy text"}
                  </button>
                  {edited !== null ? (<button type="button" className="h-9 rounded-md border px-4 text-sm hover:bg-muted" onClick={() => setEdited(null)}>Reset text</button>) : null}
                </div>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Garments with no yield set in Settings are not listed.</p>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
