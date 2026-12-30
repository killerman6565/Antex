// The migration list. Each file in artifacts/api-server/migrations is embedded in the bundle as text (loader in build.mjs).
// Add new files here, in order.
import m0000 from "../../migrations/0000_shared.sql";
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
import m0065 from "../../migrations/0065_antex_badges.sql";
import m0066 from "../../migrations/0066_antex_customer_over.sql";
import m0044 from "../../migrations/0044_antex_shift_hr.sql";
import m0043 from "../../migrations/0043_antex_costing.sql";
import m0042 from "../../migrations/0042_antex_purchasing.sql";
import m0041 from "../../migrations/0041_antex_care.sql";
import m0040 from "../../migrations/0040_antex_quality.sql";

export type Migration = { id: string; sql: string };

export const MIGRATIONS: Migration[] = [
  { id: "0000_shared", sql: m0000 },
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
  { id: "0065_antex_badges", sql: m0065 },
  { id: "0066_antex_customer_over", sql: m0066 },
];
