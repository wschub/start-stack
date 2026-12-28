import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "next-themes": fileURLToPath(new URL("./src/lib/theme/next-themes.tsx", import.meta.url)),
      // Fuera de Next.js, este paquete solo sabe fallar.
      "server-only": fileURLToPath(new URL("./node_modules/server-only/empty.js", import.meta.url)),
    },
  },
  test: { include: ["tests/unit/**/*.test.{ts,tsx}"], unstubGlobals: true, restoreMocks: true },
});
