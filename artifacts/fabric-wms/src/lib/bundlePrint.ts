import { openAndPrint } from "@/lib/orderForms";
import { code128Svg } from "@/lib/code128";
import { qrSvg } from "@/lib/qr";
import { LOGO_URL } from "@/lib/brand";

// The paper that goes with a bundle run, printed in black and white on A4: the bundle tickets (eight to a page, with a barcode and a
// tear-off ON LINE and OFF LINE stub), the work bundle summary (every bundle in four columns) and the line finishing recon (what was
// cut, what is on the line, what has come off, perfects and rejects, size by size).
// Built from a clothing factory's own bundle sheets (this is part of the BMA demo, not of the shared app).

export type BundleRun = { id: number; code: string; style: string; cutSheet: string; customer: string; colour: string; orderNo: string; lineId?: string; bundleSize: number; sizes: { size: string; qty: number }[]; createdAt: string };
export type Bundle = { status?: string; splitOf?: number | null; reissued?: number; no: number; size: string; qty: number; onLine: string; offLine: string; perfects: number; rejects: number; reworks?: number; sorter: string; examiner: string; packer: string };

const esc = (s: unknown) => String(s === undefined || s === null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const no3 = (n: number) => String(n).padStart(3, "0");
const dmy = (iso: string) => (iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : "");

/** What is printed in the barcode of a ticket, and what the scan box understands: run code, a dash and the bundle number. */
export const bundleCode = (run: { code: string }, no: number) => run.code + "-" + no3(no);

/** The bundle number from what was scanned or typed: R12-045, 045 or 45. Empty when it is not a number. */
export function bundleNoFromScan(raw: string): number | null {
  const m = String(raw || "").trim().match(/(\d{1,5})\s*$/);
  return m ? parseInt(m[1], 10) : null;
}

/** The link a ticket's QR code holds: opens the bundle's page in the app (the phone's own camera app can follow it). */
export function bundleLink(run: { id: number }, no: number): string {
  const base = String((import.meta as any).env?.BASE_URL || "/").replace(/\/$/, "");
  return window.location.origin + base + "/robot/bundles/" + run.id + "?b=" + no;
}

/**
 * What a scan means: the barcode (R12-045), the QR link (.../robot/bundles/12?b=45), or a bundle number typed by hand (45).
 * runId is null for a typed number, which is taken to be in the run on screen.
 */
export function parseBundleScan(raw: string): { runId: number | null; no: number } | null {
  const s = String(raw || "").trim();
  let m = s.match(/\/bundles\/(\d+)\?(?:[^#]*&)?b=(\d{1,5})/);
  if (m) return { runId: parseInt(m[1], 10), no: parseInt(m[2], 10) };
  m = s.match(/^R(\d+)\s*-\s*(\d{1,5})$/i);
  if (m) return { runId: parseInt(m[1], 10), no: parseInt(m[2], 10) };
  if (/^\d{1,5}$/.test(s)) return { runId: null, no: parseInt(s, 10) };
  return null;
}

const BASE = `
@page { size: A4 portrait; margin: 10mm; }
* { box-sizing: border-box; }
body { font-family: Arial, Helvetica, sans-serif; font-size: 11px; color: #000; margin: 0; }
.pg { page-break-after: always; }
.pg:last-child { page-break-after: auto; }
.hd { display: flex; align-items: flex-end; justify-content: space-between; border-bottom: 2px solid #000; padding-bottom: 4px; margin-bottom: 8px; }
.hd h1 { font-size: 16px; margin: 0; }
.hd img { height: 24px; filter: grayscale(1); }
.hd .sub { font-size: 10px; text-align: right; }
table { border-collapse: collapse; width: 100%; }
th, td { border: 1px solid #000; padding: 3px 6px; text-align: left; }
th { background: #e8e8e8; font-size: 10px; text-transform: uppercase; }
td.n, th.n { text-align: right; }
`;

const logo = () => '<img src="' + esc(new URL(LOGO_URL, window.location.href).href) + '" onerror="this.style.display=\'none\'"/>';

// ---- Tickets -------------------------------------------------------------------------------------------------------------------
// Ten to a page, two across and five down, each a fixed 52.5 mm tall so a page is always full and no ticket is split across two pages.
// A4 portrait with a 10 mm margin leaves 190 x 277 mm: two 93 mm tickets and five 52.5 mm rows with 2 mm gaps.
const TICKET_CSS = BASE.replace("margin: 9mm", "margin: 10mm") + `
.grid { display: grid; grid-template-columns: 1fr 1fr; grid-auto-rows: 52.5mm; gap: 2mm 4mm; height: 277mm; align-content: start; }
.t { border: 1.5px solid #000; height: 52.5mm; overflow: hidden; display: flex; flex-direction: column; break-inside: avoid; }
.t .bc { display: flex; align-items: center; gap: 3mm; height: 13mm; padding: 0.8mm 2.5mm 0; flex: none; }
.t .bc .b { flex: 1; }
.t .bc .b svg { width: 100%; height: 10mm; display: block; }
.t .bc .q { width: 12mm; height: 12mm; }
.t .bc .q svg { width: 12mm; height: 12mm; display: block; }
.t table { flex: 1; table-layout: fixed; }
.t table th, .t table td { border: 0; border-bottom: 1px solid #999; padding: 0 3px; font-size: 9px; height: 4.6mm; line-height: 1; vertical-align: middle; overflow: hidden; white-space: nowrap; }
.t table th { background: none; width: 17%; text-align: right; text-transform: uppercase; font-size: 8px; font-weight: normal; }
.t table td { font-weight: bold; width: 33%; font-size: 10px; }
.t .on { background: #000; color: #fff; text-align: center; font-weight: bold; font-size: 9.5px; height: 4.6mm; line-height: 4.6mm; flex: none; }
.t .off { background: #bdbdbd; text-align: center; font-weight: bold; font-size: 9.5px; height: 4.6mm; line-height: 4.6mm; border-top: 1px dashed #000; flex: none; }
`;

export function printBundleTickets(run: BundleRun, bundles: Bundle[]): boolean {
  const row = (a: string, av: unknown, b: string, bv: unknown) => "<tr><th>" + esc(a) + "</th><td>" + esc(av) + "</td><th>" + esc(b) + "</th><td>" + esc(bv) + "</td></tr>";
  const ticket = (b: Bundle) =>
    '<div class="t"><div class="bc"><div class="b">' + code128Svg(bundleCode(run, b.no), { module: 2, height: 40, quiet: 4 }) + '</div><div class="q">' + qrSvg(bundleLink(run, b.no), { level: "L", quiet: 2 }) + "</div></div><table>" +
    row("Cut sheet", run.cutSheet, "Style no", run.style) + row("Bundle no", no3(b.no), "Colour", run.colour) + row("Size", b.size, "Quantity", b.qty) +
    row("Sorter", "", "Examiner", "") + row("Packer", "", "Perfects", "") + row("", "", "Rejects", "") +
    '</table><div class="on">ON LINE : BUNDLE ' + b.no + '</div><div class="off">OFF LINE : BUNDLE ' + b.no + "</div></div>";
  const pages: string[] = [];
  for (let i = 0; i < bundles.length; i += 10) pages.push('<div class="pg"><div class="grid">' + bundles.slice(i, i + 10).map(ticket).join("") + "</div></div>");
  return openAndPrint("Bundle tickets " + run.style, TICKET_CSS, pages.join(""));
}
// ---- Work bundle summary -------------------------------------------------------------------------------------------------------
const SUMMARY_CSS = BASE + `
.cols { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0; }
.cols table th, .cols table td { padding: 0 4px; font-size: 10px; height: 4.4mm; line-height: 1; }
.cols table { border-left: 0; }
td.b { font-weight: bold; }
`;

export function printBundleSummary(run: BundleRun, bundles: Bundle[]): boolean {
  const PER_COL = 56; // 56 rows of 4.4 mm and the heading fill one A4 page with a 10 mm margin: 224 bundles to a page
  const PER_PAGE = PER_COL * 4;
  const firstOfSize = new Set<number>();
  const seen = new Set<string>();
  for (const b of bundles) if (!seen.has(b.size)) { seen.add(b.size); firstOfSize.add(b.no); }
  const col = (list: Bundle[]) =>
    "<table><thead><tr><th>No</th><th>Unit</th><th>Size</th><th>OK</th></tr></thead><tbody>" +
    list.map((b) => "<tr><td class='b'>" + no3(b.no) + "</td><td>" + b.qty + "</td><td>" + (firstOfSize.has(b.no) ? esc(b.size) : "") + "</td><td></td></tr>").join("") + "</tbody></table>";
  const pages: string[] = [];
  for (let p = 0; p < bundles.length; p += PER_PAGE) {
    const slice = bundles.slice(p, p + PER_PAGE);
    const cols: string[] = [];
    for (let c = 0; c < 4; c++) { const part = slice.slice(c * PER_COL, (c + 1) * PER_COL); if (part.length) cols.push(col(part)); }
    pages.push('<div class="pg"><div class="hd"><h1>Work bundle summary</h1><div class="sub">Style ' + esc(run.style) + " · cut sheet " + esc(run.cutSheet) + "<br>" + esc(dmy(run.createdAt)) + "</div>" + logo() + '</div><div class="cols">' + cols.join("") + "</div></div>");
  }
  return openAndPrint("Work bundle summary " + run.style, SUMMARY_CSS, pages.join(""));
}

// ---- Line finishing recon ------------------------------------------------------------------------------------------------------
export type SizeRecon = { size: string; cut: number; bundles: number; onLine: number; offLine: number; perfects: number; rejects: number; rework: number };

/** Cut, on the line, off the line, perfects and rejects for each size (and in total), counted from the bundles. */
export function reconBySize(run: BundleRun, bundles: Bundle[]): { rows: SizeRecon[]; total: SizeRecon } {
  const rows: SizeRecon[] = run.sizes.map((s) => ({ size: s.size, cut: s.qty, bundles: 0, onLine: 0, offLine: 0, perfects: 0, rejects: 0, rework: 0 }));
  const by = new Map(rows.map((r) => [r.size, r] as [string, SizeRecon]));
  for (const b of bundles) {
    const r = by.get(b.size);
    if (!r) continue;
    r.bundles += 1;
    if (b.onLine) r.onLine += b.qty;
    if (b.offLine) { r.offLine += b.qty; r.perfects += b.perfects; r.rejects += b.rejects; r.rework += b.reworks || 0; }
  }
  const total = rows.reduce((a, r) => ({ ...a, cut: a.cut + r.cut, bundles: a.bundles + r.bundles, onLine: a.onLine + r.onLine, offLine: a.offLine + r.offLine, perfects: a.perfects + r.perfects, rejects: a.rejects + r.rejects, rework: a.rework + r.rework }), { size: "Total", cut: 0, bundles: 0, onLine: 0, offLine: 0, perfects: 0, rejects: 0, rework: 0 });
  return { rows, total };
}

export function printBundleRecon(run: BundleRun, bundles: Bundle[]): boolean {
  const { rows, total } = reconBySize(run, bundles);
  const line = (r: SizeRecon, bold = false) =>
    "<tr" + (bold ? " style='font-weight:bold;background:#f2f2f2'" : "") + "><td>" + esc(r.size) + "</td><td class='n'>" + r.cut + "</td><td class='n'>" + r.bundles + "</td><td class='n'>" + r.onLine + "</td><td class='n'>" + r.offLine + "</td><td class='n'>" + r.perfects + "</td><td class='n'>" + r.rework + "</td><td class='n'>" + r.rejects + "</td><td class='n'>" + (r.cut - r.offLine) + "</td></tr>";
  const kv = [["Style", run.style], ["Cut sheet", run.cutSheet], ["Quantity", total.cut], ["Customer", run.customer], ["Colour", run.colour], ["Bundle size", run.bundleSize], ["Order", run.orderNo], ["Printed", dmy(new Date().toISOString())]];
  const head = "<table style='margin-bottom:8px'>" + kv.reduce((acc, _v, i) => (i % 2 ? acc : acc + "<tr><th>" + esc(kv[i][0]) + "</th><td>" + esc(kv[i][1]) + "</td><th>" + esc(kv[i + 1][0]) + "</th><td>" + esc(kv[i + 1][1]) + "</td></tr>"), "") + "</table>";
  const body =
    '<div class="hd"><h1>Line finishing recon</h1>' + logo() + "</div>" + head +
    "<table><thead><tr><th>Size</th><th class='n'>Cut</th><th class='n'>Bundles</th><th class='n'>On line</th><th class='n'>Off line</th><th class='n'>Perfects</th><th class='n'>Rework (in perfects)</th><th class='n'>Rejects</th><th class='n'>Still to come off</th></tr></thead><tbody>" + rows.map((r) => line(r)).join("") + line(total, true) + "</tbody></table>" +
    "<p style='margin:10px 0 4px'>Rejects as a share of units off the line: <b>" + (total.offLine ? ((total.rejects / total.offLine) * 100).toFixed(1) + "%" : "-") + "</b></p>" +
    "<table style='margin-top:14px'><tr><th style='width:30%'>Examined by</th><td style='height:10mm'></td><th style='width:12%'>Date</th><td style='width:20%'></td></tr><tr><th>Checked by (team leader)</th><td style='height:10mm'></td><th>Date</th><td></td></tr></table>";
  return openAndPrint("Line finishing recon " + run.style, BASE, '<div class="pg">' + body + "</div>", { fit: true });
}
