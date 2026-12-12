// Antex labels and delivery paper. One label for each unit or box; the barcode is the unique label number (AX-000123).
// Sizes: 100x50 (default, setting labelSize), 100x150 and 50x25 on a label printer, or `sheet: true` for a sheet of them on plain A4.
import { code128Svg } from "@/lib/code128";
import { openAndPrint } from "@/lib/orderForms";
import { PAGE_CSS, labelSheetCss, type PageProfile } from "@/lib/printKit";
import type { Unit } from "./types";

export type LabelSize = "100x50" | "100x150" | "50x25";
export const LABEL_SIZES: { key: LabelSize; name: string }[] = [{ key: "100x50", name: "100 x 50 mm" }, { key: "100x150", name: "100 x 150 mm" }, { key: "50x25", name: "50 x 25 mm" }];
export const asLabelSize = (s: unknown): LabelSize => (s === "100x150" || s === "50x25" ? s : "100x50");
const sizeName = (s: LabelSize) => LABEL_SIZES.find((x) => x.key === s)!.name;

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const TZ = "Africa/Johannesburg";
const dmy = (s?: string | null) => (s ? new Date(s).toLocaleDateString("en-GB", { timeZone: TZ }) : "");
const num = (n: number, d = 0) => n.toLocaleString("en-ZA", { minimumFractionDigits: d, maximumFractionDigits: d });
/** 850 g or 2.35 kg. */
export const weightText = (g: number | null | undefined) => (g === null || g === undefined ? "" : g >= 1000 ? num(g / 1000, 2) + " kg" : num(g, 0) + " g");
/** What a unit weighs on the scale; when it was not weighed, net plus packaging (an estimate). */
export const unitWeightG = (u: Unit) => u.grossG ?? (u.netG !== null && u.netG !== undefined ? u.netG + (u.tareG || 0) : null);

// ---------------------------------------------------------------- the size confirmation (once for each device and size)
const okKey = (s: LabelSize) => "ax.labelSizeConfirmed." + s;
export const labelSizeConfirmed = (s: LabelSize) => { try { return localStorage.getItem(okKey(s)) === "1"; } catch { return false; } };
export const confirmLabelSize = (s: LabelSize) => { try { localStorage.setItem(okKey(s), "1"); } catch { /* private mode: it will ask again */ } };

export type LabelUnit = Unit & { children?: Unit[] };

function oneLabel(u: LabelUnit, size: LabelSize): string {
  let bar = "";
  try { bar = code128Svg(u.label, { module: 1, height: 40, quiet: 2 }).replace("<svg ", '<svg preserveAspectRatio="none" class="bc" '); } catch { /* label has a character Code 128 cannot hold */ }
  const box = u.kind === "box";
  const kids = u.children || [];
  const contents = box ? (kids.length ? kids.length + " pieces, " : "") + num(u.metres) + " m in the box" : "";
  const gross = u.grossG !== null ? "Gross " + weightText(u.grossG) : "";
  const net = u.netG !== null ? "Net " + weightText(u.netG) : "";
  const pk = (box ? "Box: " : "") + u.packaging.replace(/_/g, " ");
  if (size === "50x25") return `<div class="lbl s"><div class="pn">${esc(u.productCode)}</div><div class="m">${num(u.metres)} m</div>${bar}<div class="no">${esc(u.label)}</div></div>`;
  return `<div class="lbl ${size === "100x150" ? "t" : "w"}">
<div class="pn">${esc(u.productName)}</div><div class="pc">${esc(u.productCode)}</div>
<div class="cu">${esc(u.customer)} &middot; ${esc(u.orderNo)}</div>
<div class="m">${num(u.metres)} m</div>
<div class="wt">${[gross, net].filter(Boolean).map(esc).join(" &nbsp; ")}</div>
${contents ? `<div class="ct">${esc(contents)}</div>` : ""}
<div class="mi">${esc(pk)}${u.machine ? " &middot; " + esc(u.machine) : ""} &middot; ${dmy(u.packedAt)}${u.packer ? " &middot; " + esc(u.packer) : ""}</div>
${bar}<div class="no">${esc(u.label)}</div></div>`;
}

const CSS = ".lbl{font-family:Arial,sans-serif;color:#000;overflow:hidden;box-sizing:border-box;page-break-after:always;display:flex;flex-direction:column;justify-content:space-between}.lbl:last-child{page-break-after:auto}" +
  ".pn{font-weight:bold;line-height:1.1}.pc{font-family:'Courier New',monospace}.m{font-weight:bold;line-height:1}.bc{width:100%;display:block}.no{text-align:center;font-family:'Courier New',monospace;font-weight:bold}" +
  ".w{height:46mm}.w .pn{font-size:10.5pt;max-height:9mm;overflow:hidden}.w .pc{font-size:7pt}.w .cu{font-size:8.5pt}.w .m{font-size:20pt}.w .wt,.w .ct,.w .mi{font-size:7.5pt}.w .bc{height:9mm}.w .no{font-size:8pt}" +
  ".t{height:144mm}.t .pn{font-size:18pt}.t .pc{font-size:11pt}.t .cu{font-size:13pt}.t .m{font-size:46pt}.t .wt,.t .ct,.t .mi{font-size:12pt}.t .bc{height:24mm}.t .no{font-size:14pt}" +
  ".s{height:23mm}.s .pn{font-size:6pt}.s .m{font-size:11pt}.s .bc{height:9mm}.s .no{font-size:6pt}" +
  ".note{font:12px Arial;background:#fff3cd;border:1px solid #c9a100;padding:6px;margin-bottom:6px;page-break-after:avoid}@media print{.note{display:none}}";

/** Prints one label for each unit or box. Returns false when it did not print (pop-up blocked, or the person did not confirm the sticker size). */
export function printUnitLabels(units: LabelUnit[], size: LabelSize = "100x50", opts: { sheet?: boolean } = {}): boolean {
  if (!units.length) return false;
  if (!labelSizeConfirmed(size)) {
    if (!window.confirm("These labels print at " + sizeName(size) + ". Check that the stickers in the label printer are " + sizeName(size) + ", then press OK. This question is asked once on this device for this size.")) return false;
    confirmLabelSize(size);
  }
  const profile = ("label-" + size) as PageProfile & `label-${LabelSize}`;
  const page = opts.sheet ? labelSheetCss(profile as "label-100x50") : PAGE_CSS[profile];
  const note = `<div class="note"><b>Label size: ${sizeName(size)}.</b> Load ${sizeName(size)} stickers and set the printer paper size to match. ${opts.sheet ? "Printing on a sheet of A4." : ""}</div>`;
  const body = note + units.map((u) => oneLabel(u, size)).join("");
  return openAndPrint("Labels " + units.map((u) => u.label).join(" "), page + CSS + (opts.sheet ? ".sheet .lbl{page-break-after:auto}" : ""), opts.sheet ? note + '<div class="sheet">' + units.map((u) => oneLabel(u, size)).join("") + "</div>" : body);
}

// ---------------------------------------------------------------- delivery note and packing list (A4)
export type DispatchDoc = { no: string; customer: string; courier?: string; waybill?: string; note?: string; createdBy?: string; createdAt: string; units: Unit[]; children?: Unit[] };
const DOC_CSS = "body{font-family:Arial,sans-serif;font-size:11px;color:#000}h1{font-size:20px;margin:0}table{border-collapse:collapse;width:100%;margin-top:8px}th,td{border:1px solid #000;padding:3px 5px;text-align:left}th{background:#eee}td.n,th.n{text-align:right}.top{display:flex;justify-content:space-between;align-items:flex-start}.sig{display:flex;gap:24px;margin-top:40px}.sig div{flex:1;border-top:1px solid #000;padding-top:3px}.no{font-size:16px;font-weight:bold}.bc{height:11mm;width:50mm}";

function docTotals(d: DispatchDoc) {
  const boxes = d.units.filter((u) => u.kind === "box").length;
  const pieces = d.units.filter((u) => u.kind === "unit").length + (d.children || []).length;
  const metres = d.units.reduce((s, u) => s + (u.metres || 0), 0);
  const weight = d.units.reduce((s, u) => s + (unitWeightG(u) || 0), 0);
  const estimated = d.units.some((u) => u.grossG === null);
  return { boxes, pieces, metres, weight, estimated };
}
const head = (d: DispatchDoc, title: string) => {
  let bar = ""; try { bar = code128Svg(d.no, { module: 1, height: 40, quiet: 2 }).replace("<svg ", '<svg preserveAspectRatio="none" class="bc" '); } catch { /* ignore */ }
  return `<div class="top"><div><h1>${title}</h1><div class="no">${esc(d.no)}</div></div><div style="text-align:right">${bar}<div>Date: ${dmy(d.createdAt)}</div></div></div>
<p><b>Customer:</b> ${esc(d.customer)}<br>${d.courier ? "<b>Courier:</b> " + esc(d.courier) + " &nbsp; " : ""}${d.waybill ? "<b>Waybill:</b> " + esc(d.waybill) : ""}${d.note ? "<br><b>Note:</b> " + esc(d.note) : ""}</p>`;
};
const sigs = `<div class="sig"><div>Packed by (name and signature)</div><div>Driver or courier</div><div>Received by (name, signature, date)</div></div>`;

export function printDeliveryNote(d: DispatchDoc): boolean {
  const kids = (id: number) => (d.children || []).filter((c) => c.parentId === id);
  const rows = d.units.map((u) => `<tr><td>${esc(u.label)}</td><td>${esc(u.productCode)}<br>${esc(u.productName)}</td><td>${esc(u.orderNo)}</td><td>${u.kind === "box" ? "Box of " + kids(u.id).length : esc(u.packaging.replace(/_/g, " "))}</td><td class="n">${num(u.metres)}</td><td class="n">${weightText(unitWeightG(u))}</td></tr>`).join("");
  const t = docTotals(d);
  const body = head(d, "Delivery note") + `<table><tr><th>Label</th><th>Product</th><th>Order</th><th>Packed as</th><th class="n">Metres</th><th class="n">Weight</th></tr>${rows}
<tr><th colspan="4">Total: ${t.boxes} boxes, ${t.pieces} pieces in all</th><th class="n">${num(t.metres)} m</th><th class="n">${weightText(t.weight)}${t.estimated ? " est." : ""}</th></tr></table>${sigs}`;
  return openAndPrint("Delivery note " + d.no, PAGE_CSS.a4 + DOC_CSS, body);
}

/** Every spool inside every box, for checking the load. */
export function printPackingList(d: DispatchDoc): boolean {
  const row = (u: Unit, ind: boolean) => `<tr><td${ind ? ' style="padding-left:16px"' : ""}>${esc(u.label)}</td><td>${esc(u.productCode)}</td><td>${esc(u.orderNo)}</td><td>${esc(u.packaging.replace(/_/g, " "))}</td><td class="n">${num(u.metres)}</td><td class="n">${weightText(unitWeightG(u))}</td></tr>`;
  const rows = d.units.map((u) => row(u, false) + (d.children || []).filter((c) => c.parentId === u.id).map((c) => row(c, true)).join("")).join("");
  const body = head(d, "Packing list") + `<table><tr><th>Label</th><th>Product</th><th>Order</th><th>Packed as</th><th class="n">Metres</th><th class="n">Weight</th></tr>${rows}</table>${sigs}`;
  return openAndPrint("Packing list " + d.no, PAGE_CSS.a4 + DOC_CSS, body);
}
