// Quality defects go to quarantine; remnants do not (they are cut and reused). The quarantine page reads the roll's bin and a
// tag in its notes: [Q|reason|date|from|decision|decided on|note].
const clean = (s: unknown) => String(s === undefined || s === null ? "" : s).replace(/[|\[\]]/g, " ").trim();

export function qTag(reason: string, from: string, note = ""): string {
  return "[Q|" + [reason, new Date().toISOString().slice(0, 10), from, "", "", note].map(clean).join("|") + "]";
}

// The reason code (the QMS list) for the first check that failed.
export function ncReasonFor(failed: string[]): string {
  if (failed[0] === "colour") return "Shade variation";
  if (failed[0] === "width or weight") return "Shrinkage or GSM out of spec";
  if (failed[0] === "packaging") return "Packing or labelling error";
  return "Fabric fault";
}

// What a receiving inspection found, as words. Empty when nothing failed (Not checked and Pass are not failures).
export function failedChecks(qc: { qcColour?: string; qcShade?: string; qcWidth?: string; qcPackaging?: string }): string[] {
  const out: string[] = [];
  if (qc.qcColour === "FAIL") out.push("colour");
  if (qc.qcShade === "FAIL") out.push("shade");
  if (qc.qcWidth === "FAIL") out.push("width or weight");
  if (qc.qcPackaging === "FAIL") out.push("packaging");
  return out;
}
