import { defineConfig } from "vitest/config";

/** La web ya compilada (`npm run build:check`), arrancada de verdad contra una API simulada. */
export default defineConfig({
  test: { include: ["tests/built/**/*.test.ts"], testTimeout: 20_000, hookTimeout: 60_000 },
});
