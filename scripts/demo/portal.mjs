// Customer portal: switch it on, enable two customers, publish what they see, ask for an approval, leave a question and a reply.
// Runs after sop. All names are fictional.
import { get, post, put, step, log } from "./lib.mjs";
import { STAFF } from "./cast.mjs";

const S = "portal";
export async function seed() {
  const probe = await get("/portal-admin/customers", { allowFail: true });
  const access = probe.data;
  if (!probe.ok || !Array.isArray(access)) { log(S, "portal admin not available, skipping"); return; }
  if (access.some((c) => c.enabled)) { log(S, "already seeded, skipping"); return; }
  await step(S, "switch the portal on", async () => { await put("/app-settings", { "portal.enabled": "on", "portal.shareLinks": "on" }, { allowFail: true }); });
  const orders = await get("/om/orders?scope=open&limit=400");
  const rows = Array.isArray(orders) ? orders : (orders.rows || orders.orders || []);
  const byCustomer = new Map();
  const idByName = new Map(access.map((c) => [c.name, c.id]));
  for (const o of rows) { const cid = o.customerId || idByName.get(o.client); if (cid) byCustomer.set(cid, [...(byCustomer.get(cid) || []), o]); }
  const picked = [...byCustomer.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 2);
  for (const [cid, list] of picked) {
    await step(S, "enable customer " + cid, async () => {
      await put("/portal-admin/customers/" + cid, { enabled: true, autoPublishDays: 0, showStock: false, showInvoices: false });
      await post("/portal-admin/customers/" + cid + "/users", { email: "buyer@" + String(cid).toLowerCase().replace(/[^a-z0-9]/g, "") + ".example", name: "Demo buyer" }, { allowFail: true });
      for (const [i, o] of list.slice(0, 6).entries()) {
        const kind = i === 1 ? "at_risk" : i === 3 ? "late" : "on_track";
        const exp = new Date(Date.now() + (kind === "on_track" ? 0 : kind === "at_risk" ? 4 : 9) * 864e5 + 14 * 864e5).toISOString().slice(0, 10);
        await put("/portal-admin/orders/" + o.id + "/publish", { status: kind, expectedDate: exp, reason: kind === "on_track" ? "" : kind === "at_risk" ? "Material delay" : "Production delay", by: STAFF[0] }, { allowFail: true });
      }
      if (list[0]) await post("/portal-admin/orders/" + list[0].id + "/approvals", { kind: "sample", stepKey: "", neededBy: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10), effect: "The delivery date moves by a day for each day this is late.", by: STAFF[0] }, { allowFail: true });
      if (list[2]) await post("/portal-admin/orders/" + list[2].id + "/approvals", { kind: "lab dip", neededBy: new Date(Date.now() + 8 * 864e5).toISOString().slice(0, 10), by: STAFF[0] }, { allowFail: true });
    });
  }
  const first = picked[0] && picked[0][1][0];
  if (first) await step(S, "a customer question and a reply", async () => {
    const r = await post("/portal/orders/" + first.id + "/messages?as=" + picked[0][0], { body: "Can you confirm the carton count for this order before it ships?" }, { allowFail: true });
    await post("/portal-admin/orders/" + first.id + "/reply", { body: "Confirmed: 42 cartons of 24 units. The packing list is posted once it ships.", by: STAFF[1] }, { allowFail: true });
  });
}
