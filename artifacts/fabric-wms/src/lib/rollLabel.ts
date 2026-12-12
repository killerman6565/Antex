// Roll labels for the heat transfer label printer: one label per roll with the Roll ID large enough to read across a rack,
// a QR code and a Code 128 barcode (both carry the Roll ID) so the app can scan the right roll in.
// Printed through the browser's print dialog at the label size, one label per page.
import { qrSvg } from "./qr";
import { code128Svg } from "./code128";

export type LabelRoll = {
  rollId: string;
  type?: string;
  cat?: string;
  colour?: string;
  colourCode?: string;
  supplier?: string;
  customer?: string;
  len?: number;
  remain?: number;
  width?: string | number;
  gsm?: string | number;
  shade?: string;
  storageLoc?: string;
  date?: string;
  po?: string;
  isRemnant?: boolean;
  sourceRoll?: string;
};

// w and h are one label. With perSheet, that many labels are printed one under the other on a single sticker of pageH, with a dashed cut line, so
// a roll's labels can be printed on one sticker and cut apart.
export type LabelSize = { id: string; name: string; w: number; h: number; perSheet?: number; pageH?: number };

export const LABEL_SIZES: LabelSize[] = [
  { id: "100x150", name: "100 x 150 mm (4 x 6 inch)", w: 100, h: 150 },
  { id: "100x100", name: "100 x 100 mm", w: 100, h: 100 },
  { id: "100x50", name: "100 x 50 mm", w: 100, h: 50 },
  { id: "sheet2", name: "2 labels on one 100 x 150 mm sticker (cut apart)", w: 100, h: 75, perSheet: 2, pageH: 150 },
  { id: "sheet3", name: "3 labels on one 100 x 150 mm sticker (cut apart)", w: 100, h: 50, perSheet: 3, pageH: 150 },
];

const SIZE_KEY = "argento-roll-label-size";

export function loadLabelSize(): LabelSize {
  try {
    const id = window.localStorage.getItem(SIZE_KEY);
    const hit = LABEL_SIZES.find((s) => s.id === id);
    if (hit) return hit;
  } catch {
    /* storage can be blocked */
  }
  return LABEL_SIZES[0];
}

export function saveLabelSize(id: string): void {
  try {
    window.localStorage.setItem(SIZE_KEY, id);
  } catch {
    /* storage can be blocked */
  }
}

/** The link in the QR code. A phone or iPad camera opens it straight onto Issue / Return with the roll loaded; the app's own scanner reads the Roll ID out of it. */
export function rollScanUrl(rollId: string): string {
  const base = String((import.meta as any).env?.BASE_URL || "/").replace(/\/$/, "");
  return window.location.origin + base + "/issue?rollId=" + encodeURIComponent(rollId) + "&scan=1";
}

const esc = (s: unknown) =>
  String(s === undefined || s === null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const metres = (v: unknown) => {
  const n = Number(v);
  return isFinite(n) ? (Math.round(n * 10) / 10).toFixed(1) : "-";
};

const dmy = (s?: string) => {
  const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[3] + "/" + m[2] + "/" + m[1] : String(s || "");
};

const CSS = (s: LabelSize) => `
  @page { size: ${s.w}mm ${s.perSheet ? s.pageH : s.h}mm; margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #fff; color: #000; font-family: Arial, Helvetica, sans-serif; }
  .lb { width: ${s.w}mm; height: ${s.h}mm; padding: 3mm; overflow: hidden; page-break-after: always; break-after: page; display: flex; flex-direction: column; gap: 1.5mm; position: relative; }
  .lb:last-child { page-break-after: auto; break-after: auto; }
  .sheet { width: ${s.w}mm; height: ${(s.pageH || s.h) - 0.5}mm; page-break-after: always; break-after: page; overflow: hidden; }
  .sheet:last-child { page-break-after: auto; break-after: auto; }
  .sheet .lb { page-break-after: auto; break-after: auto; }
  .sheet .lb + .lb { border-top: .3mm dashed #000; }
  .qr svg { width: 100%; height: 100%; }
  .lb.cp { padding: 2mm; gap: 0; justify-content: space-between; }
  .cr1 { display: flex; justify-content: space-between; align-items: center; gap: 2mm; flex: none; }
  .cm { font-weight: 900; line-height: 1; white-space: nowrap; }
  .cr2 { display: flex; gap: 2.5mm; align-items: stretch; flex: none; }
  .ct { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: space-between; overflow: hidden; }
  .ct div { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.15; }
  .cbar { flex: none; }
  .cbar svg { width: 100%; height: 100%; display: block; }
  .tag { background: #000; color: #fff; padding: 0 1.2mm; font-weight: 900; }
  .top { display: flex; justify-content: space-between; align-items: center; background: #000; color: #fff; padding: 1mm 2.5mm; font-weight: 800; letter-spacing: .4mm; font-size: 4.2mm; }
  .rem { background: #000; color: #fff; text-align: center; font-weight: 900; font-size: 5.5mm; letter-spacing: 1mm; padding: .8mm 0; }
  .id { font-family: "Courier New", monospace; font-weight: 900; white-space: nowrap; line-height: 1; text-align: center; }
  .mid { display: flex; gap: 3mm; align-items: center; }
  .qr svg { display: block; }
  .met { flex: 1; text-align: center; border: .6mm solid #000; padding: 1.5mm; }
  .met .k { font-size: 3.2mm; font-weight: 700; text-transform: uppercase; }
  .met .v { font-size: 11mm; font-weight: 900; line-height: 1.05; }
  .met .s { font-size: 3.2mm; }
  .type { font-weight: 900; line-height: 1.1; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .lot { font-weight: 700; display: flex; gap: 2mm; align-items: center; }
  .shade { border: .6mm solid #000; padding: 0 2mm; font-weight: 900; white-space: nowrap; }
  .top, .rem, .id, .mid, .type, .lot, .grid, .from { flex-shrink: 0; }
  .from { font-size: 3.4mm; font-weight: 700; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: .6mm 3mm; font-size: 3.2mm; }
  .grid b { font-weight: 800; }
  .bar { text-align: center; margin-top: auto; min-height: 0; }
  .bar svg { width: 100%; display: block; }
  .idtxt { font-family: "Courier New", monospace; font-weight: 800; font-size: 3.6mm; letter-spacing: .3mm; }
  .foot { font-size: 2.8mm; text-align: center; }
  .wide { flex-direction: row; gap: 3mm; align-items: stretch; }
  .wide .left { display: flex; flex-direction: column; justify-content: center; }
  .wide .right { flex: 1; display: flex; flex-direction: column; gap: 1mm; min-width: 0; justify-content: center; }
  .wide .id { text-align: left; }
`;

function oneLabel(r: LabelRoll, s: LabelSize): string {
  const id = String(r.rollId || "");
  const tall = s.h >= 120;
  const compact = s.h < 100;
  const cat = r.isRemnant ? "REMNANT" : String(r.cat || "STOCK").toUpperCase();
  const qr = qrSvg(rollScanUrl(id), { level: "M", quiet: 2 });
  const bar = code128Svg(id, { module: 2, height: 60, quiet: 8 });
  const idMm = (width: number, max: number) => Math.max(5, Math.min(max, Math.floor((width / (Math.max(id.length, 6) * 0.68)) * 10) / 10));
  const lot = esc(r.colour || "-") + (r.colourCode ? " (" + esc(r.colourCode) + ")" : "");
  const shade = r.shade ? '<span class="shade">SHADE ' + esc(r.shade) + "</span>" : "";
  const remnantBar = r.isRemnant ? '<div class="rem">REMNANT' + (r.sourceRoll ? ' <span style="font-size:3.2mm;letter-spacing:0">from ' + esc(r.sourceRoll) + "</span>" : "") + "</div>" : "";
  const from = "";
  const bin = r.storageLoc ? esc(r.storageLoc) : "-";

  if (compact) {
    // Small and 2-up / 3-up labels: Roll ID and metres on top, QR beside the key facts, Code 128 barcode across the bottom. Same on every size, scaled by height.
    const t = s.h < 60;
    const q = t ? 23 : 32;
    const f = t ? 3.2 : 3.8;
    const lines =
      '<div style="font-size:' + (t ? 3.8 : 4.8) + 'mm;font-weight:900">' + esc(r.type || "-") + "</div>" +
      '<div style="font-size:' + f + 'mm;font-weight:700">Dye lot ' + lot + (r.shade ? " | Shade " + esc(r.shade) : "") + "</div>" +
      '<div style="font-size:' + f + 'mm"><b>' + metres(r.len) + " m</b> received" + (t ? "" : " | " + esc(r.width || "-") + " wide | " + esc(r.gsm || "-") + " gsm") + "</div>" +
      '<div style="font-size:' + f + 'mm"><b>Bin ' + bin + "</b>" + (r.supplier ? " | " + esc(r.supplier) : "") + "</div>" +
      (r.isRemnant ? '<div style="font-size:' + f + 'mm"><span class="tag">REMNANT</span>' + (r.sourceRoll ? " from " + esc(r.sourceRoll) : "") + "</div>" : "");
    return (
      '<div class="lb cp">' +
      '<div class="cr1"><div class="id" style="font-size:' + idMm(s.w - 4 - (t ? 30 : 36), t ? 9 : 11) + 'mm">' + esc(id) + "</div>" +
      '<div class="cm" style="font-size:' + (t ? 6.5 : 8.5) + 'mm">' + metres(r.remain) + '<span style="font-size:.55em"> m</span></div></div>' +
      '<div class="cr2"><div class="qr" style="flex:none;width:' + q + "mm;height:" + q + 'mm">' + qr + '</div><div class="ct">' + lines + "</div></div>" +
      '<div class="cbar" style="height:' + (t ? 9 : 12) + 'mm">' + bar + "</div>" +
      "</div>"
    );
  }

  const qrMm = tall ? 40 : 27;
  const grid =
    '<div class="grid">' +
    "<div><b>Width</b> " + esc(r.width || "-") + "</div>" +
    "<div><b>GSM</b> " + esc(r.gsm || "-") + "</div>" +
    "<div><b>Supplier</b> " + esc(r.supplier || "-") + "</div>" +
    "<div><b>PO / DN</b> " + esc(r.po || "-") + "</div>" +
    "<div><b>In</b> " + esc(dmy(r.date) || "-") + "</div>" +
    '<div><b>Bin ' + bin + "</b></div>" +
    "</div>";
  const gridSmall =
    '<div class="grid">' +
    "<div><b>In</b> " + esc(dmy(r.date) || "-") + "</div>" +
    '<div><b>Bin ' + bin + "</b></div>" +
    "<div><b>Width</b> " + esc(r.width || "-") + " <b>GSM</b> " + esc(r.gsm || "-") + "</div>" +
    "<div>" + esc(r.supplier || "") + "</div>" +
    "</div>";

  return (
    '<div class="lb">' +
    '<div class="top"><span>BMA</span><span>' + esc(cat) + "</span></div>" +
    remnantBar +
    '<div class="id" style="font-size:' + idMm(s.w - 8, tall ? 14 : 9) + 'mm">' + esc(id) + "</div>" +
    '<div class="mid">' +
    '<div class="qr" style="width:' + qrMm + "mm;height:" + qrMm + 'mm">' + qr + "</div>" +
    '<div class="met"><div class="k">Metres on roll</div><div class="v" style="font-size:' + (tall ? 11 : 9) + 'mm">' + metres(r.remain) + '<span style="font-size:.5em"> m</span></div><div class="s">received ' + metres(r.len) + " m</div></div>" +
    "</div>" +
    '<div class="type" style="font-size:' + (tall ? 6.5 : 4.4) + 'mm">' + esc(r.type || "-") + "</div>" +
    '<div class="lot" style="font-size:' + (tall ? 5 : 3.8) + 'mm">Dye lot ' + lot + " " + shade + "</div>" +
    from +
    (tall ? grid : gridSmall) +
    '<div class="bar"><div style="height:' + (tall ? 16 : 9) + 'mm">' + bar.replace("<svg ", '<svg style="height:100%" ') + '</div><div class="idtxt">' + esc(id) + "</div></div>" +
    (tall ? '<div class="foot">Scan to issue or return in BMA Stores</div>' : "") +
    "</div>"
  );
}

/** Packs different rolls onto each sheet in order: 1, 2, 3 on sheet one, 4, 5, 6 on sheet two. The last sheet may be part filled. */
export function packSheets<T>(items: T[], perSheet: number): T[][] {
  const n = Math.max(1, perSheet || 1);
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += n) out.push(items.slice(i, i + n));
  return out;
}

export function labelsDocument(rolls: LabelRoll[], size: LabelSize): string {
  return (
    "<!doctype html><html><head><meta charset='utf-8'><title>Roll labels</title><style>" + CSS(size) + "</style></head><body>" +
    (size.perSheet
      ? packSheets(rolls, size.perSheet).map((g) => '<div class="sheet">' + g.map((r) => oneLabel(r, size)).join("") + "</div>").join("")
      : rolls.map((r) => oneLabel(r, size)).join("")) +
    "</body></html>"
  );
}

/** Opens the labels in a print window. Returns false if the browser blocked the window. */
export function printLabels(rolls: LabelRoll[], size: LabelSize): boolean {
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.open();
  w.document.write(labelsDocument(rolls, size));
  w.document.close();
  w.focus();
  setTimeout(() => {
    try {
      w.print();
    } catch {
      /* the user can print from the window */
    }
  }, 400);
  return true;
}

