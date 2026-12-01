import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** Puerto de la API en desarrollo: el mismo que usa el backend por defecto. */
const API_TARGET = "http://localhost:3000";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // El sonner.tsx de shadcn/ui importa «next-themes»; ver src/lib/theme/next-themes.tsx.
      "next-themes": fileURLToPath(new URL("./src/lib/theme/next-themes.tsx", import.meta.url)),
    },
  },
  server: {
    // 5173 es el origen que el backend admite por defecto en CORS_ORIGINS.
    port: 5173,
    strictPort: true,
    // Opcional: con VITE_API_URL=/api las peticiones pasan por este proxy (sin CORS). Ojo con las cookies:
    // el refresh token tiene Path=/auth y no viaja a /api/auth. Ver el README ("Cookies y proxy").
    proxy: { "/api": { target: API_TARGET, rewrite: (path) => path.replace(/^\/api/, "") } },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["tests/setup.ts"],
    include: ["tests/**/*.test.{ts,tsx}"],
  },
});
