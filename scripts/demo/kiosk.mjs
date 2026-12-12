// Kiosk: a station for each demo sewing line and one each for the cutting table, examining, packing, the gate, the fabric store, the trims store, the quality inspector and the workshop,
// so the tablets can be tried at once. Runs last. The server makes one station of each kind except the lines when it starts (kiosk/index.ts), so a fresh database already has those:
// this seed adds only what is missing, kind by kind, and the demo line stations.
import { get, post, step, log } from "./lib.mjs";

const S = "kiosk";
const KINDS = [["Cutting table", "cutting"], ["Examining table", "examining"], ["Packing station", "packing"], ["Gate", "gate"], ["Fabric store", "store"], ["Trims store", "trims"], ["Quality inspector", "quality"], ["Workshop", "workshop"]];

export async function seed() {
  const have = await get("/kiosk/stations?all=1");
  if (!have.some((x) => x.kind === "line")) {
    await step(S, "a station for each demo line", async () => {
      const lines = ((await get("/robot/config")).lines || []).filter((l) => l.demo || /^demo line/i.test(l.name));
      for (const l of lines) await post("/kiosk/stations", { name: l.name + " tablet", kind: "line", lineId: l.id });
    });
  }
  for (const [name, kind] of KINDS) {
    if (!have.some((x) => x.kind === kind)) await step(S, "a " + kind + " tablet", async () => { await post("/kiosk/stations", { name, kind }); });
  }
  log(S, "stations checked");
}
