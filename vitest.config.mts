import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** Tests unitarios: lógica pura y clasificador con el LLM simulado. Sin red ni BD. */
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { include: ["tests/unit/**/*.test.ts"], environment: "node" },
});
