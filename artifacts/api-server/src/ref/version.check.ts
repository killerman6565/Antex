// Run: artifacts/api-server/node_modules/.bin/tsx artifacts/api-server/src/ref/version.check.ts
import { baseVersionOf, versionsOf } from "./version";

let bad = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) bad++;
  console.log((ok ? "ok   " : "FAIL ") + name + (ok ? "" : " got " + JSON.stringify(got) + " want " + JSON.stringify(want)));
};

eq("no doc gives zeros", versionsOf(undefined, ["a", "b"]), { a: 0, b: 0 });
eq("reads numbers", versionsOf({ a: 3, b: "7" }, ["a", "b", "c"]), { a: 3, b: 7, c: 0 });
eq("ignores junk and negatives", versionsOf({ a: -2, b: "x", c: null }, ["a", "b", "c"]), { a: 0, b: 0, c: 0 });
eq("an array doc gives zeros", versionsOf([1, 2], ["a"]), { a: 0 });
eq("not sent", baseVersionOf(undefined), undefined);
eq("empty is not sent", baseVersionOf(""), undefined);
eq("zero", baseVersionOf("0"), 0);
eq("a number", baseVersionOf("12"), 12);
eq("text is bad", baseVersionOf("abc"), null);
eq("negative is bad", baseVersionOf("-1"), null);
eq("decimal is bad", baseVersionOf("1.5"), null);
eq("huge is bad", baseVersionOf("99999999999"), null);

console.log(bad ? bad + " FAILED" : "all ok");
process.exit(bad ? 1 : 0);
