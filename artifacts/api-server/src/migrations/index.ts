// The migration list. Each file in artifacts/api-server/migrations is embedded in the bundle as text (loader in build.mjs).
// Add new files here, in order, and run `node scripts/dev-sync-all.mjs` from the repo root to refresh scripts/dev-sync-all.sql.
import m0001 from "../../migrations/0001_foundation.sql";
import m0002 from "../../migrations/0002_stores.sql";
import m0003 from "../../migrations/0003_masters.sql";
import m0004 from "../../migrations/0004_jobs.sql";
import m0005 from "../../migrations/0005_order_units_position.sql";
import m0006 from "../../migrations/0006_shift_efficiency.sql";
import m0007 from "../../migrations/0007_critical_path.sql";
import m0008 from "../../migrations/0008_prediction.sql";
import m0009 from "../../migrations/0009_purchasing.sql";
import m0010 from "../../migrations/0010_requisitions.sql";
import m0011 from "../../migrations/0011_cutting.sql";
import m0012 from "../../migrations/0012_stock_operations.sql";
import m0013 from "../../migrations/0013_quality.sql";
import m0014 from "../../migrations/0014_maintenance.sql";
import m0015 from "../../migrations/0015_finished_goods.sql";
import m0016 from "../../migrations/0016_finance.sql";
import m0017 from "../../migrations/0017_reports.sql";
import m0018 from "../../migrations/0018_app_settings.sql";
import m0019 from "../../migrations/0019_startup_tasks.sql";
import m0020 from "../../migrations/0020_daily_facts.sql";
import m0021 from "../../migrations/0021_rename_capacity_columns.sql";
import m0022 from "../../migrations/0022_calls.sql";
import m0023 from "../../migrations/0023_style_operations.sql";
import m0024 from "../../migrations/0024_asset_care.sql";
import m0025 from "../../migrations/0025_flow.sql";
import m0026 from "../../migrations/0026_improvement.sql";
import m0027 from "../../migrations/0027_quality_loop.sql";
import m0028 from "../../migrations/0028_planning_cash.sql";
import m0029 from "../../migrations/0029_portal.sql";
import m0030 from "../../migrations/0030_people_safety_utilities.sql";
import m0031 from "../../migrations/0031_idempotency.sql";
import m0032 from "../../migrations/0032_assistant_chain_backup.sql";
import m0033 from "../../migrations/0033_bill_allocation.sql";
import m0034 from "../../migrations/0034_bill_allocation_lines.sql";
import m0035 from "../../migrations/0035_cp_source.sql";
import m0036 from "../../migrations/0036_cut_flow.sql";
import m0037 from "../../migrations/0037_bundle_rework.sql";
import m0038 from "../../migrations/0038_antex.sql";
import m0039 from "../../migrations/0039_antex_inbox.sql";
import m0045 from "../../migrations/0045_antex_orders_dispatch.sql";
import m0046 from "../../migrations/0046_antex_orders_close.sql";
import m0047 from "../../migrations/0047_antex_speeds.sql";
import m0048 from "../../migrations/0048_antex_draft_part.sql";
import m0049 from "../../migrations/0049_antex_working_time.sql";
import m0050 from "../../migrations/0050_antex_undo.sql";
import m0051 from "../../migrations/0051_antex_tablet.sql";
import m0052 from "../../migrations/0052_antex_minute_rate.sql";
import m0053 from "../../migrations/0053_antex_targets.sql";
import m0054 from "../../migrations/0054_antex_sent.sql";
import m0055 from "../../migrations/0055_antex_places.sql";
import m0056 from "../../migrations/0056_antex_changeovers.sql";
import m0057 from "../../migrations/0057_antex_ready.sql";
import m0058 from "../../migrations/0058_antex_paste.sql";
import m0059 from "../../migrations/0059_antex_pieces.sql";
import m0060 from "../../migrations/0060_antex_madefrom.sql";
import m0061 from "../../migrations/0061_antex_checks.sql";
import m0062 from "../../migrations/0062_antex_labels.sql";
import m0063 from "../../migrations/0063_antex_sage.sql";
import m0064 from "../../migrations/0064_antex_health.sql";
import m0044 from "../../migrations/0044_antex_shift_hr.sql";
import m0043 from "../../migrations/0043_antex_costing.sql";
import m0042 from "../../migrations/0042_antex_purchasing.sql";
import m0041 from "../../migrations/0041_antex_care.sql";
import m0040 from "../../migrations/0040_antex_quality.sql";

export type Migration = { id: string; sql: string };

export const MIGRATIONS: Migration[] = [
  { id: "0001_foundation", sql: m0001 },
  { id: "0002_stores", sql: m0002 },
  { id: "0003_masters", sql: m0003 },
  { id: "0004_jobs", sql: m0004 },
  { id: "0005_order_units_position", sql: m0005 },
  { id: "0006_shift_efficiency", sql: m0006 },
  { id: "0007_critical_path", sql: m0007 },
  { id: "0008_prediction", sql: m0008 },
  { id: "0009_purchasing", sql: m0009 },
  { id: "0010_requisitions", sql: m0010 },
  { id: "0011_cutting", sql: m0011 },
  { id: "0012_stock_operations", sql: m0012 },
  { id: "0013_quality", sql: m0013 },
  { id: "0014_maintenance", sql: m0014 },
  { id: "0015_finished_goods", sql: m0015 },
  { id: "0016_finance", sql: m0016 },
  { id: "0017_reports", sql: m0017 },
  { id: "0018_app_settings", sql: m0018 },
  { id: "0019_startup_tasks", sql: m0019 },
  { id: "0020_daily_facts", sql: m0020 },
  { id: "0021_rename_capacity_columns", sql: m0021 },
  { id: "0022_calls", sql: m0022 },
  { id: "0023_style_operations", sql: m0023 },
  { id: "0024_asset_care", sql: m0024 },
  { id: "0025_flow", sql: m0025 },
  { id: "0026_improvement", sql: m0026 },
  { id: "0027_quality_loop", sql: m0027 },
  { id: "0028_planning_cash", sql: m0028 },
  { id: "0029_portal", sql: m0029 },
  { id: "0030_people_safety_utilities", sql: m0030 },
  { id: "0031_idempotency", sql: m0031 },
  { id: "0032_assistant_chain_backup", sql: m0032 },
  { id: "0033_bill_allocation", sql: m0033 },
  { id: "0034_bill_allocation_lines", sql: m0034 },
  { id: "0035_cp_source", sql: m0035 },
  { id: "0036_cut_flow", sql: m0036 },
  { id: "0037_bundle_rework", sql: m0037 },
  { id: "0038_antex", sql: m0038 },
  { id: "0039_antex_inbox", sql: m0039 },
  { id: "0045_antex_orders_dispatch", sql: m0045 },
  { id: "0044_antex_shift_hr", sql: m0044 },
  { id: "0043_antex_costing", sql: m0043 },
  { id: "0042_antex_purchasing", sql: m0042 },
  { id: "0041_antex_care", sql: m0041 },
  { id: "0040_antex_quality", sql: m0040 },
  { id: "0046_antex_orders_close", sql: m0046 },
  { id: "0047_antex_speeds", sql: m0047 },
  { id: "0048_antex_draft_part", sql: m0048 },
  { id: "0049_antex_working_time", sql: m0049 },
  { id: "0050_antex_undo", sql: m0050 },
  { id: "0051_antex_tablet", sql: m0051 },
  { id: "0052_antex_minute_rate", sql: m0052 },
  { id: "0053_antex_targets", sql: m0053 },
  { id: "0054_antex_sent", sql: m0054 },
  { id: "0055_antex_places", sql: m0055 },
  { id: "0056_antex_changeovers", sql: m0056 },
  { id: "0057_antex_ready", sql: m0057 },
  { id: "0058_antex_paste", sql: m0058 },
  { id: "0059_antex_pieces", sql: m0059 },
  { id: "0060_antex_madefrom", sql: m0060 },
  { id: "0061_antex_checks", sql: m0061 },
  { id: "0062_antex_labels", sql: m0062 },
  { id: "0063_antex_sage", sql: m0063 },
  { id: "0064_antex_health", sql: m0064 },
];
