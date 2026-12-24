import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

/**
 * Each build gets an id, baked into the app and written to /version.json. An app left open asks
 * for that file now and then and offers "tap to refresh" when it changed (a new deploy).
 */
const BUILD_ID = new Date().toISOString();
function buildVersion(): Plugin {
  return {
    name: "revo-build-version",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ build: BUILD_ID }) });
    },
  };
}

export default defineConfig({
  plugins: [react(), buildVersion()],
  define: { __REVO_BUILD__: JSON.stringify(BUILD_ID) },
  server: {
    port: 5173,
    // In development the API Worker runs on 8787 (npm run dev:api).
    proxy: { "/api": "http://127.0.0.1:8787" },
  },
  build: {
    // No public source maps: they would publish the full source next to the app (audit M5).
    sourcemap: false,
    rolldownOptions: {
      output: {
        // The libraries every screen needs go in their own file. It changes only when a library is
        // updated, so after most deploys phones keep it and download only the app's own code.
        // Libraries used by a few screens (Firebase, passkeys, QR) stay with those screens.
        codeSplitting: {
          groups: [
            {
              name: "vendor",
              test: /node_modules[\\/](react|react-dom|scheduler|react-router|@tanstack|zod)[\\/]/,
            },
          ],
        },
      },
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
  },
});
