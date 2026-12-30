// A product sold by the piece is printed in pieces, not metres.
import { qtyOf } from "./qty";
let failed = 0;
const check = (name: string, ok: boolean, seen = "") => { if (!ok) failed++; console.log((ok ? "PASS " : "FAIL ") + name + (seen ? " (" + seen + ")" : "")); };
check("a pack of laces says pieces", qtyOf({ metres: 145, pieceLenCm: 145 }) === "100 pieces", qtyOf({ metres: 145, pieceLenCm: 145 }));
check("tape still says metres", qtyOf({ metres: 250 }) === "250 m", qtyOf({ metres: 250 }));
check("rounding does not invent a piece", qtyOf({ metres: 1450, pieceLenCm: 145 }).endsWith("000 pieces"), qtyOf({ metres: 1450, pieceLenCm: 145 }));
if (failed) { console.log(failed + " failed"); process.exit(1); }
console.log("all passed");
