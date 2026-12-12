// Reading a quantity from a request. parseFloat is not used: it turns "5abc" into 5 and "abc" into NaN, and NaN slips past
// checks written as "qty <= 0". These return a plain number, or null when the value is not a real number (or not in range).

const LIMIT = 1e9;

export function cleanNumber(v: unknown): number | null {
  let n: number;
  if (typeof v === "number") n = v;
  else if (typeof v === "string") {
    const s = v.trim();
    if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
    n = Number(s);
  } else return null;
  return Number.isFinite(n) && Math.abs(n) <= LIMIT ? n : null;
}

// More than zero (metres to issue, return, a roll length).
export function positiveNumber(v: unknown): number | null {
  const n = cleanNumber(v);
  return n !== null && n > 0 ? n : null;
}

// Zero or more (a counted balance, a cost).
export function nonNegativeNumber(v: unknown): number | null {
  const n = cleanNumber(v);
  return n !== null && n >= 0 ? n : null;
}
