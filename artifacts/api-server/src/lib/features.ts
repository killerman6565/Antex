// Which parts of the app this deployment runs. This is the one file that differs between the Argento app and the BMA demo (the front end
// has its own copy, src/lib/features.ts in the web app, which must say the same).
//   QMS          the quality management system routes and the non-conformance raised from a failed receiving inspection
//   FACTORY_LOAD loading one factory's workbook data from Settings, Data
//   DEMO_DATA    the demo tools in Settings, Data (demo factory, demo orders, varied skills). Only the BMA demo has them; a real factory's app never does.
export const QMS_ENABLED = true;
export const FACTORY_LOAD = false;
export const DEMO_DATA = true;
