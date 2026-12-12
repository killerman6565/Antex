// Operation bulletins: every demo style gets its list of operations. A style whose garment type has a benchmark time study copies it; the others get a short list built from the operations
// library with plausible times. Runs after plm (styles) and robot (time studies).
import { get, post, put, step, log } from "./lib.mjs";

const S = "bulletin";
export async function seed() {
  const styles = await get("/plm/styles");
  if (!Array.isArray(styles) || !styles.length) { log(S, "no styles, skipping"); return; }
  const ref = await get("/ref");
  const lib = (ref.operations || []).filter((o) => o.name);
  await step(S, "operation lists for the styles", async () => {
    let copied = 0, built = 0;
    for (const st of styles) {
      const cur = await get("/plm/styles/" + st.id + "/operations");
      if (cur.operations && cur.operations.length) continue;
      const r = await post("/plm/styles/" + st.id + "/operations/from-benchmark", {}, { allowFail: true });
      if (r.ok && r.data && r.data.operations && r.data.operations.length) { copied++; continue; }
      if (!lib.length) continue;
      const start = Math.abs(String(st.styleNo).split("").reduce((a, c) => a + c.charCodeAt(0), 0)) % Math.max(1, lib.length - 8);
      const ops = lib.slice(start, start + 8).map((o, i) => ({ name: o.name, operationId: o.id, machineTypeId: o.machineTypeId || "", seconds: 20 + ((i * 17 + start) % 50), skillLevel: 3 }));
      await put("/plm/styles/" + st.id + "/operations", { operations: ops }); built++;
    }
    log(S, `     ${copied} copied from a benchmark, ${built} built from the library`);
  });
}
