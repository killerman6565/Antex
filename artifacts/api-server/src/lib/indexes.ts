import { getPool } from "./pg";
import { logger } from "./logger";

// Indexes for the columns the screens filter and join on. Without them every list is a full scan of its table, which is
// fine for tens of orders and slow at thousands. Each is CREATE INDEX IF NOT EXISTS, on a column that already exists, in its
// own try block: one failing (for example a table the module has not created yet) never stops the others or the server.
// The same statements are in scripts/dev-sync4.sql for the development database.
export const INDEXES: [string, string][] = [
  ["orders_status_idx", "orders (status)"],
  ["orders_client_idx", "orders (client)"],
  ["orders_order_no_idx", "orders (order_no)"],
  ["order_date_changes_order_idx", "order_date_changes (order_id)"],
  ["cp_attachments_order_idx", "cp_attachments (order_id)"],
  ["quality_actions_status_idx", "quality_actions (status, updated_at)"],
  ["dc_rejects_order_idx", "dc_rejects (order_id)"],
  ["audit_findings_day_idx", "audit_findings (day)"],
  ["qms_inspections_order_idx", "qms_inspections (order_id)"],
  ["robot_attendance_operator_idx", "robot_attendance (operator_id, day)"],
  ["robot_order_plan_line_idx", "robot_order_plan (line_id)"],
  ["robot_order_plan_order_idx", "robot_order_plan (order_id)"],
  ["robot_run_order_idx", "robot_run (order_id)"],
  ["orders_dispatched_idx", "orders (dispatched_date)"],
  ["orders_delivery_idx", "orders (delivery_date)"],
  ["order_units_order_idx", "order_units (order_id)"],
  ["order_colourways_order_idx", "order_colourways (order_id)"],
  ["cut_sheets_order_idx", "cut_sheets (order_id)"],
  ["invoices_order_idx", "invoices (order_id)"],
  ["invoices_date_idx", "invoices (direction, date)"],
  ["stock_txns_order_idx", "stock_txns (order_id)"],
  ["stock_txns_at_idx", "stock_txns (at)"],
  ["bundle_runs_line_day_idx", "bundle_runs (line_id, created_at)"],
  ["bundle_runs_order_idx", "bundle_runs (order_no)"],
  ["prediction_log_order_idx", "prediction_log (order_id, at DESC)"],
  ["audit_log_at_idx", "audit_log (at DESC)"],
  ["robot_dash_daily_line_idx", "robot_dash_daily (line_id, day)"],
  ["robot_scores_line_idx", "robot_scores (line_id, day)"],
  ["robot_downtime_day_idx", "robot_downtime (day)"],
  ["breakdowns_reported_idx", "breakdowns (reported_at)"],
  ["purchase_order_lines_order_idx", "purchase_order_lines (order_id)"],
];

// Changes whenever the list changes, so the indexes are checked once per version of the list and not at every start.
export const INDEXES_VERSION = String(INDEXES.length) + "-" + INDEXES.map((i) => i[0]).join("").length;

export async function ensureIndexes(): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  // One connection with no statement time limit (building an index on a big table can take longer than a request may), put back afterwards.
  const client = await getPool().connect();
  let made = 0;
  try {
    await client.query("SET statement_timeout = 0");
    for (const [name, on] of INDEXES) {
      try {
        await client.query("CREATE INDEX IF NOT EXISTS " + name + " ON " + on);
        made++;
      } catch (err: any) {
        logger.warn({ index: name, message: err && err.message }, "Could not create index");
      }
    }
  } finally {
    try { await client.query("RESET statement_timeout"); } catch { /* the connection is dropped below */ }
    client.release();
  }
  logger.info({ made, of: INDEXES.length }, "Indexes checked");
}
