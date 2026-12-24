import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // The Workers runtime module does not exist in Node; tests use a small stand-in.
    alias: {
      "cloudflare:workers": fileURLToPath(new URL("./tests/support/workers.ts", import.meta.url)),
    },
  },
  test: { environment: "node", include: ["tests/**/*.test.ts"] },
});
