import { buildXlsx, readXlsx } from "./xlsxLite";
import type { FabricQuality } from "./useFabricCatalogue";

// The BMA import template: one row per roll. Every supplier's packing list is
// copied into this one layout, so the system only ever has to read one format.
export const TEMPLATE_HEADERS = [
  "Supplier",
  "Delivery note / invoice",
  "PO number",
  "Expected date (DD/MM/YYYY)",
  "Fabric type",
  "Colour",
  "Supplier roll no.",
  "Supplier dye lot",
  "Metres",
  "Customer",
  "Kg (optional)",
  "Width cm (optional)",
  "GSM (optional)",
  "Price per metre (optional)",
];

export function buildImportTemplate(catalogue: FabricQuality[], customers: string[]): Uint8Array {
  const fabricRows: (string | number)[][] = [["Fabric type", "Colour"]];
  for (const q of catalogue) {
    if (q.archived) continue;
    for (const c of q.colours || []) if (!c.archived) fabricRows.push([q.quality, c.colour]);
  }
  const custRows: (string | number)[][] = [["Customer"]];
  customers.forEach((c) => custRows.push([c]));

  const help: string[][] = [
    ["How to use this template"],
    [""],
    ["1. One row per roll on the supplier packing list. Do not change the column headings or their order."],
    ["2. Supplier, Fabric type, Colour and Metres are required. Everything else can stay empty."],
    ["3. Fabric type and Colour must match the Fabrics sheet exactly. A new fabric must be added in Settings first."],
    ["4. Rows with the same Supplier, Delivery note, PO, Expected date and Customer become one expected delivery."],
    ["5. Supplier dye lot is the lot printed on the roll label. Roll numbers and lots can be text."],
    ["6. Metres are the packing list length per roll. Use a point for decimals (98.5)."],
    ["7. Keep this layout when you copy from a supplier's sheet. Delete nothing from the heading row."],
  ];

  return buildXlsx([
    { name: "Rolls", rows: [TEMPLATE_HEADERS], widths: [24, 22, 14, 24, 16, 16, 18, 18, 10, 16, 12, 16, 12, 20] },
    { name: "Fabrics", rows: fabricRows, widths: [20, 20] },
    { name: "Customers", rows: custRows, widths: [24] },
    { name: "How to use", rows: help, widths: [110], headerRow: true },
  ]);
}

export function downloadBytes(bytes: Uint8Array, filename: string) {
  const blob = new Blob([bytes as any], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export type ImportRow = {
  rowNo: number;
  supplier: string;
  dn: string;
  po: string;
  expectedDate: string;
  type: string;
  supplierRollNo: string;
  lot: string;
  metres: number;
  customer: string;
  kg: string;
  width: string;
  gsm: string;
  price: string;
};
export type ImportProblem = { row: number; error: string };
export type ImportResult = { rows: ImportRow[]; problems: ImportProblem[]; headerOk: boolean; newFabrics?: { quality: string; colour: string }[] };

function keyFor(h: string): string {
  const x = h.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  if (/roll/.test(x)) return "roll";
  if (/lot/.test(x)) return "lot";
  if (/price/.test(x)) return "price";
  if (/supplier/.test(x)) return "supplier";
  if (/deliver|invoice|\bdn\b|note/.test(x)) return "dn";
  if (/^po\b|po number|purchase/.test(x)) return "po";
  if (/expected|date|eta/.test(x)) return "date";
  if (/quality|fabric type/.test(x)) return "quality";
  if (/colour|color/.test(x)) return "colour";
  if (/metre|meter|length/.test(x)) return "metres";
  if (/customer/.test(x)) return "customer";
  if (/\bkg\b|weight/.test(x)) return "kg";
  if (/width/.test(x)) return "width";
  if (/gsm/.test(x)) return "gsm";
  return "";
}

function pad2(n: number | string): string {
  return String(n).padStart(2, "0");
}

export function normDate(v: string): string {
  const s = String(v || "").trim();
  if (!s) return "";
  if (/^\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (n > 20000 && n < 80000) {
      const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000);
      return pad2(d.getUTCDate()) + "/" + pad2(d.getUTCMonth() + 1) + "/" + d.getUTCFullYear();
    }
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return iso[3] + "/" + iso[2] + "/" + iso[1];
  const dm = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})$/.exec(s);
  if (dm) return pad2(dm[1]) + "/" + pad2(dm[2]) + "/" + (dm[3].length === 2 ? "20" + dm[3] : dm[3]);
  return s;
}

function num(v: string): number {
  const s = String(v || "").replace(/\s/g, "");
  if (!s) return NaN;
  return parseFloat(s.indexOf(",") >= 0 && s.indexOf(".") < 0 ? s.replace(",", ".") : s);
}

export async function parseImportFile(file: File, validTypes: string[]): Promise<ImportResult> {
  const grid = await readXlsx(await file.arrayBuffer());
  const problems: ImportProblem[] = [];

  let headerAt = -1;
  let cols: Record<string, number> = {};
  for (let r = 0; r < Math.min(grid.length, 15); r++) {
    const m: Record<string, number> = {};
    grid[r].forEach((h, c) => {
      const k = keyFor(h);
      if (k && m[k] === undefined) m[k] = c;
    });
    if (m.quality !== undefined && m.colour !== undefined && m.metres !== undefined) {
      headerAt = r;
      cols = m;
      break;
    }
  }
  if (headerAt < 0) return { rows: [], problems: [{ row: 0, error: "Could not find the heading row. Use the BMA template (Fabric type, Colour and Metres columns are required)." }], headerOk: false };

  const lookup = new Map(validTypes.map((t) => [t.toLowerCase(), t]));
  const get = (row: string[], k: string) => (cols[k] === undefined ? "" : String(row[cols[k]] ?? "").trim());
  const rows: ImportRow[] = [];
  const newMap = new Map<string, { quality: string; colour: string }>();

  for (let r = headerAt + 1; r < grid.length; r++) {
    const row = grid[r];
    if (row.every((v) => String(v).trim() === "")) continue;
    const rowNo = r + 1;
    const supplier = get(row, "supplier");
    const quality = get(row, "quality");
    const colour = get(row, "colour");
    const metres = num(get(row, "metres"));
    const typeKey = (quality + " " + colour).trim().toLowerCase();
    const type = lookup.get(typeKey);
    if (!supplier) problems.push({ row: rowNo, error: "Supplier is missing" });
    if (!quality || !colour) problems.push({ row: rowNo, error: "Fabric type and Colour are both required" });
    else if (!type && !newMap.has(typeKey)) newMap.set(typeKey, { quality, colour });
    if (!(metres > 0)) problems.push({ row: rowNo, error: "Metres must be a number more than 0" });
    rows.push({
      rowNo,
      supplier,
      dn: get(row, "dn"),
      po: get(row, "po"),
      expectedDate: normDate(get(row, "date")),
      type: type || (quality + " " + colour).trim(),
      supplierRollNo: get(row, "roll"),
      lot: get(row, "lot"),
      metres: isNaN(metres) ? 0 : metres,
      customer: get(row, "customer"),
      kg: get(row, "kg"),
      width: get(row, "width"),
      gsm: get(row, "gsm"),
      price: get(row, "price"),
    });
  }
  if (!rows.length && !problems.length) problems.push({ row: 0, error: "The file has a heading row but no rolls." });
  return { rows, problems, headerOk: true, newFabrics: Array.from(newMap.values()) };
}
