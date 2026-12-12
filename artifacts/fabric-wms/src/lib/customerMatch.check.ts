// Run with: cd artifacts/api-server && npx tsx ../fabric-wms/src/lib/customerMatch.check.ts
import { collect, nearDuplicate, nearPairs } from "./customerMatch";
let failed = 0;
const check = (n: string, ok: boolean) => { if (!ok) failed++; console.log((ok ? "PASS " : "FAIL ") + n); };
check("Delta / DELTA Trucks are near duplicates", nearDuplicate("Delta", "DELTA Trucks"));
check("order of the arguments does not matter", nearDuplicate("DELTA Trucks", "Delta"));
check("same name different case is not a near duplicate (it is exact)", !nearDuplicate("Delta", "DELTA"));
check("Karoo Outfitters and KOS Sport are different", !nearDuplicate("Karoo Outfitters", "KOS Sport"));
check("Hexa and Hexa (Pty) Ltd are near duplicates", nearDuplicate("Hexa", "Hexa (Pty) Ltd"));
check("a shared first word only is not enough in the other direction", !nearDuplicate("Outfitters Karoo", "Karoo Outfitters"));
const c = collect({ mms: ["Delta", "Hexa ", "KOS Sport"], om: ["delta", "DELTA Trucks", "Harbour Stores"], costing: ["Hexa"] });
check("exact duplicates merge across sources", c.length === 5 && c.find((x) => x.name === "Delta")!.sources.join() === "mms,om" && c.find((x) => x.name === "Hexa")!.sources.join() === "mms,costing");
const pairs = nearPairs(c);
check("one near-duplicate pair found", pairs.length === 1 && pairs[0].join("|") === "Delta|DELTA Trucks");
console.log(failed === 0 ? "\nALL CHECKS PASSED" : "\n" + failed + " CHECK(S) FAILED");
process.exit(failed === 0 ? 0 : 1);
