// Critical path at Sync level: gives the steps added in phase 4a their implied dates, assigns some overdue steps to people with a manager and a comment,
// and puts a category on the Repeat order template. Runs after om and plm (jobs, styles and categories exist). All names are fictional.
import { get, post, put, step, log } from "./lib.mjs";
import { STAFF } from "./cast.mjs";

const S = "cp";

export async function seed() {
  const done = (await get("/om/cp-assign")).length;
  if (done > 0) { log(S, "critical path assignments already seeded, skipping"); return; }

  await step(S, "new steps (fabric, trims, cut sheet, examining) marked done on jobs already past them", async () => {
    const r = await post("/om/cp-backfill");
    log(S, `     ${r.recorded} step dates recorded`);
  });

  await step(S, "Underwear category on the Repeat order template", async () => {
    const x = await get("/om/cp-extras");
    const repeat = x.templates.find((t) => t.name === "Repeat order");
    const org = await get("/plm/organisation");
    const cat = org.categories.find((c) => c.name === "Underwear");
    if (repeat && cat) {
      await put(`/plm/organisation/categories/${cat.id}`, { cp_template_id: repeat.id });
      // the jobs of its styles follow it: touch each style so they take the category
      for (const st of (await get("/plm/styles?categoryId=" + cat.id))) await put(`/plm/styles/${st.id}`, { categoryId: cat.id });
    }
  });

  await step(S, "overdue steps assigned to people, with a manager and a comment", async () => {
    const od = await get("/om/cp-reports/overdue");
    const rows = od.rows.filter((r) => r.critical).slice(0, 14);
    const comments = ["Chased the supplier, promised by Friday", "Waiting for customer approval", "Pattern with the designer", "Booked for next week", "Sample sent by courier", "Needs a decision from management"];
    let i = 0;
    for (const r of rows) {
      await put(`/om/cp-assign/${r.orderId}/${r.stepKey}`, { assignedTo: STAFF[i % STAFF.length], manager: STAFF[(i + 1) % STAFF.length], comments: comments[i % comments.length] });
      i++;
    }
    log(S, `     ${rows.length} steps assigned`);
  });
}
