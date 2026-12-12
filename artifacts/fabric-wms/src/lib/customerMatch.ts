// De-duplication of customer names collected from MMS, Order Management, Costing and the shared list.
// Exact duplicates are the same name after trimming, ignoring case and extra spaces.
// Near duplicates are names where one is the other plus extra words, like "Delta" and "DELTA Trucks".

const NOISE = new Set(["pty", "ltd", "limited", "sa", "the", "and", "co", "cc", "inc", "group", "trading", "south", "africa", "pty)", "(pty)"]);

export const keyOf = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

function tokens(s: string): string[] {
  return keyOf(s)
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(" ")
    .filter((t) => t && !NOISE.has(t));
}

export function nearDuplicate(a: string, b: string): boolean {
  if (keyOf(a) === keyOf(b)) return false;
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.length || !tb.length) return false;
  const [small, big] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  // Every word of the shorter name appears, in order, at the start of the longer one.
  return small.every((t, i) => big[i] === t);
}

export type Collected = { name: string; sources: string[] };

// Collects names from several sources. Exact duplicates are merged and remember which sources had them.
export function collect(sources: Record<string, string[]>): Collected[] {
  const map = new Map<string, Collected>();
  Object.keys(sources).forEach((src) => {
    (sources[src] || []).forEach((raw) => {
      const name = String(raw || "").trim().replace(/\s+/g, " ");
      if (!name) return;
      const k = keyOf(name);
      const hit = map.get(k);
      if (hit) {
        if (hit.sources.indexOf(src) < 0) hit.sources.push(src);
      } else {
        map.set(k, { name, sources: [src] });
      }
    });
  });
  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
}

export function nearPairs(list: { name: string }[]): [string, string][] {
  const out: [string, string][] = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (nearDuplicate(list[i].name, list[j].name)) out.push([list[i].name, list[j].name]);
  return out;
}
