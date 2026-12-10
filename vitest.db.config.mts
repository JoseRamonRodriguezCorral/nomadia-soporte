import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** Tests de integración contra Supabase (triggers de asignación y RLS). Necesitan .env.local. */
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { include: ["tests/db/**/*.test.ts"], environment: "node", testTimeout: 30_000, hookTimeout: 30_000 },
});
