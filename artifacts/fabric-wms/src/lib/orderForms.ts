import { sayHtml } from "@/lib/words";
// The factory's own paper forms, printed by the app with what the app already knows filled in. They copy the paper forms line for
// line (same labels, same order, same boxes), because people fill them in by hand exactly as before. Nothing here changes how
// the factory works: it only saves writing the same facts again.
//   - Argento Job Card: order, customer, delivery date, style, units, lines and trims.
//   - Cutting roll and lay record (lay sheet): date, PO number, item, lot, and the rolls (with barcodes) to fetch from the store.
//   - Hourly production target sheet (the periods come from the day's shift pattern): line, style, operators, targets for each hour.
import { code128Svg } from "@/lib/code128";
import { BRAND_NAME, LOGO_URL } from "@/lib/brand";
import type { LayPlan } from "@/lib/layPlan";

const esc = (s: unknown) => String(s === undefined || s === null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const dmy = (s?: string) => {
  const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[3] + "/" + m[2] + "/" + m[1] : String(s || "");
};
const today = () => {
  const d = new Date();
  return String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + "/" + d.getFullYear();
};

// The printable area of the page the css asks for, in millimetres: A3, A4 or A5 (portrait or landscape) or a label size written as "size: 100mm 150mm", less the margin.
// Every printed document goes through here, so the same fitting rules apply to all of them (see lib/printKit.ts for the page profiles: A4, A5, labels).
function printArea(css: string): { w: number; h: number } {
  const margin = css.match(/@page\s*\{[^}]*?margin:\s*([0-9.]+)mm/i);
  const m = margin ? parseFloat(margin[1]) : 10;
  const custom = css.match(/@page\s*\{[^}]*?size:\s*([0-9.]+)mm\s+([0-9.]+)mm/i);
  if (custom) return { w: parseFloat(custom[1]) - 2 * m, h: parseFloat(custom[2]) - 2 * m };
  const size = css.match(/@page\s*\{[^}]*?size:\s*(A3|A4|A5)\s*(landscape|portrait)?/i);
  const kind = size ? size[1].toUpperCase() : "A4";
  const landscape = !!size && (size[2] || "").toLowerCase() === "landscape";
  const [short, long] = kind === "A3" ? [297, 420] : kind === "A5" ? [148, 210] : [210, 297];
  return { w: (landscape ? long : short) - 2 * m, h: (landscape ? short : long) - 2 * m };
}

/**
 * Opens a print window and prints.
 *  - Nothing is ever wider than the page: if the content is wider than the printable width it is shrunk to fit (it used to run off the right edge).
 *  - With fit, a one-page form is also shrunk to fit one page in height.
 *  - With twoUp, a short document (less than half a page) is printed twice on the one sheet with a cut line, for the copy that goes with the goods and the copy kept in the office,
 *    instead of using a third of a sheet and wasting the rest.
 */
export function openAndPrint(title: string, css: string, html: string, opts: { fit?: boolean; twoUp?: boolean } = {}): boolean {
  const body = sayHtml(html);
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.open();
  w.document.write("<!doctype html><html><head><meta charset='utf-8'><title>" + esc(title) + "</title><style>img{max-width:100%}table{max-width:100%}" + css + "</style></head><body><div id='doc'>" + body + "</div></body></html>");
  w.document.close();
  w.focus();
  setTimeout(() => {
    try {
      const mm = 96 / 25.4;
      const area = printArea(css);
      const b = w.document.body;
      const have = Math.floor(area.h * mm) - 4;
      b.style.width = Math.floor(area.w * mm) + "px";
      // too wide for the page: shrink the whole document to the page width
      const wide = Math.max(b.scrollWidth, w.document.documentElement.scrollWidth);
      if (wide > Math.floor(area.w * mm) + 2) {
        const z = Math.max(0.4, (area.w * mm) / wide);
        (b.style as any).zoom = String(z);
        b.style.width = Math.floor((area.w * mm) / z) + "px";
      }
      if (opts.twoUp) {
        const doc = w.document.getElementById("doc");
        if (doc && b.scrollHeight * (Number((b.style as any).zoom) || 1) <= have / 2) {
          doc.innerHTML = "<div style='height:" + Math.floor(have / 2 / (Number((b.style as any).zoom) || 1)) + "px;overflow:hidden'>" + doc.innerHTML + "</div><div style='border-top:1px dashed #888;margin:2mm 0;text-align:center;font-size:9px;color:#888'>cut here</div><div style='height:" + Math.floor(have / 2 / (Number((b.style as any).zoom) || 1)) + "px;overflow:hidden'>" + doc.innerHTML + "</div>";
        }
      }
      if (opts.fit) {
        const need = b.scrollHeight;
        if (need > have) {
          const z0 = Number((b.style as any).zoom) || 1;
          const z = Math.max(0.5, (have / need) * z0);
          (b.style as any).zoom = String(z);
          b.style.width = Math.floor((area.w * mm) / z) + "px";
        }
      }
      w.print();
    } catch {
      /* the person can print from the window */
    }
  }, 400);
  return true;
}

// ---------------------------------------------------------------------------------------------------------------------
// Argento Job Card
// ---------------------------------------------------------------------------------------------------------------------

export type JobCardInput = {
  jobNo?: string;
  orderNo: string;
  customer: string;
  deliveryDate: string; // yyyy-mm-dd or dd/mm/yyyy
  styleName: string; // style and colour, for "Style Name / Color"
  units: number | string;
  /** Production lines to tick: "Line 1" to "Line 6". */
  lines?: string[];
  /** Trims to tick, by the card's own names: Wash-Tag, Neck Label, Buttons, Elastic, Fuse, Shoulder Tape, Draw Cord. */
  trims?: string[];
  /** Tick the six assembly requirements (the usual case). */
  allSteps?: boolean;
  workInProgress?: boolean;
  /** The order's readiness checklist (the items set up in Settings and what was answered for this order). Each item is printed as a tick box in the section it belongs to. */
  readiness?: ReadinessItem[];
};

export type ReadinessItem = { item: string; status: "ready" | "not_ready" | "not_required" | "" };

// Which section of the card each readiness item is printed in. The list of items is edited in Settings, so the match is on the
// words in the name. An item that matches nothing is printed under "Also ready" in the header, so none is lost.
const READY_SECTIONS: [string, RegExp][] = [
  ["cutting", /material|fabric|cutting|fus|seal|marker|pattern|lay/i],
  ["packing", /pack|carton|poly|hang|barcode|box|bag/i],
  ["branding", /prep|vinyl|sticker|print|emb|brand|transfer/i],
  ["sewing", /cotton|thread|button|elastic|tape|label|zip|trim|draw/i],
];
export const readinessSection = (item: string): string => (READY_SECTIONS.find(([, re]) => re.test(item)) || ["other"])[0];

const box = (on = false) => '<span class="bx">' + (on ? "&#10003;" : "") + "</span>";
const lab = (t: string, on = false) => '<span class="lb">' + esc(t) + "</span>" + box(on);

// A row is a label and its cells. Rows share the height of their section equally, so the card fills the page.
const jcRow = (label: string, cells: string[], cols?: string, cls = ""): string =>
  '<div class="r ' + cls + '"><div class="k">' + esc(label) + '</div><div class="g" style="grid-template-columns:' + (cols || "repeat(" + cells.length + ",1fr)") + '">' + cells.map((c) => '<div class="c">' + c + "</div>").join("") + "</div></div>";
const jcBlank = (label: string, tall = false): string => jcRow(label, [""], "1fr", tall ? "tall" : "");
const sign = (label: string): string => jcRow(label, ["Name/Surname:", "Sign:", "Date:"], "2.2fr 1fr .7fr");
const time = (a: string, b: string) => jcRow("Completion Time:", [a, b], "1fr 1fr");
// weight = how many rows' worth of the page height the section gets
const jcSection = (title: string, weight: number, rows: string): string =>
  '<div class="sc" style="flex:' + weight + ' 1 0"><div class="sec"><div class="vt">' + esc(title) + '</div></div><div class="body">' + rows + "</div></div>";

// One A4 page, printed black and white: the card is laid out to the page height, so nothing runs over and no space is left
// empty. The Argento logo is printed in grey.
export function printJobCard(i: JobCardInput): boolean {
  const lines = new Set((i.lines || []).map((x) => x.toLowerCase().replace(/\s+/g, "")));
  const trims = new Set((i.trims || []).map((x) => x.toLowerCase()));
  const hasTrim = (n: string) => trims.has(n.toLowerCase());
  // A "Ready to Start" row for a section: one tick box for each readiness item that belongs there (ticked when marked Ready, N/R when not required).
  const rdyRow = (sec: string, label = "Ready to Start:"): string => {
    const items = (i.readiness || []).filter((r) => readinessSection(r.item) === sec);
    if (!items.length) return "";
    const cell = (r: ReadinessItem) => '<span class="lb">' + esc(r.item) + "</span>" + (r.status === "not_required" ? '<span class="bx nr">N/R</span>' : box(r.status === "ready"));
    const per = 5;
    const rows: string[] = [];
    for (let k = 0; k < items.length; k += per) rows.push(jcRow(k === 0 ? label : "", items.slice(k, k + per).map(cell), "repeat(" + per + ",1fr)"));
    return rows.join("");
  };
  const stage = (name: string, short = false, sec = "") =>
    jcSection(name, 7, rdyRow(sec) + jcBlank("Units Input:") + jcBlank("Units Output:") + jcBlank("Reject Units:") + time(short ? "Start Time:" : "Start Time/Date:", short ? "Finish Time:" : "Finish Time/Date:") + jcBlank("Comments:", true) + sign("Team Leader Sign-Off:"));

  const v = (x: unknown) => '<b class="v">' + esc(x) + "</b>";
  const head =
    '<div class="hd">' +
    jcRow("Job Card Number", [v(i.jobNo || "")], "1fr") +
    jcRow("Order Number", [v(i.orderNo)], "1fr") +
    jcRow("Customer", [v(i.customer)], "1fr") +
    jcRow("Delivery Date", [v(dmy(i.deliveryDate))], "1fr") +
    jcRow("Style Name / Color", [v(i.styleName)], "1fr") +
    jcRow("Total Units Required", [v(i.units)], "1fr") +
    jcRow("Assembly Requirements", ["Cutting", "Branding", "Sewing", "Cleaning", "Press", "Packing"].map((x) => lab(x, !!i.allSteps))) +
    jcRow("Order Status", [lab("Completed:"), lab("Work-In-Progress:", !!i.workInProgress), lab("On-Hold:")], "1fr 1.4fr 1fr") +
    jcRow("Line Allocation:", [1, 2, 3, 4, 5, 6].map((n) => lab("Line " + n, lines.has("line" + n)))) +
    jcRow("Trims Required:", [lab("Wash-Tag", hasTrim("Wash-Tag")), lab("Neck Label", hasTrim("Neck Label")), lab("Buttons", hasTrim("Buttons")), lab("Elastic", hasTrim("Elastic")), lab("Fuse", hasTrim("Fuse"))]) +
    jcRow("", [lab("Shoulder Tape", hasTrim("Shoulder Tape")), lab("Draw Cord", hasTrim("Draw Cord")), '<span class="lb">Cotton Color:</span><span class="ln"></span>', '<span class="lb">Cotton Qty</span><span class="ln sm"></span>'], "1fr 1fr 1.6fr 1.2fr") +
    rdyRow("other", "Also Ready:") +
    "</div>";

  const cutting = jcSection(
    "CUTTING",
    7,
    rdyRow("cutting") +
      jcRow("Lays (Qty):", ["Marker A:", "Marker B:", "Marker C:", "Tot Lays:"]) +
      jcRow("Units Cut (Qty):", ["Marker A:", "Marker B:", "Marker C:", "Tot Units Cut:"]) +
      jcRow("Reject Units:", ["", "", "", ""]) +
      time("Start Time/Date:", "Finish Time/Date:") +
      jcBlank("Comments:", true) +
      sign("QC Sign-Off"),
  );

  const pack = jcSection("PACKING", 5, rdyRow("packing") + jcRow("Units Received/Packed:", ["Post:", "Pre-Pack:", "Total:"]) + time("Start Time:", "Finish Time:") + jcBlank("Comments:", true) + sign("Team Leader Sign-Off:"));

  let logo = "";
  try {
    logo = '<img class="logo" src="' + esc(new URL(LOGO_URL, window.location.href).href) + '" onerror="this.style.display=\'none\'"/>';
  } catch {
    logo = "";
  }

  const body =
    '<div class="pg">' +
    '<div class="top">' + logo + '<div class="ttl">' + BRAND_NAME + ' Job Card</div><div class="pr">Printed ' + esc(today()) + "</div></div>" +
    head +
    '<div class="secs">' + cutting + stage("BRANDING", false, "branding") + stage("SEWING", false, "sewing") + stage("CLEAN /FCHECK") + stage("PRESSING", true) + pack + "</div>" +
    '<div class="ft"><div class="c">Sign (Merchandiser):</div><div class="c">Date:</div></div>' +
    "</div>";

  const css =
    "@page{size:A4 portrait;margin:10mm}*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff}" +
    "body{font-family:Calibri,Arial,Helvetica,sans-serif;font-size:10px;color:#000}" +
    ".pg{height:284mm;display:flex;flex-direction:column;gap:1.2mm;overflow:hidden}" +
    ".top{flex:0 0 11mm;display:flex;align-items:center;justify-content:space-between}" +
    ".logo{height:10mm;max-width:38mm;object-fit:contain;filter:grayscale(1) contrast(1.4)}" +
    ".ttl{font-size:17px;font-weight:bold;text-align:center;flex:1}.pr{width:38mm;text-align:right;font-size:8px}" +
    ".hd{flex:0 0 auto;border:1px solid #000}.hd .r{flex:none;min-height:5.4mm;grid-template-columns:40mm 1fr}.hd .r:last-child{border-bottom:none}" +
    ".secs{flex:1 1 0;min-height:0;display:flex;flex-direction:column;gap:1.2mm}" +
    ".sc{display:flex;border:1px solid #000;min-height:0}.sec{flex:0 0 6mm;border-right:1px solid #000;display:flex;align-items:center;justify-content:center}" +
    ".vt{writing-mode:vertical-rl;transform:rotate(180deg);font-weight:bold;letter-spacing:1px;font-size:9.5px;white-space:nowrap}" +
    ".body{flex:1;display:flex;flex-direction:column;min-width:0}" +
    ".r{flex:1 1 0;min-height:0;display:grid;grid-template-columns:34mm 1fr;border-bottom:1px solid #000}.body .r:last-child{border-bottom:none}.r.tall{flex:2.2 1 0}" +
    ".k{padding:0 4px;font-weight:bold;font-size:10.5px;display:flex;align-items:center}" +
    ".g{display:grid;min-height:0}.c{padding:0 4px;border-left:1px solid #000;display:flex;align-items:center;gap:3px;min-height:0;overflow:hidden}" +
    ".bx{display:inline-block;width:3.4mm;height:3.4mm;border:1px solid #000;margin-left:3px;text-align:center;font-size:9px;line-height:3.1mm;flex:none}" +
    ".bx.nr{font-size:5.5px;line-height:3.1mm;letter-spacing:-.3px}.lb{white-space:nowrap}.ln{display:inline-block;border:1px solid #000;width:22mm;height:4mm;margin-left:3px}.ln.sm{width:14mm}" +
    ".v{font-size:11.5px}" +
    ".ft{flex:0 0 11mm;display:grid;grid-template-columns:1.3fr 1fr;gap:6mm}.ft .c{border:1px solid #000;font-size:11px}";
  return openAndPrint("Job card " + i.orderNo, css, body, { fit: true });
}

// ---------------------------------------------------------------------------------------------------------------------
// Cutting roll and lay record (lay sheet)
// ---------------------------------------------------------------------------------------------------------------------

export type LaySheetRoll = { rollId: string; lot?: string; metres?: number };
/** The lay plan for one fabric of the order (see layPlan.ts). */
export type LaySheetPlan = { fabric: string; role?: string; plan: LayPlan };
export type LaySheetInput = {
  date?: string;
  poNumber: string;
  itemDescription: string;
  lotNumber?: string;
  /** Rolls to fetch from the store. Their barcodes are printed in the Roll No. column so the store can scan them. */
  rolls?: LaySheetRoll[];
  /** When the markers are known: the plan is printed (markers, bodies, lays, units, which rolls carry which lays) and the
   *  roll tables follow the markers. Without it the sheet is the plain roll and lay record. */
  plans?: LaySheetPlan[];
};

const m2 = (n: number) => (Math.round(n * 100) / 100).toString();

export function printLaySheet(i: LaySheetInput): boolean {
  const rolls = i.rolls || [];
  const rollCell = (r: LaySheetRoll, note = "") => {
    let svg = "";
    try {
      svg = code128Svg(r.rollId, { module: 1, height: 28, quiet: 2 }).replace("<svg ", '<svg preserveAspectRatio="none" style="height:4.2mm;width:34mm;display:block" ');
    } catch {
      svg = "";
    }
    return '<div class="rb">' + svg + '<div class="rt">' + esc(r.rollId) + (r.lot ? " &middot; lot " + esc(r.lot) : "") + "</div>" + (note ? '<div class="pl">' + esc(note) + "</div>" : "") + "</div>";
  };
  const row = (r?: LaySheetRoll, note = "") => "<tr><td class='rn'>" + (r ? rollCell(r, note) : "") + "</td><td></td><td></td><td></td><td></td></tr>";
  const table = (title: string, count: number, list: { roll?: LaySheetRoll; note?: string }[]) =>
    "<table class='t'><tr><th rowspan='2' class='rn'>Roll No.</th><th colspan='4'>" + title + "</th></tr><tr><th>Lays</th><th>Metres</th><th>Rem Metres</th><th>Reject Metres</th></tr>" +
    Array.from({ length: Math.max(count, list.length) }, (_v, k) => row(list[k] && list[k].roll, (list[k] && list[k].note) || "")).join("") +
    "</table>";

  const head =
    "<table class='h'><tr><th>Date</th><td>" + esc(i.date || today()) + "</td></tr><tr><th>PO Number</th><td>" + esc(i.poNumber) + "</td></tr><tr><th>Item Description</th><td>" + esc(i.itemDescription) + "</td></tr><tr><th>Lot Number</th><td>" + esc(i.lotNumber || "") + "</td></tr></table>";

  let body: string;
  const plans = (i.plans || []).filter((p) => p.plan.markers.length > 0);
  if (!plans.length) {
    const per1 = Math.min(rolls.length, 26);
    body = head + table("Marker 1", 26, rolls.slice(0, per1).map((r) => ({ roll: r }))) + "<div style='height:3mm'></div>" + table("Marker 2", 9, rolls.slice(per1).map((r) => ({ roll: r })));
  } else {
    // The plan: one line per marker, then totals against the order. Printed values are the plan; the boxes below stay blank for what is actually cut.
    const sumRows = plans
      .map((p) =>
        p.plan.markers
          .map(
            (m) =>
              "<tr><td class='l'>" + esc(p.fabric) + (p.role ? " (" + esc(p.role) + ")" : "") + " &middot; Marker " + esc(m.label) + "</td><td>" + m2(m.length) + "</td><td>" + (m.bodies ? m.bodies + (m.bodiesEstimated ? " est." : "") : "") +
              "</td><td>" + m.lays + "</td><td>" + (m.bodies ? m.units : "") + "</td><td>" + m2(m.metres) + "</td><td>" + (m.unplaced > 0 ? "<b>" + m.unplaced + " lay(s) have no roll</b>" : m.rolls.length) + "</td></tr>",
          )
          .join(""),
      )
      .join("");
    const tot = plans.reduce((a, p) => ({ units: a.units + p.plan.units, metres: a.metres + p.plan.metres, rolls: a.rolls + p.plan.rollMetres, diff: p.plan.unitsDiff === null || a.diff === null ? null : a.diff + p.plan.unitsDiff, ordered: Math.max(a.ordered, p.plan.orderUnits) }), { units: 0, metres: 0, rolls: 0, diff: 0 as number | null, ordered: 0 });
    const diffTxt = tot.diff === null ? "" : tot.diff === 0 ? "matches the order" : tot.diff > 0 ? "+" + tot.diff + " over the order" : tot.diff + " short of the order";
    const summary =
      "<table class='s'><tr><th class='l'>Marker plan</th><th>Length of a lay (m)</th><th>Bodies per lay</th><th>Lays</th><th>Units</th><th>Fabric (m)</th><th>Rolls</th></tr>" + sumRows +
      "<tr class='tt'><td class='l'>Plan total</td><td></td><td></td><td></td><td>" + (plans.every((p) => p.plan.markers.every((m) => m.bodies > 0)) ? tot.units : "") + "</td><td>" + m2(tot.metres) + "</td><td></td></tr></table>" +
      "<div class='nt'>Ordered " + (tot.ordered || "") + " units" + (diffTxt ? " &middot; plan " + diffTxt : "") + " &middot; fabric on the rolls " + m2(tot.rolls) + " m against " + m2(tot.metres) + " m planned. Printed figures are the plan; write what is actually cut in the boxes below. 'est.' means bodies were worked out from the rating (marker length / rating), not entered.</div>";
    const tables = plans
      .map((p) =>
        p.plan.markers
          .map((m) =>
            table(
              esc(p.fabric) + " &middot; Marker " + esc(m.label) + " &middot; " + m2(m.length) + " m a lay" + (m.bodies ? " &middot; " + m.bodies + " bodies" : "") + " &middot; " + m.lays + " lays",
              4,
              m.rolls.map((r) => ({ roll: { rollId: r.rollId, lot: r.lot }, note: "plan " + r.lays + " lay" + (r.lays === 1 ? "" : "s") + " = " + m2(r.metres) + " m, " + m2(r.rem) + " m left" })),
            ),
          )
          .join("<div style='height:3mm'></div>"),
      )
      .join("<div style='height:3mm'></div>");
    body = head + summary + tables;
  }
  const css =
    "@page{size:A4 portrait;margin:10mm}*{box-sizing:border-box}body{font-family:Calibri,Arial,Helvetica,sans-serif;font-size:11px;color:#000;margin:0}tr{page-break-inside:avoid}" +
    ".h{width:105mm;border-collapse:collapse;margin-bottom:5mm}.h th,.h td{border:1px solid #000;padding:1.2mm 2mm;text-align:left;height:6.6mm}.h th{width:38mm}.h td{color:#000;font-weight:bold}" +
    ".s{width:100%;border-collapse:collapse;margin-bottom:1.5mm;font-size:10px}.s th,.s td{border:1px solid #000;padding:.8mm 1.5mm;text-align:center}.s .l{text-align:left}.s tr.tt td{font-weight:bold}.nt{font-size:9px;margin-bottom:4mm}" +
    ".t{width:100%;border-collapse:collapse;table-layout:fixed}.t th,.t td{border:1px solid #000;padding:0 1.5mm;text-align:center;height:5.8mm}.t th{font-weight:bold}.t .rn{width:60mm;text-align:left}" +
    ".rb{display:flex;flex-direction:column;justify-content:center}.rt{font-family:'Courier New',monospace;font-size:7.5px;line-height:1.05;white-space:nowrap}.pl{font-size:7.5px;line-height:1.1;color:#333;white-space:nowrap}";
  return openAndPrint("Lay sheet " + i.poNumber, css, body, { fit: true });
}

// ---------------------------------------------------------------------------------------------------------------------
// Hourly production target sheet
// ---------------------------------------------------------------------------------------------------------------------

export type HourlySheetInput = {
  date?: string;
  line: string;
  style: string;
  supervisor?: string;
  operators?: number | string;
  dailyTarget?: number | string;
  taktSeconds?: number | string;
  /** Units per working period, in the order of the working periods. Omit to leave the targets blank. */
  hourlyTargets?: (number | string)[];
  /** The day's hourly slots and breaks from the shift calendar (production-calc shiftFor). With them the sheet's periods are the day's own; without
   *  them the sheet falls back to the factory's old fixed periods. */
  slots?: { start: string; end: string; minutes: number }[];
  breaks?: { label: string; start: string; end: string }[];
  /** The name of the shift pattern, printed in the title (for example Friday). */
  patternName?: string;
};

// The sheet's own periods. 540 minutes of work; the two breaks are printed as breaks.
const PERIODS: { t: string; m: number | null; brk?: string }[] = [
  { t: "07:00 - 08:00", m: 60 },
  { t: "08:00 - 09:00", m: 60 },
  { t: "09:00 - 09:45", m: 45 },
  { t: "09:45 - 10:00", m: null, brk: "TEA BREAK" },
  { t: "10:00 - 11:00", m: 60 },
  { t: "11:00 - 12:00", m: 60 },
  { t: "12:00 - 12:30", m: 30 },
  { t: "12:30 - 13:00", m: null, brk: "LUNCH BREAK" },
  { t: "13:00 - 14:00", m: 60 },
  { t: "14:00 - 15:00", m: 60 },
  { t: "15:00 - 16:00", m: 60 },
  { t: "16:00 - 16:45", m: 45 },
];

const hm = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

// The sheet's rows from the day's shift: each slot, and each break where it falls (in time order).
function periodsOf(i: HourlySheetInput): { t: string; m: number | null; brk?: string }[] {
  if (!i.slots || !i.slots.length) return PERIODS;
  const items = [
    ...i.slots.map((s) => ({ at: hm(s.start), p: { t: s.start + " - " + s.end, m: s.minutes } as { t: string; m: number | null; brk?: string } })),
    ...(i.breaks || []).map((b) => ({ at: hm(b.start), p: { t: b.start + " - " + b.end, m: null, brk: String(b.label || "BREAK").toUpperCase() } as { t: string; m: number | null; brk?: string } })),
  ];
  return items.sort((a, b) => a.at - b.at).map((x) => x.p);
}

export function printHourlySheet(i: HourlySheetInput): boolean {
  let k = 0;
  const rows = periodsOf(i).map((p) => {
    if (p.brk) return "<tr class='br'><td>" + p.t + "</td><td>-</td><td colspan='7'>" + p.brk + "</td></tr>";
    const ht = i.hourlyTargets && i.hourlyTargets[k] !== undefined ? esc(i.hourlyTargets[k]) : "";
    k++;
    return "<tr><td>" + p.t + "</td><td>" + p.m + "</td><td class='v'>" + ht + "</td><td></td><td></td><td></td><td></td><td></td><td></td></tr>";
  }).join("");
  const body =
    "<div class='ttl'>" + esc((i.patternName ? i.patternName.toUpperCase() + " " : i.slots ? "" : "MONDAY TO THURSDAY ") + "HOURLY PRODUCTION TARGET SHEET") + "</div>" +
    "<div class='hdr'><div>Date: <b class='v'>" + esc(i.date || today()) + "</b></div><div>Department / Line: <b class='v'>" + esc(i.line) + "</b></div><div>Product / Style: <b class='v'>" + esc(i.style) + "</b></div><div>Supervisor: <b class='v'>" + esc(i.supervisor || "") + "</b></div></div>" +
    "<div class='hdr'><div>Daily production target: <b class='v'>" + esc(i.dailyTarget ?? "") + "</b> units</div><div>Takt time: <b class='v'>" + esc(i.taktSeconds ?? "") + "</b> sec/unit</div><div>Operators: <b class='v'>" + esc(i.operators ?? "") + "</b></div><div>Effective production time: 540 minutes (9 hours)</div></div>" +
    "<table class='t'><tr><th>Time Period</th><th>Available Minutes</th><th>Hourly Target</th><th>Actual Units</th><th>Variance</th><th>Cumulative Target</th><th>Cumulative Actual</th><th>Downtime (Minutes)</th><th class='wide'>Reason / Comments</th></tr>" + rows + "</table>" +
    "<div class='tot'><b>DAILY TOTALS</b> &nbsp; Target: ________ units &nbsp; Actual: ________ units &nbsp; Variance: ________ units &nbsp; Efficiency: ________ %</div>" +
    "<div class='tot'>Main production constraint / delay: ______________________________________________________________</div>";
  const css =
    "@page{size:A4 landscape;margin:10mm}*{box-sizing:border-box}body{font-family:Calibri,Arial,Helvetica,sans-serif;font-size:11px;color:#000;margin:0}" +
    ".ttl{background:#444;color:#fff;font-weight:bold;font-size:16px;padding:3mm 4mm;margin-bottom:3mm}" +
    ".hdr{display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:4mm;margin-bottom:2.5mm}.v{color:#000}" +
    ".t{width:100%;border-collapse:collapse;table-layout:fixed}.t th{background:#555;color:#fff;font-size:9.5px;padding:1.5mm;border:1px solid #000}.t th.wide{width:60mm}" +
    ".t td{border:1px solid #000;height:9mm;text-align:center;padding:0 1mm}.t tr.br td{background:#eee;font-size:10px;height:6mm}.tot{margin-top:4mm;font-size:11px}";
  return openAndPrint("Hourly sheet " + i.line, css, body, { fit: true });
}
