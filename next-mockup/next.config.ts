import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  // `next dev` no debe escribir un AGENTS.md en el proyecto.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // `next dev` apunta cada petición. Una con parámetros puede llevar el correo que alguien busca: esas, no.
  logging: { incomingRequests: { ignore: [/\?/] } },
  // Solo en el Dockerfile: `next start` no admite una compilación `standalone`.
  output: process.env["NEXT_OUTPUT"] === "standalone" ? "standalone" : undefined,
  outputFileTracingRoot: import.meta.dirname,
  // Este proyecto es la raíz, aunque haya otros package-lock.json por encima.
  turbopack: { root: import.meta.dirname },
  // `cacheComponents` sigue apagado a propósito: conserva ocultas las páginas ya visitadas, con sus datos.
  headers: () =>
    Promise.resolve([
      {
        source: "/:path*",
        headers: [
          // Nadie puede incrustar esta web en la suya.
          { key: "Content-Security-Policy", value: "default-src 'none'; frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Solo el origen, nunca la ruta ni lo que alguien busca. Sin él, Google rechaza una API key restringida por dominio.
          { key: "Referrer-Policy", value: "strict-origin" },
        ],
      },
    ]),
};

export default config;
