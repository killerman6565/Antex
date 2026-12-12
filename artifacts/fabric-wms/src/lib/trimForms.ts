import { openAndPrint } from "@/lib/orderForms";
import { code128Svg } from "@/lib/code128";
import { qrSvg } from "@/lib/qr";
import { BRAND_NAME, LOGO_URL } from "@/lib/brand";

// Paper for the trims store: the lot label (Code 128 and QR, the same printer path as roll labels), the trim card (a bin card per item), and the requisition and issue note.
const esc = (s: unknown) => String(s === undefined || s === null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const dmy = (s?: string | null) => { const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : String(s || ""); };
const qty = (n: number) => n.toLocaleString("en-ZA", { maximumFractionDigits: 3 });
const logo = () => '<img class="logo" src="' + esc(new URL(LOGO_URL, window.location.href).href) + '" onerror="this.style.display=\'none\'"/>';
const bars = (t: string) => { try { return code128Svg(t); } catch { return ""; } };
const qr = (t: string) => { try { return qrSvg(t); } catch { return ""; } };

const BASE = "*{box-sizing:border-box}body{font:11px/1.35 Arial,Helvetica,sans-serif;color:#000;margin:0}table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #000;padding:3px 5px;text-align:left}th{background:#eee;font-size:9px;text-transform:uppercase}td.n,th.n{text-align:right}.logo{height:26px}h1{font-size:16px;margin:2px 0}.k{font-size:9px;text-transform:uppercase;color:#444}.v{font-weight:600;border-bottom:1px solid #999;min-height:14px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:6px 18px;margin:8px 0}.sig{display:grid;grid-template-columns:1fr 1fr 1fr;gap:18px;margin-top:26px}.sig div{border-top:1px solid #000;padding-top:3px;font-size:10px}";

// Two labels across and four down on an A4 sheet (94 mm each: two of 98 mm plus the gaps were wider than the 194 mm the printer can print, which pushed the second label off the page).
// On a label printer, pass sheet "label-100x150" or "label-100x50" to print one label per label.
export function printTrimLabels(lots: any[], sheet: "a4" | "label-100x150" | "label-100x50" = "a4"): boolean {
  const labelPage = sheet === "label-100x150" ? "@page{size:100mm 150mm;margin:3mm}" : sheet === "label-100x50" ? "@page{size:100mm 50mm;margin:2mm}" : "";
  const css = (labelPage || "@page{size:A4 portrait;margin:8mm}") + (labelPage ? ".lab{page-break-after:always}" : "") + BASE + ".lab{display:inline-block;width:94mm;height:60mm;border:1px solid #000;margin:0 1mm 2mm 0;padding:3mm;vertical-align:top;overflow:hidden}.lab h2{font-size:14px;margin:0 0 2px}.row{display:flex;justify-content:space-between;gap:6px}.big{font-size:22px;font-weight:700}.qr svg{width:20mm;height:20mm}.bc svg{height:13mm;width:100%}";
  const body = lots.map((l) =>
    '<div class="lab"><div class="row"><div><h2>' + esc(l.itemName) + "</h2><div>" + esc(l.itemCode) + (l.colour ? " · " + esc(l.colour) : "") + '</div></div><div class="qr">' + qr(l.barcode) + "</div></div>" +
    '<div class="row"><div><span class="k">Lot / batch</span><div class="v">' + esc(l.lotNo) + (l.batchNo ? " / " + esc(l.batchNo) : "") + '</div></div><div><span class="k">Quantity</span><div class="big">' + qty(l.qty) + " " + esc(l.uom) + '</div></div></div>' +
    '<div class="row"><div><span class="k">Location</span><div class="v">' + esc(l.location) + '&nbsp;</div></div><div><span class="k">Received</span><div class="v">' + dmy(String(l.createdAt || "").slice(0, 10)) + '</div></div><div><span class="k">GRV</span><div class="v">' + esc(l.grv) + '</div></div></div>' +
    '<div class="bc">' + bars(l.barcode) + '</div><div style="text-align:center;font-family:monospace">' + esc(l.barcode) + "</div></div>").join("");
  return openAndPrint("Trim labels", css, body);
}

export function printTrimCard(item: any): boolean {
  const css = "@page{size:A4 portrait;margin:12mm}" + BASE;
  const lots = (item.lots || []).map((l: any) => "<tr><td>" + esc(l.lotNo) + "</td><td>" + esc(l.barcode) + "</td><td>" + esc(l.location) + '</td><td class="n">' + qty(l.balance) + "</td></tr>").join("");
  const blanks = Array.from({ length: 16 }, () => "<tr><td>&nbsp;</td><td></td><td></td><td></td><td></td><td></td></tr>").join("");
  const body = logo() + "<h1>Trim card</h1><div>" + esc(BRAND_NAME) + '</div><div class="grid"><div><div class="k">Item</div><div class="v">' + esc(item.name) + '</div></div><div><div class="k">Code</div><div class="v">' + esc(item.code) + '</div></div><div><div class="k">Unit</div><div class="v">' + esc(item.uom) + '</div></div><div><div class="k">Minimum level</div><div class="v">' + esc(item.minLevel ?? "") + "</div></div></div>" +
    "<table><thead><tr><th>Lot</th><th>Label</th><th>Location</th><th class='n'>Balance</th></tr></thead><tbody>" + lots + "</tbody></table>" +
    "<table><thead><tr><th>Date</th><th>Job or document</th><th class='n'>In</th><th class='n'>Out</th><th class='n'>Balance</th><th>Sign</th></tr></thead><tbody>" + blanks + "</tbody></table>";
  return openAndPrint("Trim card " + item.code, css, body);
}

export function printRequisition(r: any): boolean {
  const css = "@page{size:A4 portrait;margin:12mm}" + BASE;
  const rows = (r.lines || []).map((l: any) => "<tr><td>" + esc(l.itemCode) + "</td><td>" + esc(l.itemName) + "</td><td>" + esc(l.uom) + '</td><td class="n">' + qty(l.qtyRequired) + '</td><td class="n">' + qty(l.qtyIssued) + '</td><td class="n">' + qty(l.qtyReturned) + "</td><td>&nbsp;</td></tr>").join("");
  const body = '<div style="display:flex;justify-content:space-between"><div>' + logo() + "<h1>Trims requisition and issue note</h1><div>" + esc(r.reqNo) + '</div></div><div style="text-align:right">' + bars(r.reqNo) + "</div></div>" +
    '<div class="grid"><div><div class="k">Job</div><div class="v">' + esc(r.orderNo) + '</div></div><div><div class="k">Customer</div><div class="v">' + esc(r.customer) + '</div></div><div><div class="k">Style</div><div class="v">' + esc(r.style) + '</div></div><div><div class="k">Deliver to</div><div class="v">' + esc(r.toLocation) + '&nbsp;</div></div></div>' +
    "<table><thead><tr><th>Code</th><th>Trim</th><th>Unit</th><th class='n'>Required</th><th class='n'>Issued</th><th class='n'>Returned</th><th>Lot labels used</th></tr></thead><tbody>" + rows + "</tbody></table>" +
    '<div class="sig"><div>Requested by: ' + esc(r.requestedBy) + "</div><div>Issued by (store)</div><div>Received by (floor)</div></div>";
  return openAndPrint("Requisition " + r.reqNo, css, body, { twoUp: true });
}
