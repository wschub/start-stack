# syntax=docker/dockerfile:1
FROM node:24-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# Todas las dependencias (también las de desarrollo): hacen falta para compilar.
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

# Compilación. No necesita ninguna variable: la configuración se lee al arrancar.
FROM deps AS build
COPY . .
ENV NEXT_OUTPUT=standalone
# Next.js copia .env en el resultado, y de ahí pasaría a la imagen. .dockerignore ya los deja fuera; si alguien lo cambia,
# la compilación falla aquí, antes y después de compilar.
RUN test -z "$(find . -path ./node_modules -prune -o -name '.env*' ! -name .env.example -print)" \
  || { echo "There is a .env file in the build context: check .dockerignore" >&2; exit 1; }
RUN npm run build
RUN test -z "$(find .next/standalone -path '*/node_modules' -prune -o -name '.env*' -print)" \
  || { echo "There is a .env file in the build output" >&2; exit 1; }

# Imagen final: el servidor y los archivos públicos, sin privilegios.
FROM base AS runtime
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3001
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
USER node
EXPOSE 3001
# Basta con que el servidor responda: una ruta que no existe da 404 sin llamar a la API.
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/api/health').then((r)=>process.exit(r.status<500?0:1),()=>process.exit(1))"
CMD ["node", "server.js"]
