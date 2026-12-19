import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // In development the API Worker runs on 8787 (npm run dev:api).
    proxy: { "/api": "http://127.0.0.1:8787" },
  },
  // No public source maps: they would publish the full source next to the app (audit M5).
  build: { sourcemap: false },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
  },
});
