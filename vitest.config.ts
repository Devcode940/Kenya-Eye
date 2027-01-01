import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests for pure frontend logic. Kept separate from vite.config.ts so the
// production single-file build plugin is not loaded under test.
const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: { alias: { "@": path.resolve(here, "src") } },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
