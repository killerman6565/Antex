import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

const rawPort = process.env.PORT ?? "5173";

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = process.env.BASE_PATH ?? "/";

// Splits the big shared libraries into their own files. They change far less often than the app's own code, so after a publish the
// browser keeps the copies it already has and only fetches what changed: the first screen after an update is much lighter.
function manualChunks(id: string): string | undefined {
  if (!id.includes("node_modules")) return undefined;
  if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return "vendor-react";
  if (id.includes("@clerk")) return "vendor-clerk";
  // clsx is used by every screen (cn()) and by recharts. Left alone it lands in vendor-charts, which then has to load with the first screen just for these few lines.
  if (/node_modules\/clsx\//.test(id)) return "vendor-ui";
  if (id.includes("recharts") || /node_modules\/(d3-|victory-vendor|internmap|decimal\.js-light)/.test(id)) return "vendor-charts";
  if (id.includes("@radix-ui") || id.includes("cmdk") || id.includes("vaul") || id.includes("@floating-ui")) return "vendor-ui";
  if (id.includes("@tanstack")) return "vendor-query";
  if (id.includes("date-fns")) return "vendor-date";
  return undefined;
}
export default defineConfig({
  base: basePath,
  plugins: [
    react(),
    tailwindcss(),
    ...(process.env.NODE_ENV !== "production" &&
    process.env.REPL_ID !== undefined
      ? [
          await import("@replit/vite-plugin-cartographer").then((m) =>
            m.cartographer({
              root: path.resolve(import.meta.dirname, ".."),
            }),
          ),
          await import("@replit/vite-plugin-dev-banner").then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "@assets": path.resolve(import.meta.dirname, "..", "..", "attached_assets"),
    },
    dedupe: ["react", "react-dom"],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
    rollupOptions: { output: { manualChunks } },
  },
  server: {
    port,
    host: "0.0.0.0",
    // Compile the app and its module screens at start-up, so the first page load does not ask for hundreds of files at once.
    warmup: { clientFiles: ["./src/main.tsx", "./src/App.tsx", "./src/shell/*.tsx", "./src/pages/*.tsx", "./src/modules/*/*.tsx", "./src/modules/*/pages/*.tsx"] },
    allowedHosts: true,
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
  },
  preview: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
  },
});
