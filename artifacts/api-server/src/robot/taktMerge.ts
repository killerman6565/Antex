// Pure helpers for saving the time study document without one person wiping out another.
// The document is { garments: { [garmentId]: operations[] }, rev?: number }. Run the check with:
//   cd artifacts/api-server && node_modules/.bin/tsx src/robot/taktMerge.check.ts

type Doc = { garments?: Record<string, unknown[]>; rev?: number; [k: string]: unknown };

// The revision stored in the document. A document saved before revisions existed counts as 0.
export function taktRev(doc: unknown): number {
  const r = doc && typeof doc === "object" ? Number((doc as Doc).rev) : 0;
  return Number.isFinite(r) && r > 0 ? Math.floor(r) : 0;
}

// Puts the garments the person edited (changed) on top of what is stored now and keeps every other garment as stored.
// A changed garment that is missing from the incoming document was emptied or removed by that person, so it is removed.
// Without a changed list (an old page) the incoming document replaces the stored one, as it always did.
// The revision is not set here: the caller sets it.
export function mergeTakt(stored: unknown, incoming: unknown, changed?: unknown): Doc {
  const inc: Doc = incoming && typeof incoming === "object" ? (incoming as Doc) : { garments: {} };
  if (!Array.isArray(changed)) {
    const { rev: _drop, ...rest } = inc;
    return { ...rest, garments: { ...(inc.garments || {}) } };
  }
  const base: Doc = stored && typeof stored === "object" ? (stored as Doc) : { garments: {} };
  const { rev: _old, ...rest } = base;
  const garments: Record<string, unknown[]> = { ...(base.garments || {}) };
  const incGarments = inc.garments || {};
  for (const id of changed) {
    const key = String(id);
    if (Object.prototype.hasOwnProperty.call(incGarments, key) && Array.isArray(incGarments[key])) garments[key] = incGarments[key];
    else delete garments[key];
  }
  return { ...rest, garments };
}
