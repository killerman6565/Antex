// The text in the QR code of a run label, and reading it back. No imports, so it can be checked on its own.
/** Run label: one for each run, printed when the set-up is signed. The packer scans it and the weight check fills itself in. The QR holds `AXRUN|line|product|g per metre|tare g|tolerance %|metres per piece|packaging|job|machine`. */
export type RunLabel = { lineId: number; productCode: string; productName: string; customer: string; orderNo: string; pieceWeightGpm: number; tareG: number; tolerancePct: number; metresPerPiece: number; packaging?: string; jobNo?: string; machine?: string };
export const runLabelPayload = (r: RunLabel) => ["AXRUN", r.lineId, r.productCode, r.pieceWeightGpm, r.tareG, r.tolerancePct, r.metresPerPiece, r.packaging || "", r.jobNo || "", r.machine || ""].join("|");
export function parseRunLabel(text: string): { lineId: number; productCode: string; pieceWeightGpm: number; tareG: number; tolerancePct: number; metresPerPiece: number; packaging: string; jobNo: string; machine: string } | null {
  const p = text.trim().split("|"); if (p[0] !== "AXRUN" || p.length < 7) return null;
  const r = { lineId: Number(p[1]), productCode: p[2], pieceWeightGpm: Number(p[3]), tareG: Number(p[4]) || 0, tolerancePct: Number(p[5]) || 0, metresPerPiece: Number(p[6]) || 0, packaging: p[7] || "", jobNo: p[8] || "", machine: p[9] || "" };
  return r.lineId > 0 && r.pieceWeightGpm > 0 ? r : null;
}
