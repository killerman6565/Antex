// Every Antex route and the permission that guards it, read from the source. Used by check-access.mjs.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "artifacts", "api-server", "src", "ax");

export function axRoutes() {
  const index = readFileSync(path.join(dir, "index.ts"), "utf8");
  const file = Object.fromEntries([...index.matchAll(/^import (\w+) from "\.\/(\w+)";/gm)].map((m) => [m[1], m[2]]));
  const out = [];
  for (const [, mount, name] of index.matchAll(/^router\.use\("([^"]*)", (\w+)\);/gm)) {
    const src = readFileSync(path.join(dir, file[name] + ".ts"), "utf8");
    const guard = Object.fromEntries([...src.matchAll(/(?:const|,)\s*(\w+)\s*=\s*requirePerm\("([\w.]+)"\)/g)].map((m) => [m[1], m[2]]));
    const all = [...src.matchAll(/^\s*router\.(get|post|put|patch|delete)\(\s*"([^"]+)"\s*,\s*(.*)$/gm)];
    const written = (src.match(/^\s*router\.(get|post|put|patch|delete)\(/gm) || []).length;
    if (written !== all.length) throw new Error(file[name] + ".ts: a route is written in a way this list cannot read");
    for (const [, method, route, rest] of all) {
      const head = rest.split(/\basync\b|\(req/)[0];
      const perms = [...head.matchAll(/requirePerm\("([\w.]+)"\)/g)].map((m) => m[1]).concat(head.replace(/requirePerm\("[\w.]+"\)/g, "").split(",").map((w) => guard[w.trim()]).filter(Boolean));
      out.push({ method: method.toUpperCase(), path: (mount === "/" ? "" : mount) + route || "/", perm: perms.join("+"), file: file[name] + ".ts" });
    }
  }
  return out;
}
