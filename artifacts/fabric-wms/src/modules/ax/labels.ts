// Antex labels and delivery paper. One label for each unit or box; the barcode is the unique label number (AX-000123) and the QR code holds the same number.
// Sizes: 100x50 (default, setting labelSize), 100x150 and 50x25 on a label printer, or `sheet: true` for a sheet of them on plain A4.
// Two ways to print: "Browser print" (default: the page is sized with @page and the browser prints it) or "Zebra ZPL" (a .zpl text for a Zebra ZD230 through Zebra Browser Print or a shared printer).
import { code128Svg } from "@/lib/code128";
import { qrSvg } from "@/lib/qr";
import { openAndPrint } from "@/lib/orderForms";
import { PAGE_CSS, labelSheetCss, type PageProfile } from "@/lib/printKit";
import type { Unit } from "./types";

export type LabelSize = "100x50" | "100x150" | "50x25";
export const LABEL_SIZES: { key: LabelSize; name: string }[] = [{ key: "100x50", name: "100 x 50 mm" }, { key: "100x150", name: "100 x 150 mm" }, { key: "50x25", name: "50 x 25 mm" }];
export const asLabelSize = (s: unknown): LabelSize => (s === "100x150" || s === "50x25" ? s : "100x50");
const sizeName = (s: LabelSize) => LABEL_SIZES.find((x) => x.key === s)!.name;
export const LABEL_MM: Record<LabelSize, [number, number]> = { "100x50": [100, 50], "100x150": [100, 150], "50x25": [50, 25] };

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

// ---------------------------------------------------------------- how to print (per device)
export type PrintMode = "browser" | "zpl";
export const getPrintMode = (): PrintMode => { try { return localStorage.getItem("ax.printMode") === "zpl" ? "zpl" : "browser"; } catch { return "browser"; } };
export const setPrintMode = (m: PrintMode) => { try { localStorage.setItem("ax.printMode", m); } catch { /* ignore */ } };

/** A unit as printed: the customer's own code, box x of y and the pieces inside a box come with it when known. */
export type LabelUnit = Unit & { children?: Unit[]; customerCode?: string; boxNo?: number | null; boxOf?: number | null };

const COMPANY = "ANTEX";
const gpmText = (g?: number | null) => (g ? num(g, g < 10 ? 2 : 1) + " g/m" : "");
/** "3 pieces, 1 500 m" for each product in a box. */
export function boxContents(kids: Unit[]): { code: string; pieces: number; metres: number }[] {
  const m = new Map<string, { code: string; pieces: number; metres: number }>();
  for (const k of kids) { const r = m.get(k.productCode) || { code: k.productCode, pieces: 0, metres: 0 }; r.pieces++; r.metres += k.metres; m.set(k.productCode, r); }
  return [...m.values()];
}

function barSvg(text: string): string {
  try { return code128Svg(text, { module: 1, height: 40, quiet: 2 }).replace("<svg ", '<svg preserveAspectRatio="none" class="bc" '); } catch { return ""; /* label has a character Code 128 cannot hold */ }
}
function qr(text: string): string { try { return qrSvg(text, { level: "M", quiet: 1, className: "qr" }); } catch { return ""; } }

function oneLabel(u: LabelUnit, size: LabelSize): string {
  const bar = barSvg(u.label), code = qr(u.label);
  const box = u.kind === "box";
  const kids = u.children || [];
  const cust = u.customerCode ? " (" + u.customerCode + ")" : "";
  if (size === "50x25") return `<div class="lbl s"><div class="pn">${esc(u.productCode)}${esc(cust)}</div><div class="m">${box && u.boxNo ? "Box " + u.boxNo + "/" + (u.boxOf || u.boxNo) + " " : ""}${num(u.metres)} m</div>${bar}<div class="no">${esc(u.label)}</div></div>`;
  const contents = box ? boxContents(kids).map((c) => esc(c.code) + ": " + c.pieces + " piece" + (c.pieces === 1 ? "" : "s") + ", " + num(c.metres) + " m").join(" &middot; ") : "";
  const wt = [u.grossG !== null ? "Gross " + weightText(u.grossG) : "", u.tareG ? "Tare " + weightText(u.tareG) : "", u.netG !== null ? "Net " + weightText(u.netG) : "", !box && u.pieceWeightGpm ? "Piece " + gpmText(u.pieceWeightGpm) : ""].filter(Boolean);
  const pk = (box ? "Box: " : "") + u.packaging.replace(/_/g, " ");
  const boxLine = box ? `<div class="bx">Box ${u.boxNo || "?"} of ${u.boxOf || u.boxNo || "?"}</div>` : "";
  return `<div class="lbl ${size === "100x150" ? "t" : "w"}">
<div class="hd"><span class="lg">${COMPANY}</span><span class="dt">${dmy(u.packedAt)}${u.packer ? " &middot; " + esc(u.packer) : ""}${u.machine ? " &middot; " + esc(u.machine) : ""}</span></div>
<div class="pn">${esc(u.productName)}</div><div class="pc">${esc(u.productCode)}${esc(cust)}</div>
<div class="cu">${esc(u.customer)} &middot; ${esc(u.orderNo)}</div>
${boxLine}<div class="m">${num(u.metres)} m</div>
<div class="wt">${wt.map(esc).join(" &nbsp; ")}</div>
${contents ? `<div class="ct">${contents}</div>` : ""}
<div class="mi">${esc(pk)}</div>
<div class="bq"><div class="bw">${bar}<div class="no">${esc(u.label)}</div></div>${code}</div></div>`;
}

const CSS = ".lbl{font-family:Arial,sans-serif;color:#000;overflow:hidden;box-sizing:border-box;page-break-after:always;display:flex;flex-direction:column;justify-content:space-between}.lbl:last-child{page-break-after:auto}" +
  ".hd{display:flex;justify-content:space-between;align-items:baseline}.lg{font-weight:900;letter-spacing:.08em}.dt{color:#000}" +
  ".pn{font-weight:bold;line-height:1.1}.pc{font-family:'Courier New',monospace}.m{font-weight:bold;line-height:1}.bc{width:100%;display:block}.no{text-align:center;font-family:'Courier New',monospace;font-weight:bold}.bx{font-weight:bold}" +
  ".bq{display:flex;align-items:flex-end;gap:2mm}.bw{flex:1;min-width:0}.qr{flex:none;display:block}" +
  ".w{height:46mm}.w .lg{font-size:9pt}.w .dt{font-size:6.5pt}.w .pn{font-size:9.5pt;max-height:8mm;overflow:hidden}.w .pc{font-size:7pt}.w .cu{font-size:8pt}.w .bx{font-size:8.5pt}.w .m{font-size:16pt}.w .wt,.w .ct,.w .mi{font-size:6.5pt}.w .bc{height:7mm}.w .no{font-size:7pt}.w .qr{width:15mm;height:15mm}" +
  ".t{height:144mm}.t .lg{font-size:16pt}.t .dt{font-size:11pt}.t .pn{font-size:18pt}.t .pc{font-size:11pt}.t .cu{font-size:13pt}.t .bx{font-size:20pt}.t .m{font-size:46pt}.t .wt,.t .ct,.t .mi{font-size:12pt}.t .bc{height:24mm}.t .no{font-size:14pt}.t .qr{width:34mm;height:34mm}" +
  ".s{height:23mm}.s .pn{font-size:6pt}.s .m{font-size:11pt}.s .bc{height:9mm}.s .no{font-size:6pt}" +
  ".note{font:12px Arial;background:#fff3cd;border:1px solid #c9a100;padding:6px;margin-bottom:6px;page-break-after:avoid}@media print{.note{display:none}}";

/** The page css and html of a set of labels, as printed. Exported so the print layout can be checked in a frame without a printer. */
export function labelDocument(units: LabelUnit[], size: LabelSize, opts: { sheet?: boolean } = {}): { css: string; body: string; page: string } {
  const profile = ("label-" + size) as PageProfile & `label-${LabelSize}`;
  const page = opts.sheet ? labelSheetCss(profile as "label-100x50") : PAGE_CSS[profile];
  const note = `<div class="note"><b>Label size: ${sizeName(size)}.</b> Load ${sizeName(size)} stickers and set the printer paper size to match. ${opts.sheet ? "Printing on a sheet of A4." : ""}</div>`;
  const all = units.map((u) => oneLabel(u, size)).join("");
  return { page, css: page + CSS + (opts.sheet ? ".sheet .lbl{page-break-after:auto}" : ""), body: opts.sheet ? note + '<div class="sheet">' + all + "</div>" : note + all };
}

// ---------------------------------------------------------------- Zebra ZD230 (ZPL II, 203 dpi = 8 dots a millimetre)
const z = (s: unknown, max = 60) => String(s ?? "").replace(/[\^~\\]/g, " ").replace(/[\r\n]+/g, " ").slice(0, max); // ^ and ~ are ZPL commands
const DOTS = 8;
/** One label as ZPL: product, customer and order, metres, weights, barcode, QR, wordmark, date, packer and machine (a box: box x of y and what is inside). */
export function labelToZpl(u: LabelUnit, size: LabelSize = "100x50"): string {
  const [wmm, hmm] = LABEL_MM[size]; const W = wmm * DOTS, H = hmm * DOTS;
  const head = `^XA^CI28^PW${W}^LL${H}^LH0,0^MD10`;
  const bc = (x: number, y: number, h: number, mod = 2) => `^BY${mod},3,${h}^FO${x},${y}^BCN,${h},N,N,N^FD${z(u.label, 30)}^FS`;
  if (size === "50x25") return `${head}\n^FO10,8^A0N,26,26^FB${W - 20},1,0,L^FD${z(u.productCode, 24)}^FS\n^FO10,38^A0N,40,40^FD${u.boxNo ? "Box " + u.boxNo + "/" + (u.boxOf || u.boxNo) + " " : ""}${num(u.metres)} m^FS\n${bc(10, 90, 60, 1)}\n^FO10,160^A0N,24,24^FD${z(u.label, 30)}^FS\n^XZ`;
  const t = size === "100x150"; const k = t ? 2 : 1; const kids = u.children || [];
  const wt = [u.grossG !== null ? "Gross " + weightText(u.grossG) : "", u.tareG ? "Tare " + weightText(u.tareG) : "", u.netG !== null ? "Net " + weightText(u.netG) : "", u.kind !== "box" && u.pieceWeightGpm ? "Piece " + gpmText(u.pieceWeightGpm) : ""].filter(Boolean).join("   ");
  const cust = u.customerCode ? "  (" + u.customerCode + ")" : "";
  const box = u.kind === "box";
  const contents = box ? boxContents(kids).map((c) => c.code + ": " + c.pieces + " pc, " + num(c.metres) + " m").join("   ") : "";
  const y = (n: number) => n * k;
  const parts = [
    head,
    `^FO20,${y(10)}^A0N,${y(34)},${y(34)}^FD${COMPANY}^FS`,
    `^FO${W - 350},${y(14)}^A0N,${y(22)},${y(22)}^FB330,1,0,R^FD${z(dmy(u.packedAt) + (u.packer ? " " + u.packer : "") + (u.machine ? " " + u.machine : ""), 40)}^FS`,
    `^FO20,${y(52)}^A0N,${y(30)},${y(30)}^FB${W - 40},2,0,L^FD${z(u.productName, 80)}^FS`,
    `^FO20,${y(116)}^A0N,${y(24)},${y(24)}^FD${z(u.productCode + cust, 60)}^FS`,
    `^FO20,${y(144)}^A0N,${y(26)},${y(26)}^FD${z(u.customer + "  " + u.orderNo, 60)}^FS`,
    box ? `^FO20,${y(174)}^A0N,${y(28)},${y(28)}^FDBox ${u.boxNo || "?"} of ${u.boxOf || u.boxNo || "?"}^FS` : "",
    `^FO20,${y(box ? 204 : 182)}^A0N,${y(60)},${y(60)}^FD${num(u.metres)} m^FS`,
    `^FO20,${y(box ? 270 : 250)}^A0N,${y(22)},${y(22)}^FD${z(wt, 90)}^FS`,
    contents ? `^FO20,${y(296)}^A0N,${y(20)},${y(20)}^FB${W - 40},3,0,L^FD${z(contents, 160)}^FS` : "",
    bc(20, H - (t ? 300 : 100), t ? 160 : 60, t ? 3 : 2),
    `^FO20,${H - (t ? 130 : 36)}^A0N,${y(24)},${y(24)}^FD${z(u.label, 30)}^FS`,
    `^FO${W - (t ? 270 : 150)},${H - (t ? 300 : 120)}^BQN,2,${t ? 8 : 4}^FDQA,${z(u.label, 30)}^FS`,
    "^XZ",
  ];
  return parts.filter(Boolean).join("\n");
}
export const labelsToZpl = (units: LabelUnit[], size: LabelSize) => units.map((u) => labelToZpl(u, size)).join("\n");

/** Piece-weight run label: one for each run. The packer scans it and the weight check fills itself in. The QR holds `AXRUN|line|product|g per metre|tare g|tolerance %|metres per piece|packaging`. */
export type RunLabel = { lineId: number; productCode: string; productName: string; customer: string; orderNo: string; pieceWeightGpm: number; tareG: number; tolerancePct: number; metresPerPiece: number; packaging?: string };
export const runLabelPayload = (r: RunLabel) => ["AXRUN", r.lineId, r.productCode, r.pieceWeightGpm, r.tareG, r.tolerancePct, r.metresPerPiece, r.packaging || ""].join("|");
export function parseRunLabel(text: string): { lineId: number; productCode: string; pieceWeightGpm: number; tareG: number; tolerancePct: number; metresPerPiece: number; packaging: string } | null {
  const p = text.trim().split("|"); if (p[0] !== "AXRUN" || p.length < 7) return null;
  const r = { lineId: Number(p[1]), productCode: p[2], pieceWeightGpm: Number(p[3]), tareG: Number(p[4]) || 0, tolerancePct: Number(p[5]) || 0, metresPerPiece: Number(p[6]) || 0, packaging: p[7] || "" };
  return r.lineId > 0 && r.pieceWeightGpm > 0 ? r : null;
}
function runLabelHtml(r: RunLabel, size: LabelSize): string {
  const code = qr(runLabelPayload(r));
  return `<div class="lbl ${size === "100x150" ? "t" : size === "50x25" ? "s" : "w"}"><div class="hd"><span class="lg">RUN LABEL</span><span class="dt">${esc(r.orderNo)}</span></div>
<div class="pn">${esc(r.productCode)} ${esc(r.productName)}</div><div class="cu">${esc(r.customer)}</div>
<div class="m">${num(r.pieceWeightGpm, 2)} g/m</div><div class="wt">Tare ${num(r.tareG)} g &middot; tolerance +/- ${num(r.tolerancePct, 1)}% &middot; ${num(r.metresPerPiece)} m a piece</div>
<div class="bq"><div class="bw"><div class="no">Scan at packing to fill in the weight check</div></div>${code}</div></div>`;
}
export function runLabelToZpl(r: RunLabel, size: LabelSize = "100x50"): string {
  const [wmm, hmm] = LABEL_MM[size]; const W = wmm * DOTS, H = hmm * DOTS; const m = Math.round(H * 0.34);
  return `^XA^CI28^PW${W}^LL${H}^LH0,0\n^FO20,10^A0N,30,30^FDRUN LABEL  ${z(r.orderNo, 20)}^FS\n^FO20,50^A0N,28,28^FB${W - 40},2,0,L^FD${z(r.productCode + " " + r.productName, 70)}^FS\n^FO20,${m}^A0N,56,56^FD${num(r.pieceWeightGpm, 2)} g/m^FS\n^FO20,${m + 66}^A0N,24,24^FDTare ${num(r.tareG)} g   Tol +/-${num(r.tolerancePct, 1)}%   ${num(r.metresPerPiece)} m a piece^FS\n^FO${W - 170},${H - 170}^BQN,2,5^FDQA,${z(runLabelPayload(r), 120)}^FS\n^XZ`;
}

// ---------------------------------------------------------------- printing
function sizeOk(size: LabelSize): boolean {
  if (labelSizeConfirmed(size)) return true;
  if (!window.confirm("These labels print at " + sizeName(size) + ". Check that the stickers in the label printer are " + sizeName(size) + ", then press OK. This question is asked once on this device for this size.")) return false;
  confirmLabelSize(size); return true;
}
export function downloadZpl(zpl: string, name = "antex-labels.zpl") {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([zpl], { type: "text/plain" })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export async function copyZpl(zpl: string): Promise<boolean> { try { await navigator.clipboard.writeText(zpl); return true; } catch { return false; } }

/** Prints one label for each unit or box. Returns false when it did not print (pop-up blocked, or the person did not confirm the sticker size). In ZPL mode it downloads the .zpl and copies it. */
export function printUnitLabels(units: LabelUnit[], size: LabelSize = "100x50", opts: { sheet?: boolean } = {}): boolean {
  if (!units.length) return false;
  if (!sizeOk(size)) return false;
  if (getPrintMode() === "zpl") { const zpl = labelsToZpl(units, size); downloadZpl(zpl, "labels-" + units[0].label + ".zpl"); void copyZpl(zpl); return true; }
  const d = labelDocument(units, size, opts);
  return openAndPrint("Labels " + units.map((u) => u.label).join(" "), d.css, d.body);
}
export function printRunLabel(r: RunLabel, size: LabelSize = "100x50"): boolean {
  if (!sizeOk(size)) return false;
  if (getPrintMode() === "zpl") { const zpl = runLabelToZpl(r, size); downloadZpl(zpl, "run-label-" + r.orderNo + ".zpl"); void copyZpl(zpl); return true; }
  const profile = ("label-" + size) as "label-100x50";
  return openAndPrint("Run label " + r.orderNo, PAGE_CSS[profile] + CSS, runLabelHtml(r, size));
}

// ---------------------------------------------------------------- delivery note and packing list (A4)
export type DispatchLine = { lineNo: number; productCode: string; productName: string; customerCode?: string; orderedM: number; loadedM: number; earlierM: number; shortM: number; overM: number };
export type DispatchDoc = { no: string; customer: string; courier?: string; waybill?: string; note?: string; createdBy?: string; createdAt: string; units: LabelUnit[]; children?: Unit[];
  orderNo?: string; mode?: string; vehicle?: string; driver?: string; address?: string; signedBy?: string; signedAt?: string | null; signature?: string; signedCopyName?: string; lines?: DispatchLine[] };
const DOC_CSS = "body{font-family:Arial,sans-serif;font-size:11px;color:#000}h1{font-size:20px;margin:0}table{border-collapse:collapse;width:100%;margin-top:8px}th,td{border:1px solid #000;padding:3px 5px;text-align:left}th{background:#eee}td.n,th.n{text-align:right}.top{display:flex;justify-content:space-between;align-items:flex-start}.sig{display:flex;gap:24px;margin-top:40px}.sig div{flex:1;border-top:1px solid #000;padding-top:3px}.no{font-size:16px;font-weight:bold}.bc{height:11mm;width:50mm}.short{font-weight:bold}h2{font-size:13px;margin:12px 0 0}";

function docTotals(d: DispatchDoc) {
  const boxes = d.units.filter((u) => u.kind === "box").length;
  const pieces = d.units.filter((u) => u.kind === "unit").length + (d.children || []).length;
  const metres = d.units.reduce((s, u) => s + (u.metres || 0), 0);
  const weight = d.units.reduce((s, u) => s + (unitWeightG(u) || 0), 0);
  const estimated = d.units.some((u) => u.grossG === null);
  return { boxes, pieces, metres, weight, estimated };
}
const head = (d: DispatchDoc, title: string) => {
  const bar = barSvg(d.no);
  const how = d.mode === "collection" ? "Collection" : "Delivery";
  return `<div class="top"><div><h1>${title}</h1><div class="no">${esc(d.no)}</div></div><div style="text-align:right">${bar}<div>Date: ${dmy(d.createdAt)}</div></div></div>
<p><b>Customer:</b> ${esc(d.customer)}${d.orderNo ? " &nbsp; <b>Order:</b> " + esc(d.orderNo) : ""}<br>${d.mode ? "<b>" + how + "</b> &nbsp; " : ""}${d.address ? "<b>To:</b> " + esc(d.address) + " &nbsp; " : ""}${d.courier ? "<b>Courier:</b> " + esc(d.courier) + " &nbsp; " : ""}${d.vehicle ? "<b>Vehicle:</b> " + esc(d.vehicle) + " &nbsp; " : ""}${d.driver ? "<b>Driver:</b> " + esc(d.driver) + " &nbsp; " : ""}${d.waybill ? "<b>Waybill:</b> " + esc(d.waybill) : ""}${d.note ? "<br><b>Note:</b> " + esc(d.note) : ""}</p>`;
};
const sigs = (d: DispatchDoc) => d.signature ? `<div class="sig"><div>Packed by (name and signature)</div><div>Driver or courier</div><div><img src="${esc(d.signature)}" style="height:40px;display:block"> Received by ${esc(d.signedBy)}${d.signedAt ? ", " + dmy(d.signedAt) : ""}</div></div>` : `<div class="sig"><div>Packed by (name and signature)</div><div>Driver or courier</div><div>Received by (name, signature, date)</div></div>`;

export function printDeliveryNote(d: DispatchDoc): boolean {
  const kids = (id: number) => (d.children || []).filter((c) => c.parentId === id);
  const rows = d.units.map((u) => `<tr><td>${esc(u.label)}</td><td>${esc(u.productCode)}${u.customerCode ? " (" + esc(u.customerCode) + ")" : ""}<br>${esc(u.productName)}</td><td>${esc(u.orderNo)}</td><td>${u.kind === "box" ? "Box " + (u.boxNo ? u.boxNo + " of " + (u.boxOf || u.boxNo) + ", " : "of ") + kids(u.id).length : esc(u.packaging.replace(/_/g, " "))}</td><td class="n">${num(u.metres)}</td><td class="n">${weightText(unitWeightG(u))}</td></tr>`).join("");
  const t = docTotals(d);
  const lines = d.lines && d.lines.length ? `<h2>Order ${esc(d.orderNo)}: ordered, sent and still to come</h2><table><tr><th>Line</th><th>Product</th><th class="n">Ordered m</th><th class="n">Sent before m</th><th class="n">On this note m</th><th class="n">Still short m</th></tr>${d.lines.map((l) => `<tr><td>${l.lineNo}</td><td>${esc(l.productCode)}${l.customerCode ? " (" + esc(l.customerCode) + ")" : ""}<br>${esc(l.productName)}</td><td class="n">${num(l.orderedM)}</td><td class="n">${num(l.earlierM)}</td><td class="n">${num(l.loadedM)}</td><td class="n ${l.shortM > 0 ? "short" : ""}">${l.shortM > 0 ? num(l.shortM) + " short" : l.overM > 0 ? "+" + num(l.overM) + " over" : "complete"}</td></tr>`).join("")}</table>` : "";
  const body = head(d, "Delivery note") + lines + `<h2>What is on the load</h2><table><tr><th>Label</th><th>Product</th><th>Order</th><th>Packed as</th><th class="n">Metres</th><th class="n">Weight</th></tr>${rows}
<tr><th colspan="4">Total: ${t.boxes} boxes, ${t.pieces} pieces in all</th><th class="n">${num(t.metres)} m</th><th class="n">${weightText(t.weight)}${t.estimated ? " est." : ""}</th></tr></table>${sigs(d)}`;
  return openAndPrint("Delivery note " + d.no, PAGE_CSS.a4 + DOC_CSS, body);
}

/** Every spool inside every box, for checking the load. */
export function printPackingList(d: DispatchDoc): boolean {
  const row = (u: Unit, ind: boolean) => `<tr><td${ind ? ' style="padding-left:16px"' : ""}>${esc(u.label)}</td><td>${esc(u.productCode)}</td><td>${esc(u.orderNo)}</td><td>${esc(u.packaging.replace(/_/g, " "))}</td><td class="n">${num(u.metres)}</td><td class="n">${weightText(unitWeightG(u))}</td></tr>`;
  const rows = d.units.map((u) => row(u, false) + (d.children || []).filter((c) => c.parentId === u.id).map((c) => row(c, true)).join("")).join("");
  const body = head(d, "Packing list") + `<table><tr><th>Label</th><th>Product</th><th>Order</th><th>Packed as</th><th class="n">Metres</th><th class="n">Weight</th></tr>${rows}</table>${sigs(d)}`;
  return openAndPrint("Packing list " + d.no, PAGE_CSS.a4 + DOC_CSS, body);
}
