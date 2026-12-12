import { sql, type SQL } from "drizzle-orm";

// ?orderIds=1,2,3 as a list of ids, or null when the query is absent or holds no id (so the default answer stays the whole table).
export function idList(v: unknown): string[] | null {
  if (v === undefined || v === null || String(v).trim() === "") return null;
  const list = String(v).split(",").map((x) => x.trim()).filter(Boolean).slice(0, 500);
  return list.length ? list : null;
}

// A list for IN (...). Drizzle turns a JavaScript array parameter into ($1, $2, ...), which Postgres reads as a row, not an array, so `= ANY(${list})` fails with
// a syntax error. `IN (${sqlList(list)})` works for any length. The caller must not pass an empty list (IN () is not valid SQL).
export function sqlList(values: (string | number)[]): SQL {
  return sql.join(values.map((v) => sql`${v}`), sql`, `);
}
