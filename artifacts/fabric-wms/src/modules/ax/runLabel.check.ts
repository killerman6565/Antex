// The run label must read back at packing exactly as it was printed at set-up.
import { parseRunLabel, runLabelPayload } from "./runLabel";
let failed = 0;
const check = (name: string, ok: boolean, seen = "") => { if (!ok) failed++; console.log((ok ? "PASS " : "FAIL ") + name + (seen ? " (" + seen + ")" : "")); };
const label = { lineId: 12, productCode: "SAMPLE-25", productName: "Sample", customer: "Sample customer A", orderNo: "SO-1", pieceWeightGpm: 5.2, tareG: 40, tolerancePct: 1.5, metresPerPiece: 250, packaging: "spool", jobNo: "JC-9", machine: "KM01" };
const read = parseRunLabel(runLabelPayload(label));
check("a run label reads back", !!read && read.lineId === 12 && read.pieceWeightGpm === 5.2 && read.tareG === 40 && read.metresPerPiece === 250 && read.packaging === "spool" && read.jobNo === "JC-9" && read.machine === "KM01", JSON.stringify(read));
check("a label printed before job and machine were added still reads", parseRunLabel("AXRUN|12|SAMPLE-25|5.2|40|1.5|250|spool")?.jobNo === "");
check("a box label is not a run label", parseRunLabel("AX-000123") === null);
if (failed) { console.log(failed + " failed"); process.exit(1); }
console.log("all passed");
