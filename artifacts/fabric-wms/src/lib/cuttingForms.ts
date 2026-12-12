import { openAndPrint } from "@/lib/orderForms";
import { code128Svg } from "@/lib/code128";
import { BRAND_NAME, LOGO_URL } from "@/lib/brand";

// Paper for cutting: the cut sheet in the layout the cutters know (header, bill of materials with budget and issue, the unit breakdown, room for the hand
// calculation), the cutting record (lays with roll and metres, to write on) and the recut log sheet.
const esc = (s: unknown) => String(s === undefined || s === null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const dmy = (s?: string | null) => { const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : String(s || ""); };
const n3 = (n: number) => n.toLocaleString("en-ZA", { maximumFractionDigits: 3 });
const logo = () => '<img class="logo" src="' + esc(new URL(LOGO_URL, window.location.href).href) + '" onerror="this.style.display=\'none\'"/>';
const bars = (t: string) => { try { return code128Svg(t); } catch { return ""; } };
const BASE = "@page{size:A4 portrait;margin:10mm}*{box-sizing:border-box}body{font:10.5px/1.3 Arial,Helvetica,sans-serif;color:#000;margin:0}table{width:100%;border-collapse:collapse;margin-top:6px}th,td{border:1px solid #000;padding:3px 5px;text-align:left}th{background:#eee;font-size:9px;text-transform:uppercase}td.n,th.n{text-align:right}.logo{height:26px}h1{font-size:16px;margin:2px 0}h2{font-size:12px;margin:10px 0 0}.top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #000;padding-bottom:5px}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:5px 12px;margin:6px 0}.k{font-size:8.5px;text-transform:uppercase;color:#444}.v{font-weight:600;border-bottom:1px solid #999;min-height:13px}.box{border:1px solid #000;height:90px;margin-top:6px;padding:3px;font-size:9px;color:#555}.sig{display:grid;grid-template-columns:1fr 1fr 1fr;gap:16px;margin-top:20px}.sig div{border-top:1px solid #000;padding-top:3px;font-size:9.5px}";

const head = (title: string, d: any) => '<div class="top"><div>' + logo() + "<h1>" + esc(title) + "</h1><div>" + esc(BRAND_NAME) + '</div></div><div style="text-align:right">' + bars(d.jobNo) + "<div>" + esc(d.jobNo) + "</div></div></div>" +
  '<div class="grid"><div><div class="k">Job</div><div class="v">' + esc(d.orderNo) + '</div></div><div><div class="k">Customer</div><div class="v">' + esc(d.customer) + '</div></div><div><div class="k">Style</div><div class="v">' + esc(d.style) + '</div></div><div><div class="k">Delivery</div><div class="v">' + dmy(d.due) + "</div></div></div>";

export function printCutSheet(d: any): boolean {
  const lines = (d.lines || []).map((l: any) => "<tr><td>" + esc(l.type) + "</td><td>" + esc(l.role) + '</td><td class="n">' + n3(l.rating || 0) + '</td><td class="n">' + n3(l.requiredMetres) + '</td><td class="n">' + n3(l.issued.reduce((a: number, x: any) => a + x.metres, 0)) + '</td><td class="n">&nbsp;</td></tr>').join("");
  const colours = Array.from(new Set((d.units || []).map((u: any) => u.colour)));
  const sizes = Array.from(new Set((d.units || []).map((u: any) => u.size)));
  const cell = (c: string, s: string, f: "ordered" | "cut") => { const u = (d.units || []).find((x: any) => x.colour === c && x.size === s); return u ? (f === "cut" && !u.cut ? "&nbsp;" : String(u[f])) : ""; };
  const matrix = "<table><thead><tr><th>Colour</th><th></th>" + sizes.map((s) => "<th class='n'>" + esc(s) + "</th>").join("") + "<th class='n'>Total</th></tr></thead><tbody>" +
    colours.map((c: any) => "<tr><td rowspan='2'>" + esc(c) + "</td><td>Ordered</td>" + sizes.map((s: any) => "<td class='n'>" + cell(c, s, "ordered") + "</td>").join("") + "<td class='n'>" + (d.units || []).filter((u: any) => u.colour === c).reduce((a: number, u: any) => a + u.ordered, 0) + "</td></tr><tr><td>Cut</td>" + sizes.map((s: any) => "<td class='n'>" + cell(c, s, "cut") + "</td>").join("") + "<td class='n'>&nbsp;</td></tr>").join("") + "</tbody></table>";
  const body = head("Cut sheet", d) +
    "<h2>Bill of materials</h2><table><thead><tr><th>Fabric</th><th>Use</th><th class='n'>Rating m per garment</th><th class='n'>Budget m</th><th class='n'>Issued m</th><th class='n'>Used m</th></tr></thead><tbody>" + lines + "</tbody></table>" +
    "<h2>Unit breakdown</h2>" + matrix + '<h2>Fabric calculation</h2><div class="box">Write the lay and metres calculation here.</div>' +
    '<div class="sig"><div>Cutter: ' + esc(d.cutter) + "</div><div>Cutting supervisor</div><div>Date</div></div>";
  return openAndPrint("Cut sheet " + d.jobNo, BASE, body);
}

export function printCuttingRecord(d: any): boolean {
  const rolls = (d.lines || []).flatMap((l: any) => l.issued.map((x: any) => ({ ...x, fabric: l.type })));
  const rows = rolls.map((x: any) => "<tr><td>" + esc(x.rollId) + "</td><td>" + esc(x.fabric) + '</td><td class="n">' + n3(x.metres) + "</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>").join("");
  const blanks = Array.from({ length: 8 }, () => "<tr><td>&nbsp;</td><td></td><td></td><td></td><td></td><td></td><td></td></tr>").join("");
  const body = head("Cutting record", d) + "<table><thead><tr><th>Roll</th><th>Fabric</th><th class='n'>Issued m</th><th>Lay no.</th><th>Marker</th><th class='n'>Plies</th><th class='n'>Metres used / end piece</th></tr></thead><tbody>" + rows + blanks + "</tbody></table>" +
    '<div class="sig"><div>Started (time, cutter)</div><div>Finished (time)</div><div>Supervisor</div></div>';
  return openAndPrint("Cutting record " + d.jobNo, BASE, body);
}

export function printRecutLog(d: any): boolean {
  const rows = (d.recuts || []).map((r: any) => "<tr><td>" + dmy(String(r.at).slice(0, 10)) + "</td><td>" + esc(r.size) + '</td><td class="n">' + r.qty + "</td><td>" + esc(r.reason) + "</td><td>" + esc(r.foundAt) + '</td><td class="n">' + n3(r.fabricM) + "</td><td>" + esc(r.note) + "</td></tr>").join("");
  const blanks = Array.from({ length: 12 }, () => "<tr><td>&nbsp;</td><td></td><td></td><td></td><td></td><td></td><td></td></tr>").join("");
  const body = head("Recut log", d) + "<table><thead><tr><th>Date</th><th>Size</th><th class='n'>Qty</th><th>Reason</th><th>Found at</th><th class='n'>Fabric m</th><th>Note, found by</th></tr></thead><tbody>" + rows + blanks + "</tbody></table>" +
    '<div class="note">Reasons: fabric fault, cutting error, sewing damage, shade, measurement, other (say what).</div>';
  return openAndPrint("Recut log " + d.jobNo, BASE, body);
}
