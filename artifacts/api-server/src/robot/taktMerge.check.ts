// Run with: cd artifacts/api-server && node_modules/.bin/tsx src/robot/taktMerge.check.ts
// Needs no database.
import { mergeTakt, taktRev } from "./taktMerge";

let failed = 0;
const check = (n: string, ok: boolean) => { if (!ok) failed++; console.log((ok ? "PASS " : "FAIL ") + n); };

const stored = { rev: 4, garments: { g1: [{ id: "a", seconds: "10" }], g2: [{ id: "b", seconds: "20" }] } };
// The other person's page started before the save that changed g2, and only edited g1.
const incoming = { garments: { g1: [{ id: "a", seconds: "12" }], g2: [{ id: "b", seconds: "99" }] } };

const m = mergeTakt(stored, incoming, ["g1"]);
check("an edited garment takes the incoming version", (m.garments as any).g1[0].seconds === "12");
check("a garment the person did not edit keeps the stored version", (m.garments as any).g2[0].seconds === "20");
check("the merge leaves the revision to the caller", m.rev === undefined);
check("the stored document is not changed", (stored.garments as any).g1[0].seconds === "10");

const old = mergeTakt(stored, incoming, undefined);
check("without a changed list the incoming document replaces the stored one", (old.garments as any).g2[0].seconds === "99");
check("an old page replace drops the revision it sent", mergeTakt(stored, { rev: 1, garments: {} }, undefined).rev === undefined);

const gone = mergeTakt(stored, { garments: { g2: [] } }, ["g1"]);
check("a changed garment missing from the incoming document is removed", !("g1" in (gone.garments as any)) && (gone.garments as any).g2.length === 1);
check("an empty changed list keeps the stored document", JSON.stringify(mergeTakt(stored, incoming, []).garments) === JSON.stringify(stored.garments));
check("a missing stored document starts empty", Object.keys(mergeTakt(null, incoming, []).garments as any).length === 0);
check("revision of a document with none is 0", taktRev({ garments: {} }) === 0 && taktRev(null) === 0);
check("revision is read from the document", taktRev({ rev: 7 }) === 7);

process.exit(failed ? 1 : 0);
