// Run with: cd artifacts/fabric-wms && npx tsx src/lib/rollLabel.check.ts
(globalThis as any).window = { location: { origin: "https://x.test" } };
import { LABEL_SIZES, labelsDocument, packSheets, type LabelRoll } from "./rollLabel";
let failed = 0;
const check = (n: string, ok: boolean) => { if (!ok) failed++; console.log((ok ? "PASS " : "FAIL ") + n); };

const p = packSheets([1, 2, 3, 4, 5, 6, 7], 3);
check("7 rolls at 3 a sheet make 3 sheets", p.length === 3);
check("sheet 1 holds rolls 1, 2, 3 and sheet 2 holds 4, 5, 6", p[0].join() === "1,2,3" && p[1].join() === "4,5,6");
check("the last sheet may be part filled", p[2].join() === "7");
check("no rolls: no sheets", packSheets([], 3).length === 0);

// Different fabrics and dye lots in one delivery, 3-up: every label on a sheet is a different roll.
const rolls: LabelRoll[] = Array.from({ length: 7 }, (_v, i) => ({ rollId: "R-00" + (i + 1), type: "Fabric " + (i % 2), colour: "Lot " + i, remain: 50 + i, len: 60, storageLoc: "A" + i, supplier: "Sup" }));
for (const id of ["sheet2", "sheet3"]) {
  const size = LABEL_SIZES.find((s) => s.id === id)!;
  const html = labelsDocument(rolls, size);
  const sheets = html.split('<div class="sheet">').length - 1;
  check(id + ": sheet count is " + Math.ceil(7 / size.perSheet!), sheets === Math.ceil(7 / size.perSheet!));
  check(id + ": one label per roll, " + 7 + " in all", html.split('<div class="lb').length - 1 === 7);
  for (const r of rolls) check(id + ": " + r.rollId + " appears on a sheet, once as the big ID", html.split('class="id"').filter((x) => x.includes(">" + r.rollId + "<")).length === 1);
  check(id + ": every label has a QR code and a barcode", html.split('class="qr"').length - 1 === 7 && html.split('class="cbar"').length - 1 === 7);
  check(id + ": every label shows dye lot and bin", rolls.every((r) => html.includes("Dye lot " + r.colour) && html.includes("Bin " + r.storageLoc)));
}
for (const s of LABEL_SIZES) check(s.id + ": barcode and QR on every size", (labelsDocument([rolls[0]], s).match(/<svg /g) || []).length >= 2);
console.log(failed ? failed + " FAILED" : "ALL PASSED");
process.exit(failed ? 1 : 0);
