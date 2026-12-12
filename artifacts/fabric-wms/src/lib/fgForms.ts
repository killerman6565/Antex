import { openAndPrint } from "@/lib/orderForms";
import { code128Svg } from "@/lib/code128";
import { qrSvg } from "@/lib/qr";
import { BRAND_NAME, LOGO_URL } from "@/lib/brand";

// Paper for finished goods and despatch: goods received note, pick list, carton label, packing list, delivery note (with the signature block the gate needs),
// customer return note and the sales order confirmation. Each opens a print window like the rest of the app.
const esc = (s: unknown) => String(s === undefined || s === null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const logo = () => '<img style="height:26px" src="' + esc(new URL(LOGO_URL, window.location.href).href) + '" onerror="this.style.display=\'none\'"/>';
const bars = (t: string, h = 38) => { try { return code128Svg(t, { height: h }); } catch { return ""; } };
const stamp = (s?: string | null) => (s ? String(s).slice(0, 16).replace("T", " ") : "");
const day = (s?: string | null) => { const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; };
const money = (n: number | null | undefined) => (n === null || n === undefined ? "" : "R " + n.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const CSS = "@page{size:A4 portrait;margin:12mm}*{box-sizing:border-box}body{font:11px/1.4 Arial,Helvetica,sans-serif;color:#000;margin:0}h1{font-size:17px;margin:3px 0}.top{display:flex;justify-content:space-between;border-bottom:2px solid #000;padding-bottom:5px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:8px 20px;margin:10px 0}.k{font-size:9px;text-transform:uppercase;color:#444}.v{font-weight:600;border-bottom:1px solid #999;min-height:18px}table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #000;padding:4px 6px;text-align:left}th{background:#eee;font-size:9px;text-transform:uppercase}td.n,th.n{text-align:right}.sig{display:grid;grid-template-columns:1fr 1fr 1fr;gap:18px;margin-top:30px}.sig div{border-top:1px solid #000;padding-top:3px;font-size:10px}.bx{display:inline-block;width:12px;height:12px;border:1px solid #000;margin-right:4px;vertical-align:middle}.tot td{font-weight:700;background:#f4f4f4}";
const kv = (k: string, v: unknown) => '<div><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + "</div></div>";
const head = (title: string, code: string) => '<div class="top"><div>' + logo() + "<h1>" + esc(title) + "</h1><div>" + esc(BRAND_NAME) + '</div></div><div style="text-align:right">' + (code ? bars(code) + "<div>" + esc(code) + "</div>" : "") + "</div></div>";
const th = (cols: [string, boolean?][]) => "<thead><tr>" + cols.map(([c, n]) => "<th" + (n ? ' class="n"' : "") + ">" + esc(c) + "</th>").join("") + "</tr></thead>";

export function printReceiptNote(r: any): boolean {
  const rows = (r.lines || []).map((l: any) => "<tr><td>" + esc(l.skuCode) + "</td><td>" + esc(l.colour) + "</td><td>" + esc(l.size) + '</td><td class="n">' + l.qtyFirsts + '</td><td class="n">' + l.qtySeconds + '</td><td class="n">' + l.qtyRejects + "</td><td>" + esc(Object.entries(l.rejectReasons || {}).map(([k, v]) => k + " " + v).join(", ")) + "</td><td>" + esc(l.location) + "</td></tr>").join("");
  const t = (r.lines || []).reduce((a: number[], l: any) => [a[0] + l.qtyFirsts, a[1] + l.qtySeconds, a[2] + l.qtyRejects], [0, 0, 0]);
  return openAndPrint("Goods received " + r.grnNo, CSS, head("Finished goods received", r.grnNo) + '<div class="grid">' + kv("Job", r.orderNo) + kv("Source", r.source) + kv("Received by", r.receivedBy) + kv("Date", stamp(r.at)) + "</div><table>" + th([["SKU"], ["Colour"], ["Size"], ["Firsts", true], ["Seconds", true], ["Rejects", true], ["Reject reasons"], ["Bin"]]) + "<tbody>" + rows + '<tr class="tot"><td colspan="3">Total</td><td class="n">' + t[0] + '</td><td class="n">' + t[1] + '</td><td class="n">' + t[2] + '</td><td colspan="2"></td></tr></tbody></table><div class="sig"><div>Counted by</div><div>Checked by</div><div>Stores</div></div>');
}

export function printPickList(p: any): boolean {
  const rows = (p.lines || []).map((l: any) => "<tr><td><b>" + esc(l.location || "no bin") + "</b></td><td>" + esc(l.skuCode) + "</td><td>" + esc(l.colour) + "</td><td>" + esc(l.size) + '</td><td class="n">' + l.qtyPick + '</td><td><span class="bx"></span></td></tr>').join("");
  return openAndPrint("Pick list " + p.pickNo, CSS, head("Pick list", p.pickNo) + '<div class="grid">' + kv("Sales order", p.soNo) + kv("Customer", p.customer) + kv("Customer PO", p.customerPo) + kv("Picked by", "") + "</div><table>" + th([["Bin"], ["SKU"], ["Colour"], ["Size"], ["Pick", true], ["Done"]]) + "<tbody>" + rows + "</tbody></table>");
}

// 100 x 150 mm carton label: the carton barcode, the customer and PO, the carton contents and the QR with the carton number.
export function printCartonLabel(c: any): boolean {
  const rows = (c.lines || []).map((l: any) => "<tr><td>" + esc(l.customerSku || l.skuCode) + "</td><td>" + esc(l.size) + '</td><td style="text-align:right">' + l.qty + "</td></tr>").join("");
  const units = (c.lines || []).reduce((a: number, l: any) => a + l.qty, 0);
  const css = "@page{size:100mm 150mm;margin:5mm}*{box-sizing:border-box}body{font:12px Arial,sans-serif;margin:0}h1{font-size:20px;margin:0}table{width:100%;border-collapse:collapse;margin-top:6px}td{border-bottom:1px solid #999;padding:3px}.big{font-size:30px;font-weight:700}";
  return openAndPrint("Carton " + c.cartonNo, css, '<div>' + logo() + '</div><h1>' + esc(c.customer) + '</h1><div>PO ' + esc(c.soNo) + '</div><div class="big">' + esc(c.cartonNo) + "</div>" + bars(c.barcode, 60) + "<div>" + esc(c.barcode) + "</div><table>" + rows + '</table><div style="margin-top:8px"><b>' + units + " units</b>" + (c.weightKg ? " · " + c.weightKg + " kg" : "") + '</div><div style="margin-top:6px">' + qrSvg(c.cartonNo, { level: "M" }).replace("<svg", '<svg style="width:90px;height:90px"') + "</div>");
}

export function printPackingList(s: any): boolean {
  const cart = (s.cartons || []).map((c: any) => "<tr><td>" + esc(c.cartonNo) + "</td><td>" + esc(c.soNo) + '</td><td class="n">' + c.units + '</td><td class="n">' + (c.weightKg ?? "") + "</td><td>" + esc(c.dims) + "</td></tr>").join("");
  const lines = (s.lines || []).map((l: any) => "<tr><td>" + esc(l.soNo) + "</td><td>" + esc(l.customerSku || l.skuCode) + "</td><td>" + esc(l.style) + "</td><td>" + esc(l.colour) + "</td><td>" + esc(l.size) + '</td><td class="n">' + l.qty + "</td></tr>").join("");
  return openAndPrint("Packing list " + s.shipNo, CSS, head("Packing list", s.shipNo) + '<div class="grid">' + kv("Customer", s.customerName) + kv("Deliver to", s.shipTo ? s.shipTo.name + ", " + s.shipTo.address : "") + kv("Carrier", s.carrier) + kv("DC booking", s.dcBookingRef) + kv("Cartons", (s.cartons || []).length) + kv("Units", s.units) + "</div><table>" + th([["Carton"], ["Order"], ["Units", true], ["Kg", true], ["Size"]]) + "<tbody>" + cart + '</tbody></table><table style="margin-top:14px">' + th([["Order"], ["Item"], ["Style"], ["Colour"], ["Size"], ["Qty", true]]) + "<tbody>" + lines + "</tbody></table>");
}

export function printDeliveryNote(s: any): boolean {
  const lines = (s.lines || []).map((l: any) => "<tr><td>" + esc(l.soNo) + "</td><td>" + esc(l.customerPo) + "</td><td>" + esc(l.customerSku || l.skuCode) + "</td><td>" + esc(l.style + " " + l.colour + " " + l.size) + '</td><td class="n">' + l.qty + "</td></tr>").join("");
  return openAndPrint("Delivery note " + s.shipNo, CSS, head("Delivery note", s.shipNo) + '<div class="grid">' + kv("Customer", s.customerName) + kv("Customer VAT no", s.vatNo) + kv("Deliver to", s.shipTo ? s.shipTo.name + ", " + s.shipTo.address : "") + kv("Date", stamp(s.shippedAt)) + kv("Vehicle", s.vehicleReg) + kv("Driver", s.driver) + kv("Cartons", (s.cartons || []).length) + kv("Total weight (kg)", s.weightKg) + "</div><table>" + th([["Order"], ["Customer PO"], ["Item"], ["Description"], ["Qty", true]]) + "<tbody>" + lines + '<tr class="tot"><td colspan="4">Total units</td><td class="n">' + s.units + '</td></tr></tbody></table><div style="margin-top:10px">Goods received complete and in good order unless noted:</div><div class="sig"><div>Released by (' + esc(s.signedBy || "name and signature") + ')</div><div>Driver</div><div>Received by (print, sign, date)</div></div>');
}

export function printReturnNote(r: any): boolean {
  const rows = (r.lines || []).map((l: any) => "<tr><td>" + esc(l.skuCode) + "</td><td>" + esc(l.colour) + "</td><td>" + esc(l.size) + '</td><td class="n">' + l.qty + "</td><td>" + esc(l.grade) + "</td></tr>").join("");
  return openAndPrint("Return " + r.retNo, CSS, head("Customer return", r.retNo) + '<div class="grid">' + kv("Customer", r.customer) + kv("Sales order", r.soNo) + kv("Reason", r.reason) + kv("Date", stamp(r.at)) + "</div><table>" + th([["SKU"], ["Colour"], ["Size"], ["Qty", true], ["Regraded as"]]) + "<tbody>" + rows + '</tbody></table><div class="k" style="margin-top:10px">Note</div><div class="v">' + esc(r.note) + '</div><div class="sig"><div>Received by</div><div>Checked by</div><div>Customer rep</div></div>');
}

export function printSalesOrder(o: any): boolean {
  const rows = (o.lines || []).map((l: any) => "<tr><td>" + esc(l.customerSku || l.skuCode) + "</td><td>" + esc(l.style) + "</td><td>" + esc(l.colour) + "</td><td>" + esc(l.size) + '</td><td class="n">' + l.qtyOrdered + '</td><td class="n">' + money(l.unitPrice) + '</td><td class="n">' + money(l.lineTotal) + "</td></tr>").join("");
  return openAndPrint("Sales order " + o.soNo, CSS, head("Sales order confirmation", o.soNo) + '<div class="grid">' + kv("Customer", o.customerName) + kv("Customer PO", o.customerPo) + kv("Required by", day(o.requiredBy)) + kv("Ship to", o.shipToCode) + kv("DC booking", o.dcBookingRef) + kv("Currency", o.currency) + "</div><table>" + th([["Item"], ["Style"], ["Colour"], ["Size"], ["Qty", true], ["Price", true], ["Total", true]]) + "<tbody>" + rows + '<tr class="tot"><td colspan="6">Goods</td><td class="n">' + money(o.goods) + '</td></tr><tr class="tot"><td colspan="6">VAT 15%</td><td class="n">' + money(o.vat) + '</td></tr><tr class="tot"><td colspan="6">Total</td><td class="n">' + money(o.total) + "</td></tr></tbody></table>");
}
