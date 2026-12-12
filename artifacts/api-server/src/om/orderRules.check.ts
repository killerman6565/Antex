// Run with: cd artifacts/api-server && node_modules/.bin/tsx src/om/orderRules.check.ts
import { createOrderBody, updateOrderBody, orderStatus, badBody } from "./orderRules";
import { idList } from "./idList";
let failed = 0;
const check = (n: string, ok: boolean) => { if (!ok) failed++; console.log((ok ? "PASS " : "FAIL ") + n); };

const base = { client: "Karoo Outfitters", orderNo: "PO1", orderedQuantity: 100, status: "Prepping" };
check("a normal order is accepted", createOrderBody.safeParse(base).success);
check("a negative quantity is refused", !createOrderBody.safeParse({ ...base, orderedQuantity: -5 }).success);
check("a huge quantity is refused", !createOrderBody.safeParse({ ...base, orderedQuantity: 1e12 }).success);
check("abc as a quantity is refused with a plain message", (() => { const r = createOrderBody.safeParse({ ...base, orderedQuantity: "abc" }); return !r.success && /whole numbers/.test(badBody(r.error) || ""); })());
check("a number typed as text is accepted", createOrderBody.safeParse({ ...base, orderedQuantity: "250" }).success);
check("a fraction is refused", !createOrderBody.safeParse({ ...base, orderedQuantity: 10.5 }).success);
check("a status typo is refused", !createOrderBody.safeParse({ ...base, status: "Dispached" }).success);
check("the customer is required on create", !createOrderBody.safeParse({ orderNo: "PO1" }).success);
check("dispatched above ordered is refused when both are sent", !createOrderBody.safeParse({ ...base, dispatchedQuantity: 101 }).success);
check("dispatched equal to ordered is fine", createOrderBody.safeParse({ ...base, dispatchedQuantity: 100 }).success);
check("update may send one field only", updateOrderBody.safeParse({ cutQuantity: 40 }).success);
check("update with only dispatched is not compared (no ordered sent)", updateOrderBody.safeParse({ dispatchedQuantity: 9999 }).success);
check("update refuses dispatched above ordered when both are sent", !updateOrderBody.safeParse({ orderedQuantity: 10, dispatchedQuantity: 11 }).success);
check("update keeps only known fields", (() => { const r: any = updateOrderBody.safeParse({ cutQuantity: 1, bogus: "x" }); return r.success && r.data.bogus === undefined; })());
check("the bulk status list knows Cancelled", orderStatus.safeParse("Cancelled").success);

check("idList: absent means no filter", idList(undefined) === null && idList("") === null);
check("idList splits and trims", JSON.stringify(idList("1, 2 ,3,,")) === JSON.stringify(["1", "2", "3"]));
check("idList caps at 500", (idList(Array.from({ length: 900 }, (_, i) => i).join(",")) || []).length === 500);

if (failed) { console.log(failed + " FAILED"); process.exit(1); }
console.log("all passed");
