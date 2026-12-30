// How a quantity reads on labels and paper: pieces for something sold by the piece, metres for everything else. No imports, so it can be checked on its own.
const n = (v: number) => v.toLocaleString("en-ZA", { maximumFractionDigits: 0 }); // whole metres, as the labels always printed them
export const qtyOf = (u: { metres: number; pieceLenCm?: number | null }): string => (u.pieceLenCm ? n(Math.round((u.metres * 100) / u.pieceLenCm)) + " pieces" : n(u.metres) + " m");
