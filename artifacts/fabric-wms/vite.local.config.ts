// For local checks only (Replit uses vite.config.ts): the normal config plus a proxy so the preview server can reach the API running on port 8091 (or API_PORT).
import { mergeConfig } from "vite";
import base from "./vite.config";
const proxy = { "/api": "http://127.0.0.1:" + (process.env.API_PORT || 8091) };
export default mergeConfig(base as any, { server: { proxy }, preview: { proxy } });
