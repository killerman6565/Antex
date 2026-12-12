// Run with: cd artifacts/api-server && ./node_modules/.bin/tsx src/ref/unify.check.ts
import { listsHash } from "./unify";
let failed = 0;
const check = (n: string, ok: boolean) => { if (!ok) failed++; console.log((ok ? "PASS " : "FAIL ") + n); };

const g = [{ id: "g1", name: "Shirt", smv: "12" }];
const l = [{ id: "l1", name: "Line 1", active: true }];
const o = [{ id: "o1", name: "Thandi" }];

check("same lists give the same fingerprint", listsHash(g, l, o) === listsHash(JSON.parse(JSON.stringify(g)), l, o));
check("key order does not matter (Postgres reorders keys)", listsHash([{ name: "Shirt", id: "g1", smv: "12" }], l, o) === listsHash(g, l, o));
check("an undefined value is the same as a missing key", listsHash([{ id: "g1", name: "Shirt", smv: "12", x: undefined }], l, o) === listsHash(g, l, o));
check("a changed SMV changes the fingerprint", listsHash([{ id: "g1", name: "Shirt", smv: "13" }], l, o) !== listsHash(g, l, o));
check("a changed line changes the fingerprint", listsHash(g, [{ id: "l1", name: "Line 1", active: false }], o) !== listsHash(g, l, o));
check("a removed operator changes the fingerprint", listsHash(g, l, []) !== listsHash(g, l, o));
check("a lists swap is not mistaken for no change", listsHash(l, g, o) !== listsHash(g, l, o));

if (failed) { console.log(failed + " failed"); process.exit(1); }
console.log("all passed");
