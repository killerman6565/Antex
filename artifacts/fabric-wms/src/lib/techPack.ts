import { openAndPrint } from "@/lib/orderForms";
import { BRAND_NAME, LOGO_URL } from "@/lib/brand";

// The tech pack, printed from the style: details, colours, bill of materials, measurements by size, samples, and ruled space for
// construction notes. Black and white A4, like the other printed forms. Generated from the record, never kept by hand.
const esc = (s: unknown) => String(s === undefined || s === null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const dmy = (s?: string | null) => { const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; };

const CSS = `
@page { size: A4 portrait; margin: 10mm; }
* { box-sizing: border-box; }
body { font-family: Arial, Helvetica, sans-serif; font-size: 11px; color: #000; }
.head { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #000; padding-bottom: 6px; margin-bottom: 8px; }
.head img { height: 34px; }
h1 { font-size: 18px; margin: 0; }
h2 { font-size: 12px; margin: 12px 0 4px; text-transform: uppercase; letter-spacing: .04em; }
table { width: 100%; border-collapse: collapse; }
th, td { border: 1px solid #000; padding: 3px 5px; text-align: left; vertical-align: top; }
th { background: #eee; }
td.n, th.n { text-align: right; }
.kv { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px 12px; }
.kv div span { display: block; font-size: 9px; text-transform: uppercase; color: #444; }
.notes { height: 90px; border: 1px solid #000; background: repeating-linear-gradient(#fff, #fff 17px, #999 18px); }
`;

export function printTechPack(s: any): boolean {
  const bom = (s.boms || []).filter((b: any) => !b.colourwayId).sort((a: any, b: any) => b.version - a.version)[0];
  const sizes: string[] = s.sizeScale ? s.sizeScale.sizes : Array.from(new Set((s.specPoints || []).flatMap((p: any) => Object.keys(p.values || {}))));
  const kv = (label: string, v: unknown) => "<div><span>" + esc(label) + "</span>" + esc(v) + "</div>";
  const body =
    "<div class='head'><div><h1>Tech pack: " + esc(s.styleNo) + "</h1><div>" + esc(s.name) + "</div></div><div style='text-align:right'><img src='" + esc(LOGO_URL) + "' alt='" + esc(BRAND_NAME) + "'/><div>Printed " + dmy(new Date().toISOString()) + "</div></div></div>" +
    "<div class='kv'>" + kv("Customer", s.customer && s.customer.name) + kv("Season", s.seasonName) + kv("Category", s.categoryName) + kv("Status", s.status) +
    kv("Revision", s.revision) + kv("SMV (standard minutes)", s.smv ?? "") + kv("Size scale", s.sizeScale ? s.sizeScale.name : "") + kv("Repeat style", s.isRepeat ? "Yes" : "No") + "</div>" +
    (s.description ? "<p>" + esc(s.description) + "</p>" : "") +
    "<h2>Colours</h2><table><tr><th>Code</th><th>Name</th></tr>" + ((s.colourways || []).filter((c: any) => c.active).map((c: any) => "<tr><td>" + esc(c.code) + "</td><td>" + esc(c.name) + "</td></tr>").join("") || "<tr><td colspan='2'>None yet</td></tr>") + "</table>" +
    "<h2>Bill of materials" + (bom ? " (version " + bom.version + ", " + esc(bom.status) + ")" : "") + "</h2><table><tr><th>Type</th><th>Item</th><th>Colour</th><th class='n'>Quantity</th><th>Unit</th><th class='n'>Waste %</th><th>Width</th><th>Position and instruction</th></tr>" +
    ((bom ? bom.lines : []).map((l: any) => "<tr><td>" + esc(l.kind) + "</td><td>" + esc(l.description || l.itemCode) + "</td><td>" + esc(l.colour) + "</td><td class='n'>" + esc(l.consumption) + "</td><td>" + esc(l.uom) + "</td><td class='n'>" + esc(l.wastagePct) + "</td><td>" + esc(l.width) + "</td><td>" + esc([l.positionOn, l.instruction].filter(Boolean).join(": ")) + "</td></tr>").join("") || "<tr><td colspan='8'>No bill of materials yet</td></tr>") + "</table>" +
    "<h2>Measurements (cm), tolerance and size</h2><table><tr><th>Point</th><th class='n'>Tol -</th><th class='n'>Tol +</th>" + sizes.map((z) => "<th class='n'>" + esc(z) + "</th>").join("") + "</tr>" +
    ((s.specPoints || []).map((p: any) => "<tr><td>" + esc(p.code + " " + p.name) + "</td><td class='n'>" + esc(p.toleranceMinus) + "</td><td class='n'>" + esc(p.tolerancePlus) + "</td>" + sizes.map((z) => "<td class='n'>" + esc(p.values && p.values[z] !== undefined && p.values[z] !== null ? p.values[z] : "") + "</td>").join("") + "</tr>").join("") || "<tr><td colspan='" + (3 + sizes.length) + "'>No measurements yet</td></tr>") + "</table>" +
    "<h2>Samples and approvals</h2><table><tr><th>Type</th><th class='n'>Round</th><th>Requested</th><th>Sent</th><th>Outcome</th><th>Comments</th></tr>" +
    ((s.samples || []).map((x: any) => "<tr><td>" + esc(x.kind) + "</td><td class='n'>" + esc(x.round) + "</td><td>" + dmy(x.requestedAt) + "</td><td>" + dmy(x.sentAt) + "</td><td>" + esc(x.outcome) + "</td><td>" + esc(x.comments) + "</td></tr>").join("") || "<tr><td colspan='6'>No samples yet</td></tr>") + "</table>" +
    "<h2>Construction, artwork, labelling and packing notes</h2><div class='notes'></div>";
  return openAndPrint("Tech pack " + s.styleNo, CSS, body, { fit: false });
}
