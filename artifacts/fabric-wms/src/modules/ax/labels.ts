import { antexLogoSvg } from "./brand/logo";
// Antex labels and delivery paper. One label for each unit or box; the barcode is the unique label number (AX-000123) and the QR code holds the same number.
// Sizes: 100x150 (default, setting labelSize), 100x50 and 50x25 on a label printer, or `sheet: true` for a sheet of them on plain A4.
// Two ways to print: "Browser print" (default: the page is sized with @page and the browser prints it) or "Zebra ZPL" (a .zpl text for a Zebra ZD230 through Zebra Browser Print or a shared printer).
import { code128Svg } from "@/lib/code128";
import { qrSvg } from "@/lib/qr";
import { openAndPrint } from "@/lib/orderForms";
import { PAGE_CSS, labelSheetCss, type PageProfile } from "@/lib/printKit";
import type { Unit } from "./types";
import { qtyOf } from "./qty";
import { runLabelPayload, parseRunLabel, type RunLabel } from "./runLabel";
export { qtyOf, runLabelPayload, parseRunLabel, type RunLabel };

export type LabelSize = "100x50" | "100x150" | "50x25";
export const LABEL_SIZES: { key: LabelSize; name: string }[] = [{ key: "100x150", name: "100 x 150 mm" }, { key: "100x50", name: "100 x 50 mm" }, { key: "50x25", name: "50 x 25 mm" }];
export const asLabelSize = (s: unknown): LabelSize => (s === "100x50" || s === "50x25" ? s : "100x150");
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
export function boxContents(kids: Unit[]): { code: string; pieces: number; metres: number; pieceLenCm?: number | null }[] {
  const m = new Map<string, { code: string; pieces: number; metres: number; pieceLenCm?: number | null }>();
  for (const k of kids) { const r = m.get(k.productCode) || { code: k.productCode, pieces: 0, metres: 0, pieceLenCm: k.pieceLenCm }; r.pieces++; r.metres += k.metres; m.set(k.productCode, r); }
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
  if (size === "50x25") return `<div class="lbl s"><div class="pn">${esc(u.productCode)}${esc(cust)}</div><div class="m">${box && u.boxNo ? "Box " + u.boxNo + "/" + (u.boxOf || u.boxNo) + " " : ""}${qtyOf(u)}</div>${bar}<div class="no">${esc(u.label)}</div></div>`;
  const contents = box ? boxContents(kids).map((c) => esc(c.code) + ": " + c.pieces + (c.pieceLenCm ? " pack" : " piece") + (c.pieces === 1 ? "" : "s") + ", " + qtyOf(c)).join(" &middot; ") : "";
  const wt = [u.grossG !== null ? "Gross " + weightText(u.grossG) : "", u.tareG ? "Tare " + weightText(u.tareG) : "", u.netG !== null ? "Net " + weightText(u.netG) : "", !box && u.pieceWeightGpm ? "Piece " + gpmText(u.pieceWeightGpm) : ""].filter(Boolean);
  const pk = (box ? "Box: " : "") + u.packaging.replace(/_/g, " ");
  const boxLine = box ? `<div class="bx">Box ${u.boxNo || "?"} of ${u.boxOf || u.boxNo || "?"}</div>` : "";
  return `<div class="lbl ${size === "100x150" ? "t" : "w"}">
<div class="hd"><span class="lg">${antexLogoSvg("1.5em")}</span><span class="dt">${dmy(u.packedAt)}${u.packer ? " &middot; " + esc(u.packer) : ""}${u.machine ? " &middot; " + esc(u.machine) : ""}</span></div>
<div class="pn">${esc(u.productName)}</div><div class="pc">${esc(u.productCode)}${esc(cust)}</div>
<div class="cu">${esc(u.customer)} &middot; ${esc(u.orderNo)}</div>
${boxLine}<div class="m">${qtyOf(u)}</div>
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
  ".s{height:23mm}.s .pn{font-size:6pt}.s .m{font-size:11pt}.s .bc{height:9mm}.s .no{font-size:6pt}.s .qr{width:13mm;height:13mm}.s .wt{font-size:5.5pt}.s .bq{align-items:center}" +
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
/** QR size in dots: version 1 to 10 at error level M (the same level the printed label uses) from the number of bytes, times the printer magnification. */
const qrDots = (text: string, mag: number) => { const cap = [0, 14, 26, 42, 62, 84, 106, 122, 152, 180, 213]; let v = 1; while (v < 10 && cap[v] < new TextEncoder().encode(text).length) v++; return (17 + 4 * v) * mag; };
/** Code 128 width in dots, worst case (subset B, a symbol is 11 modules, start, check and stop included). */
const bcDots = (text: string, mod: number) => (11 * (text.length + 2) + 13) * mod;
/** One text field in a flow: it reserves lines x height and moves the cursor down, so fields cannot overlap, and ^FB cuts what does not fit instead of running past the edge. */
function flow(W: number) {
  let y = 0;
  return {
    at: (n: number) => { y = n; }, get y() { return y; },
    text: (x: number, h: number, lines: number, text: string, w: number, align = "L", gap = 4) => { const f = `^FO${x},${y}^A0N,${h},${h}^FB${Math.max(40, Math.min(w, W - x))},${lines},0,${align}^FD${z(text, 200)}^FS`; y += h * lines + gap; return f; },
  };
}
/** One label as ZPL: product, customer and order, metres, weights, barcode, QR, wordmark, date, packer and machine (a box: box x of y and what is inside).
 *  Fields are laid out top down with a fixed number of lines each (^FB cuts a long name), the barcode, its number and the QR are anchored to the bottom, and
 *  the box contents take only the room that is left between the two. */
export function labelToZpl(u: LabelUnit, size: LabelSize = "100x150"): string {
  const [wmm, hmm] = LABEL_MM[size]; const W = wmm * DOTS, H = hmm * DOTS;
  const head = `^XA^CI28^PW${W}^LL${H}^LH0,0^MD10`;
  const bar = (mod: number, x: number, y: number, h: number) => `^BY${mod},3,${h}^FO${x},${y}^BCN,${h},N,N,N^FD${z(u.label, 30)}^FS`;
  const box = u.kind === "box";
  const boxTxt = u.boxNo ? "Box " + u.boxNo + "/" + (u.boxOf || u.boxNo) + " " : "";
  if (size === "50x25") { // barcode module 2 dots (0.25 mm): one dot is too fine for most scanners
    const f = flow(W); f.at(8);
    return [head, f.text(10, 26, 1, u.productCode, W - 20, "L", 4), f.text(10, 40, 1, (box ? boxTxt : "") + qtyOf(u), W - 20, "L", 8), bar(2, 10, 96, 56), `^FO10,160^A0N,24,24^FB${W - 20},1,0,L^FD${z(u.label, 30)}^FS`, "^XZ"].join("\n");
  }
  const t = size === "100x150"; const k = t ? 2 : 1; const m = 20; const fw = W - 2 * m; const kids = u.children || [];
  const qrMag = t ? 8 : 4; const qd = qrDots(u.label, qrMag); const qx = W - m - qd, qy = H - m - qd; const qw = qx - m - 12; // text that reaches the QR's rows stops left of it
  const numY = H - m - 24 * k - (t ? 10 : 0), bh = t ? 160 : 52, barY = numY - 6 - bh;
  const wt = [u.grossG !== null ? "Gross " + weightText(u.grossG) : "", u.tareG ? "Tare " + weightText(u.tareG) : "", u.netG !== null ? "Net " + weightText(u.netG) : "", !box && u.pieceWeightGpm ? "Piece " + gpmText(u.pieceWeightGpm) : ""].filter(Boolean).join("   ");
  const cust = u.customerCode ? "  (" + u.customerCode + ")" : "";
  const contents = box ? boxContents(kids).map((c) => c.code + ": " + c.pieces + (c.pieceLenCm ? " packs, " : " pc, ") + qtyOf(c)).join("   ") : "";
  const f = flow(W); f.at(10 * k);
  const parts = [
    head,
    f.text(m, 34 * k, 1, COMPANY, t ? 220 : 330, "L", 0),
  ];
  // the date, packer and machine sit on the wordmark's row, right-aligned
  parts.push(`^FO${t ? 240 : W - 350},${14 * k}^A0N,${22 * k},${22 * k}^FB${t ? W - 260 : 330},${t ? 2 : 1},0,R^FD${z(dmy(u.packedAt) + (u.packer ? " " + u.packer : "") + (u.machine ? " " + u.machine : ""), 40)}^FS`);
  f.at(t ? 122 : 52);
  const fits = (h: number, lines: number) => f.y + h * lines > qy - 4 ? qw : fw; // a field whose rows reach the QR is narrowed
  parts.push(f.text(m, 30 * k, box && !t ? 1 : 2, u.productName, fits(30 * k, box && !t ? 1 : 2)));
  parts.push(f.text(m, 24 * k, 1, u.productCode + cust, fw));
  parts.push(f.text(m, 26 * k, t ? 2 : 1, u.orderNo + "  " + u.customer, fw));
  if (box) parts.push(f.text(m, 28 * k, 1, "Box " + (u.boxNo || "?") + " of " + (u.boxOf || u.boxNo || "?"), fw));
  parts.push(f.text(m, 60 * k, 1, qtyOf(u), fw, "L", 6));
  parts.push(f.text(m, 22 * k, t ? 2 : 1, wt, fits(22 * k, t ? 2 : 1)));
  if (contents) { const room = Math.floor((barY - 4 - f.y) / (20 * k)); if (room > 0) parts.push(f.text(m, 20 * k, Math.min(room, t ? 5 : 2), contents, qy < f.y + 20 * k ? qw : fw)); }
  parts.push(bar(t ? 3 : 2, m, barY, bh), `^FO${m},${numY}^A0N,${24 * k},${24 * k}^FB${bcDots(u.label, t ? 3 : 2)},1,0,L^FD${z(u.label, 30)}^FS`, `^FO${qx},${qy}^BQN,2,${qrMag}^FDMA,${z(u.label, 30)}^FS`, "^XZ");
  return parts.join("\n");
}
export const labelsToZpl = (units: LabelUnit[], size: LabelSize) => units.map((u) => labelToZpl(u, size)).join("\n");

function runLabelHtml(r: RunLabel, size: LabelSize): string {
  const code = qr(runLabelPayload(r));
  // 50 x 25 mm: no room for the long form, so the order and code, the weight, the tolerance line and a QR of 13 mm
  if (size === "50x25") return `<div class="lbl s"><div class="pn">RUN ${esc(r.jobNo || r.orderNo)} ${esc(r.productCode)}</div><div class="m">${num(r.pieceWeightGpm, 2)} g/m</div><div class="bq"><div class="bw"><div class="wt">Tare ${num(r.tareG)} g &middot; +/- ${num(r.tolerancePct, 1)}% &middot; ${num(r.metresPerPiece)} m</div></div>${code}</div></div>`;
  return `<div class="lbl ${size === "100x150" ? "t" : "w"}"><div class="hd"><span class="lg">RUN LABEL</span><span class="dt">${esc(r.orderNo)}</span></div>
<div class="pn">${esc(r.productCode)} ${esc(r.productName)}</div><div class="cu">${esc([r.jobNo, r.machine, r.customer].filter(Boolean).join(" · "))}</div>
<div class="m">${num(r.pieceWeightGpm, 2)} g/m</div><div class="wt">Tare ${num(r.tareG)} g &middot; tolerance +/- ${num(r.tolerancePct, 1)}% &middot; ${num(r.metresPerPiece)} m a piece</div>
<div class="bq"><div class="bw"><div class="no">Scan at packing to fill in the weight check</div></div>${code}</div></div>`;
}
export function runLabelToZpl(r: RunLabel, size: LabelSize = "100x150"): string {
  const [wmm, hmm] = LABEL_MM[size]; const W = wmm * DOTS, H = hmm * DOTS; const k = size === "100x150" ? 2 : 1; const small = size === "50x25"; const m = small ? 10 : 20;
  const payload = z(runLabelPayload(r), 160); const mag = small ? 3 : size === "100x150" ? 8 : 5; const qd = qrDots(payload, mag); const qx = W - m - qd, qy = small ? 8 : H - m - qd; const tw = qx - m - 10; // the text stops left of the QR
  const f = flow(W); f.at(small ? 8 : 10 * k);
  const parts = [`^XA^CI28^PW${W}^LL${H}^LH0,0`];
  parts.push(f.text(m, (small ? 22 : 30) * k, 1, "RUN  " + [r.jobNo, r.machine, r.orderNo].filter(Boolean).join("  "), tw));
  parts.push(f.text(m, (small ? 22 : 28) * k, small ? 2 : 2, small ? r.productCode : r.productCode + " " + r.productName, tw));
  parts.push(f.text(m, (small ? 40 : 56) * k, 1, num(r.pieceWeightGpm, 2) + " g/m", tw, "L", 6));
  parts.push(f.text(m, (small ? 20 : 24) * k, small ? 3 : 2, "Tare " + num(r.tareG) + " g   Tol +/-" + num(r.tolerancePct, 1) + "%   " + num(r.metresPerPiece) + " m a piece", tw));
  parts.push(`^FO${qx},${qy}^BQN,2,${mag}^FDMA,${payload}^FS`, "^XZ");
  return parts.join("\n");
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
export function printUnitLabels(units: LabelUnit[], size: LabelSize = "100x150", opts: { sheet?: boolean } = {}): boolean {
  if (!units.length) return false;
  if (!sizeOk(size)) return false;
  if (getPrintMode() === "zpl") { const zpl = labelsToZpl(units, size); downloadZpl(zpl, "labels-" + units[0].label + ".zpl"); void copyZpl(zpl); return true; }
  const d = labelDocument(units, size, opts);
  return openAndPrint("Labels " + units.map((u) => u.label).join(" "), d.css, d.body);
}
export function printRunLabel(r: RunLabel, size: LabelSize = "100x150"): boolean {
  if (!sizeOk(size)) return false;
  if (getPrintMode() === "zpl") { const zpl = runLabelToZpl(r, size); downloadZpl(zpl, "run-label-" + r.orderNo + ".zpl"); void copyZpl(zpl); return true; }
  const profile = ("label-" + size) as "label-100x50";
  return openAndPrint("Run label " + r.orderNo, PAGE_CSS[profile] + CSS, runLabelHtml(r, size));
}

// ---------------------------------------------------------------- machine labels: scanning one with a phone or tablet camera opens that machine
export type MachineLabel = { code: string; name: string; dept: string };
export const machineUrl = (m: MachineLabel, origin: string) => origin + "/tablet/" + encodeURIComponent(m.dept) + "?machine=" + encodeURIComponent(m.code);
export function printMachineLabels(machines: MachineLabel[], size: LabelSize = "100x150", origin = window.location.origin): boolean {
  if (!machines.length || !sizeOk(size)) return false;
  if (getPrintMode() === "zpl") {
    const [wmm, hmm] = LABEL_MM[size]; const W = wmm * DOTS, H = hmm * DOTS;
    const zpl = machines.map((m) => { const url = z(machineUrl(m, origin), 200); const mag = size === "50x25" ? 3 : size === "100x150" ? 8 : 5; const qd = qrDots(url, mag);
      return `^XA^CI28^PW${W}^LL${H}^LH0,0\n^FO10,${size === "50x25" ? 10 : 30}^A0N,${size === "100x150" ? 90 : 50},${size === "100x150" ? 90 : 50}^FD${z(m.code, 20)}^FS\n^FO${Math.max(10, W - qd - 20)},${Math.max(10, H - qd - 20)}^BQN,2,${mag}^FDMA,${url}^FS\n^XZ`; }).join("\n");
    downloadZpl(zpl, "machine-labels.zpl"); void copyZpl(zpl); return true;
  }
  const profile = ("label-" + size) as "label-100x50"; const cls = size === "100x150" ? "t" : size === "50x25" ? "s" : "w";
  const body = machines.map((m) => `<div class="lbl ${cls}"><div class="m">${esc(m.code)}</div><div class="pn">${esc(m.name)}</div><div class="bq"><div class="bw"><div class="wt">Scan to open this machine</div></div>${qr(machineUrl(m, origin))}</div></div>`).join("");
  return openAndPrint("Machine labels", PAGE_CSS[profile] + CSS, body);
}

// ---------------------------------------------------------------- delivery note and packing list (A4)
export type DispatchLine = { lineNo: number; productCode: string; productName: string; customerCode?: string; pieceLenCm?: number | null; orderedM: number; loadedM: number; earlierM: number; shortM: number; overM: number; closedShort?: boolean };
export type NoteLine = { id?: number; productCode: string; productName: string; qty: number; unit: string; pieceLenCm?: number | null; orderNo: string | null };
export type DispatchDoc = { kind?: string; theirRef?: string; leftOn?: string | null; noteLines?: NoteLine[]; no: string; customer: string; courier?: string; waybill?: string; note?: string; createdBy?: string; createdAt: string; units: LabelUnit[]; children?: Unit[];
  orderNo?: string; mode?: string; vehicle?: string; driver?: string; address?: string; signedBy?: string; signedAt?: string | null; signature?: string; signedCopyName?: string; lines?: DispatchLine[]; cancelledAt?: string | null; cancelReason?: string; cancelledBy?: string };
const DOC_CSS = "body{font-family:Arial,sans-serif;font-size:11px;color:#000}h1{font-size:20px;margin:0}table{border-collapse:collapse;width:100%;margin-top:8px}th,td{border:1px solid #000;padding:3px 5px;text-align:left}th{background:#eee}td.n,th.n{text-align:right}.top{display:flex;justify-content:space-between;align-items:flex-start}.sig{display:flex;gap:24px;margin-top:40px}.sig div{flex:1;border-top:1px solid #000;padding-top:3px}.no{font-size:16px;font-weight:bold}.bc{height:11mm;width:50mm}.short{font-weight:bold}h2{font-size:13px;margin:12px 0 0}";

function docTotals(d: DispatchDoc) {
  const boxes = d.units.filter((u) => u.kind === "box").length;
  const pieces = d.units.filter((u) => u.kind === "unit").length + (d.children || []).length;
  const metres = d.units.reduce((s, u) => s + (u.pieceLenCm ? 0 : u.metres || 0), 0);
  const byPiece = d.units.reduce((s, u) => s + (u.pieceLenCm ? Math.round(((u.metres || 0) * 100) / u.pieceLenCm) : 0), 0);
  const weight = d.units.reduce((s, u) => s + (unitWeightG(u) || 0), 0);
  const estimated = d.units.some((u) => u.grossG === null);
  return { boxes, pieces, metres, byPiece, weight, estimated };
}
const head = (d: DispatchDoc, title: string) => {
  const bar = barSvg(d.no);
  const how = d.mode === "collection" ? "Collection" : "Delivery";
  const toWhom = d.kind === "transfer" ? "To stock place:" : "Customer:";
  return `<div class="top"><div>${antexLogoSvg("11mm")}<h1>${title}</h1><div class="no">${esc(d.no)}</div></div><div style="text-align:right">${bar}<div>Date: ${dmy(d.createdAt)}</div></div></div>
<p><b>${toWhom}</b> ${esc(d.customer)}${d.orderNo ? " &nbsp; <b>Order:</b> " + esc(d.orderNo) : ""}<br>${d.mode ? "<b>" + how + "</b> &nbsp; " : ""}${d.address ? "<b>To:</b> " + esc(d.address) + " &nbsp; " : ""}${d.courier ? "<b>Courier:</b> " + esc(d.courier) + " &nbsp; " : ""}${d.vehicle ? "<b>Vehicle:</b> " + esc(d.vehicle) + " &nbsp; " : ""}${d.driver ? "<b>Driver:</b> " + esc(d.driver) + " &nbsp; " : ""}${d.waybill ? "<b>Waybill:</b> " + esc(d.waybill) : ""}${d.note ? "<br><b>Note:</b> " + esc(d.note) : ""}</p>`;
};
const sigs = (d: DispatchDoc) => d.signature ? `<div class="sig"><div>Packed by (name and signature)</div><div>Driver or courier</div><div><img src="${esc(d.signature)}" style="height:40px;display:block"> Received by ${esc(d.signedBy)}${d.signedAt ? ", " + dmy(d.signedAt) : ""}</div></div>` : `<div class="sig"><div>Packed by (name and signature)</div><div>Driver or courier</div><div>Received by (name, signature, date)</div></div>`;

/** The office's own copy of a note typed from the agent's paper. */
function printAgent(d: DispatchDoc): boolean {
  const rows = (d.noteLines || []).map((l) => `<tr><td>${esc(l.productCode)}<br>${esc(l.productName)}</td><td>${esc(l.orderNo || "")}</td><td class="n">${l.pieceLenCm ? qtyOf({ metres: l.qty, pieceLenCm: l.pieceLenCm }) : num(l.qty) + " " + esc(l.unit)}</td></tr>`).join("");
  const body = head(d, "Agent despatch note (internal)") + `<p><b>Their note:</b> ${esc(d.theirRef || "")} &nbsp; <b>Left on:</b> ${dmy(d.leftOn || d.createdAt)}</p><table><tr><th>Product</th><th>Order</th><th class="n">Quantity</th></tr>${rows}</table>`;
  return openAndPrint("Agent note " + d.no, PAGE_CSS.a4 + DOC_CSS, body);
}

export function printDeliveryNote(d: DispatchDoc): boolean {
  if (d.kind === "agent") return printAgent(d);
  const kids = (id: number) => (d.children || []).filter((c) => c.parentId === id);
  const rows = d.units.map((u) => `<tr><td>${esc(u.label)}</td><td>${esc(u.productCode)}${u.customerCode ? " (" + esc(u.customerCode) + ")" : ""}<br>${esc(u.productName)}</td><td>${esc(u.orderNo)}</td><td>${u.kind === "box" ? "Box " + (u.boxNo ? u.boxNo + " of " + (u.boxOf || u.boxNo) + ", " : "of ") + kids(u.id).length : esc(u.packaging.replace(/_/g, " "))}</td><td class="n">${u.pieceLenCm ? qtyOf(u) : num(u.metres)}</td><td class="n">${weightText(unitWeightG(u))}</td></tr>`).join("");
  const t = docTotals(d);
  const lines = d.lines && d.lines.length ? `<h2>Order ${esc(d.orderNo)}: ordered, sent and still to come</h2><table><tr><th>Line</th><th>Product</th><th class="n">Ordered</th><th class="n">Sent before</th><th class="n">On this note</th><th class="n">Still short</th></tr>${d.lines.map((l) => { const q = (m: number) => qtyOf({ metres: m, pieceLenCm: l.pieceLenCm }); return `<tr><td>${l.lineNo}</td><td>${esc(l.productCode)}${l.customerCode ? " (" + esc(l.customerCode) + ")" : ""}<br>${esc(l.productName)}</td><td class="n">${q(l.orderedM)}</td><td class="n">${q(l.earlierM)}</td><td class="n">${q(l.loadedM)}</td><td class="n ${l.shortM > 0 ? "short" : ""}">${l.shortM > 0 ? q(l.shortM) + (l.closedShort ? " will not be sent" : " short") : l.overM > 0 ? "+" + q(l.overM) + " over" : "complete"}</td></tr>`; }).join("")}</table>` : "";
  const title = d.kind === "transfer" ? "Transfer note" : "Delivery note";
  const body = head(d, title) + lines + `<h2>What is on the load</h2><table><tr><th>Label</th><th>Product</th><th>Order</th><th>Packed as</th><th class="n">Metres or pieces</th><th class="n">Weight</th></tr>${rows}
<tr><th colspan="4">Total: ${t.boxes} boxes, ${t.pieces} pieces in all</th><th class="n">${[t.metres ? num(t.metres) + " m" : "", t.byPiece ? num(t.byPiece) + " pieces" : ""].filter(Boolean).join(" and ")}</th><th class="n">${weightText(t.weight)}${t.estimated ? " est." : ""}</th></tr></table>${sigs(d)}`;
  return openAndPrint(title + " " + d.no, PAGE_CSS.a4 + DOC_CSS, body);
}

/** Every spool inside every box, for checking the load. */
export function printPackingList(d: DispatchDoc): boolean {
  const row = (u: Unit, ind: boolean) => `<tr><td${ind ? ' style="padding-left:16px"' : ""}>${esc(u.label)}</td><td>${esc(u.productCode)}</td><td>${esc(u.orderNo)}</td><td>${esc(u.packaging.replace(/_/g, " "))}</td><td class="n">${u.pieceLenCm ? qtyOf(u) : num(u.metres)}</td><td class="n">${weightText(unitWeightG(u))}</td></tr>`;
  const rows = d.units.map((u) => row(u, false) + (d.children || []).filter((c) => c.parentId === u.id).map((c) => row(c, true)).join("")).join("");
  const body = head(d, "Packing list") + `<table><tr><th>Label</th><th>Product</th><th>Order</th><th>Packed as</th><th class="n">Metres or pieces</th><th class="n">Weight</th></tr>${rows}</table>${sigs(d)}`;
  return openAndPrint("Packing list " + d.no, PAGE_CSS.a4 + DOC_CSS, body);
}

/** A blank sheet for the agent to count on: what is expected there is not shown, so the count is their own. */
export function printCountSheet(place: string, rows: { productCode: string; productName: string; unit: string; pieceLenCm?: number | null }[]): boolean {
  const lines = rows.map((r) => `<tr><td>${esc(r.productCode)}</td><td>${esc(r.productName)}</td><td>${esc(r.pieceLenCm ? "pieces" : r.unit)}</td><td style="width:40mm">&nbsp;</td></tr>`).join("");
  const blanks = Array.from({ length: 8 }, () => `<tr><td>&nbsp;</td><td></td><td></td><td></td></tr>`).join("");
  const body = `<div class="top"><div>${antexLogoSvg("11mm")}<h1>Stock count: ${esc(place)}</h1></div><div>Date counted: ______________<br>Counted by: ______________</div></div>
<table><tr><th>Product code</th><th>Product</th><th>Unit</th><th>Counted</th></tr>${lines}${blanks}</table>`;
  return openAndPrint("Count sheet " + place, PAGE_CSS.a4 + DOC_CSS, body);
}
