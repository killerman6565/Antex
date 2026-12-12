// Backups: one backup made now, so the Backups page in Settings shows a real entry. Runs last.
import { get, post, step, log } from "./lib.mjs";

const S = "backup";
export async function seed() {
  const l = await get("/backup/list", { allowFail: true });
  if (!l.ok) { log(S, "backups not available, skipping"); return; }
  if (l.data.rows.some((r) => r.status === "ok")) { log(S, "already has a backup, skipping"); return; }
  await step(S, "first backup", async () => { await post("/backup/run", { by: "Demo seed" }); for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 500)); const x = await get("/backup/list"); if (!x.running) break; } });
}
