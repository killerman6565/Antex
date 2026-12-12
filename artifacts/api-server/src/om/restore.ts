import type { IRouter, Request, Response } from "express";
import { sql } from "drizzle-orm";
import { db } from "./db";
import { cpReady } from "./controlPanel";
import { requireAdmin } from "../lib/authorization";

// Tables restored from an export made by the standalone app (GET /api/backup there).
// "replace" tables are cleared first so edited settings win over seeded defaults.
const REPLACE = ["cp_steps", "cp_settings", "cp_customers", "cp_lines", "capacity_settings", "capacity_history", "factory_capacity_settings"];
const KEEP = ["orders", "cp_order_details", "cp_step_details", "cp_readiness", "cp_readiness_override", "cp_template_versions", "cp_order_template", "critical_path_actuals_v2"];

export function registerRestore(app: IRouter) {
  app.post("/restore", requireAdmin, async (req: Request, res: Response) => {
    try {
      await cpReady;
      const tables = (req.body && req.body.tables) || {};
      const inserted: Record<string, number> = {};
      const skipped: Record<string, number> = {};
      // Everything runs in one transaction so a failure part way leaves the factory data as it was.
      await db.transaction(async (tx) => {
        for (const name of [...REPLACE, ...KEEP]) {
          const rows = tables[name];
          if (!Array.isArray(rows) || rows.length === 0) continue;
          const ident = sql.raw('"' + name + '"');
          // Only the columns that the export carries and that exist in the table. Missing keys keep their column default instead of becoming NULL.
          const colsRes: any = await tx.execute(sql`SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ${name}`);
          const tableCols = new Set<string>((colsRes.rows || []).map((r: any) => String(r.column_name)));
          const first = rows[0] && typeof rows[0] === "object" ? rows[0] : {};
          const cols = Object.keys(first).filter((k) => tableCols.has(k));
          if (cols.length === 0) continue;
          const colList = sql.raw(cols.map((c) => '"' + c.replace(/"/g, '""') + '"').join(", "));
          if (REPLACE.includes(name)) await tx.execute(sql`DELETE FROM ${ident}`);
          const r: any = await tx.execute(
            sql`INSERT INTO ${ident} (${colList}) SELECT ${colList} FROM json_populate_recordset(NULL::${ident}, ${JSON.stringify(rows)}::json) ON CONFLICT DO NOTHING`,
          );
          const n = r.rowCount ?? 0;
          inserted[name] = n;
          if (rows.length > n) skipped[name] = rows.length - n;
          // pg_get_serial_sequence raises an error for a table with no id column, and an error inside the transaction would undo the whole restore: ask only where there is one.
          if (tableCols.has("id")) {
            const seq: any = await tx.execute(sql`SELECT pg_get_serial_sequence(${name}, 'id') AS s`);
            const s = seq.rows[0]?.s;
            if (s) await tx.execute(sql`SELECT setval(${s}, GREATEST((SELECT COALESCE(MAX(id), 1) FROM ${ident}), 1))`);
          }
        }
      });
      res.json({ ok: true, inserted, skipped });
    } catch (e: any) {
      console.error("[om restore]", e.message);
      // A row the table refuses (a missing required value, a wrong type) is a problem with the file, not with the server: say so, and say that nothing was changed.
      const code = String((e && (e.code || (e.cause && e.cause.code))) || "");
      const fileProblem = /^(22|23)/.test(code) || /violates|invalid input|null value/i.test(String((e && e.message) || ""));
      if (fileProblem) res.status(400).json({ message: "The export has a row that the table does not accept, so nothing was restored and nothing was changed." });
      else res.status(500).json({ message: e.message });
    }
  });
}
