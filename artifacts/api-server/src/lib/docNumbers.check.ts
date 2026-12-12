// Run with: cd artifacts/api-server && ../../node_modules/.bin/tsx src/lib/docNumbers.check.ts
// No database: a fake transaction query function stands in for the one withTx hands out.
import { formatDocNo, nextDocNo } from "./docNumbers";
let failed = 0;
const check = (n: string, ok: boolean) => { if (!ok) failed++; console.log((ok ? "PASS " : "FAIL ") + n); };

async function main() {
  check("formats with the default width", formatDocNo("INV", 42) === "INV-00042");
  check("formats with a given width", formatDocNo("CT", 7, 6) === "CT-000007");
  check("a number wider than the width is not cut", formatDocNo("INV", 1234567) === "INV-1234567");

  const calls: { text: string; params?: unknown[] }[] = [];
  const fake = async (text: string, params?: unknown[]) => { calls.push({ text, params }); return [{ n: "7" }]; };
  const a = await nextDocNo("INV", fake);
  check("takes the number through the query function it is given", calls.length === 1 && calls[0].params![0] === "INV");
  check("the counter statement is the one atomic upsert", /INSERT INTO doc_numbers/.test(calls[0].text) && /ON CONFLICT \(prefix\) DO UPDATE/.test(calls[0].text));
  check("returns the formatted number (text count from the driver is accepted)", a === "INV-00007");
  const b = await nextDocNo("CT", fake, 6);
  check("width can follow the query function", b === "CT-000007");

  // The old call style with the width in the second place must still reach the database layer, which needs a URL we do not have here.
  let reached = false;
  try { await nextDocNo("TL", 6); } catch (e) { reached = /DATABASE_URL|database|connection/i.test(String((e as Error).message)); }
  check("the old nextDocNo(prefix, width) style still goes through the shared pool", reached);

  if (failed) { console.log(failed + " failed"); process.exit(1); }
  console.log("all passed");
}
main();
