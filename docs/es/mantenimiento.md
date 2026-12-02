# Notas de mantenimiento

Apaños temporales que hay que retirar cuando desaparece su causa. Cada entrada dice qué arregla, por qué existe
y cuándo quitarlo.

## `overrides: { "effect": "^3.22.1" }` en los cuatro proyectos de referencia de backend

- **Qué arregla:** `effect` ≤ 3.22.0 tiene un ReDoS en `Schema.TemplateLiteral`
  ([GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw), gravedad alta). Con él falla
  `npm audit --omit=dev --audit-level=high`, y también fallaría en cualquier proyecto generado.
- **Por qué un override:** `effect` llega como `@prisma/client` → `prisma` → `@prisma/config` → `effect`, y
  `@prisma/config` fija `effect` en la versión exacta `3.20.0` (también en su última versión), así que subir
  Prisma no lo arregla. Prisma solo usa `effect` al cargar su configuración (órdenes como `prisma generate` y
  `prisma migrate`), no mientras atiende peticiones.
- **Dónde:** `hex-mockup`, `ddd-mockup`, `clean-mockup`, `mvc-mockup` (`package.json`). El CLI los copia a los
  proyectos generados, incluida la capa firebase.
- **Cuándo retirarlo:** en cuanto una versión de Prisma publique un `@prisma/config` que ya no fije `effect`
  3.20.0 (o fije una versión ≥ 3.22.1). Entonces: borrar el bloque `overrides` de los cuatro proyectos, ejecutar
  `npm install`, comprobar `npm ls effect` y `npm audit --omit=dev --audit-level=high`, y refrescar la capa
  firebase (`npm run derive-variant` en `cli/`).

## Dependabot ignora las versiones mayores de `typescript`

- **Qué arregla:** `typescript-eslint` (8.74.0, la última a 2 de diciembre de 2026) exige `typescript` `>=4.8.4 <6.1.0`.
  Con TypeScript 7, `npm ci` falla con `ERESOLVE` y con él todas las PR que lo incluyen.
- **Dónde:** entradas npm de `.github/dependabot.yml` (raíz) y de las plantillas
  `<maqueta>/.github/dependabot.yml` de los cuatro backends, que acaban en los proyectos generados (el CLI copia
  la regla también a la entrada del frontend). Solo se ignora el salto de versión mayor de `typescript`.
- **Cuándo retirarlo:** cuando `typescript-eslint` admita TypeScript 7
  (`npm view typescript-eslint peerDependencies.typescript`). Entonces: borrar esa regla de cada
  `dependabot.yml`.
