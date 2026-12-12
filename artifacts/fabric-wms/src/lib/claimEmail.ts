export type ClaimItem = {
  key: string;
  sort: number;
  kind: string;
  date: string;
  rollId: string;
  type: string;
  lot: string;
  metres: number;
  value: number;
  dn: string;
  po: string;
  orderNo: string;
  job: string;
  detail: string;
  photoPath: string;
  claimed: boolean;
};

export type ScoreLike = {
  supplier: string;
  deliveries?: number;
  totalRolls?: number;
  discRolls?: number;
  deliveryAccuracy?: number | null;
  qcScore?: number | null;
  shadingIssueMetres?: number;
  fabricFlawMetres?: number;
  totalMetresSupplied?: number;
  totalQualityMetres?: number;
  healthScore?: number | null;
};

export type Contact = { contact: string; email: string; whatsapp: string };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function n2(n: number): string {
  return (Math.round((n || 0) * 100) / 100).toLocaleString("en-GB", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export function longDate(d: Date = new Date()): string {
  return d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear();
}

// "10/2026" -> "October 2026"
export function monthLabel(m: string): string {
  const x = /^(\d{2})\/(\d{4})$/.exec(m || "");
  return x ? MONTHS[parseInt(x[1], 10) - 1] + " " + x[2] : "all time";
}

const KIND_LABEL: Record<string, string> = {
  "Fabric Flaw": "Fabric flaw",
  "Shading Issue": "Shading difference within the delivery",
  "Roll missing": "Roll missing from the delivery",
  "Short length": "Roll shorter than the packing list",
};

function uniq(list: string[]): string[] {
  return Array.from(new Set(list.filter((x) => x)));
}

function greeting(contactName: string): string {
  return "Good day" + (contactName.trim() ? " " + contactName.trim() : "") + ",";
}

export function buildClaimMessage(a: { supplier: string; contactName: string; items: ClaimItem[]; note: string; signature: string; photosAttached: boolean }): { subject: string; body: string } {
  const dns = uniq(a.items.map((i) => i.dn));
  const pos = uniq(a.items.map((i) => i.po));
  const subject = "Claim: " + a.supplier + (dns.length ? ", delivery note " + dns.join(", ") : "") + (pos.length ? ", PO " + pos.join(", ") : "");

  const lines: string[] = [];
  lines.push(greeting(a.contactName));
  lines.push("");
  lines.push("We are claiming on the following " + (a.items.length === 1 ? "issue" : "issues") + " from your deliveries to Demo Clothing Co.");
  lines.push("");
  a.items.forEach((i, k) => {
    lines.push((k + 1) + ". " + (KIND_LABEL[i.kind] || i.kind) + ": " + i.type + ", " + n2(i.metres) + " m");
    const roll = [i.rollId ? "Roll " + i.rollId : "", i.lot ? "dye lot " + i.lot : ""].filter((x) => x).join(", ");
    if (roll) lines.push("   " + roll);
    const ref = [i.dn ? "Delivery note " + i.dn : "", i.po ? "PO " + i.po : ""].filter((x) => x).join(", ");
    if (ref) lines.push("   " + ref);
    if (i.orderNo) lines.push("   Cut for our order " + i.orderNo);
    if (i.detail) lines.push("   " + i.detail);
  });
  lines.push("");
  lines.push("Total: " + a.items.length + (a.items.length === 1 ? " item, " : " items, ") + n2(a.items.reduce((s, i) => s + i.metres, 0)) + " m.");
  if (a.note.trim()) {
    lines.push("");
    lines.push(a.note.trim());
  }
  if (a.photosAttached) {
    lines.push("");
    lines.push("Photos are attached.");
  }
  lines.push("");
  lines.push("Please confirm that you have received this claim and let us know whether you will issue a credit note or replace the fabric.");
  lines.push("");
  lines.push("Regards");
  lines.push(a.signature.trim() || "Fabric Stores, Demo Clothing Co");
  lines.push(longDate());
  return { subject, body: lines.join("\n") };
}

export function buildMonthlyMessage(a: { supplier: string; contactName: string; score: ScoreLike; month: string; signature: string }): { subject: string; body: string } {
  const s = a.score;
  const period = monthLabel(a.month);
  const lines: string[] = [];
  lines.push(greeting(a.contactName));
  lines.push("");
  lines.push("Please find our supplier report for " + a.supplier + " (" + period + ").");
  lines.push("");
  if (s.deliveries !== undefined) lines.push("Deliveries received: " + s.deliveries);
  if (s.totalRolls !== undefined) lines.push("Rolls received: " + s.totalRolls);
  if (s.totalMetresSupplied !== undefined) lines.push("Metres supplied: " + n2(s.totalMetresSupplied) + " m");
  if (s.discRolls !== undefined && s.totalRolls) lines.push("Rolls with a length or count difference: " + s.discRolls + (s.deliveryAccuracy != null ? " (delivery accuracy " + s.deliveryAccuracy + "%)" : ""));
  if (s.qcScore != null) lines.push("Quality checks passed: " + s.qcScore + "%");
  if (s.fabricFlawMetres !== undefined || s.shadingIssueMetres !== undefined) {
    lines.push("Written off for fabric flaws: " + n2(s.fabricFlawMetres || 0) + " m");
    lines.push("Written off for shading differences: " + n2(s.shadingIssueMetres || 0) + " m");
  }
  lines.push("");
  lines.push("The full scorecard is attached as a PDF.");
  lines.push("");
  lines.push("Regards");
  lines.push(a.signature.trim() || "Fabric Stores, Demo Clothing Co");
  lines.push(longDate());
  return { subject: "BMA supplier report: " + a.supplier + ", " + period, body: lines.join("\n") };
}

export function mailtoUrl(to: string, cc: string, subject: string, body: string): string {
  const params: string[] = [];
  if (cc.trim()) params.push("cc=" + encodeURIComponent(cc.trim()));
  params.push("subject=" + encodeURIComponent(subject));
  params.push("body=" + encodeURIComponent(body.replace(/\n/g, "\r\n")));
  return "mailto:" + encodeURIComponent(to.trim()).replace(/%40/g, "@").replace(/%2C/g, ",") + "?" + params.join("&");
}

// South African numbers: 082 123 4567 becomes 27821234567
export function whatsappDigits(number: string): string {
  let d = String(number || "").replace(/[^0-9]/g, "");
  if (d.startsWith("0")) d = "27" + d.slice(1);
  return d;
}

export function whatsappUrl(number: string, text: string): string {
  return "https://wa.me/" + whatsappDigits(number) + "?text=" + encodeURIComponent(text);
}
