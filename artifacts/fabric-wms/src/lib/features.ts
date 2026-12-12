// Which parts of the app this deployment shows. This is the one file that differs between the Argento app and the BMA demo.
// The code for every feature is the same in both; a feature that is switched off here is hidden (and, on the server, not started).
//   QMS          the quality management system: inspections and audits, the scorecard on the quality dashboard, the quality card on the
//                critical path, Settings, Quality, and the daily quality log in the huddle
//   FACTORY_LOAD loading one factory's workbook data (time studies, operators, skills, birthdays) from Settings, Data
//   DEMO_DATA    the demo tools in Settings, Data (demo factory, demo orders, varied skills). Only the BMA demo has them; a real factory's app never does.
export const QMS_ENABLED = true;
export const FACTORY_LOAD = false;
export const DEMO_DATA = true;
