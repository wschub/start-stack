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
  3.20.0 (o fije una versión ≥ 3.22.1). Entonces: borrar solo la entrada `effect` de `overrides` en los cuatro
  proyectos, ejecutar `npm install`, comprobar `npm ls effect` y `npm audit --omit=dev --audit-level=high`, y refrescar
  la capa firebase (`npm run derive-variant` en `cli/`).

## `overrides: { "prisma": { "mysql2": "^3.25.0" } }` en los cuatro proyectos de referencia de backend

- **Qué arregla:** `mysql2` ≤ 3.24.6 permite inyección SQL si el servidor MySQL usa `NO_BACKSLASH_ESCAPES`
  ([GHSA-f763-mv98-7rv9](https://github.com/advisories/GHSA-f763-mv98-7rv9), CVE-2026-139877, gravedad alta). Con él
  falla `npm audit --omit=dev --audit-level=high`, y también en cualquier proyecto generado.
- **Por qué un override:** `prisma` 7.10.1, la última 7.x estable, fija `mysql2` en la versión exacta `3.24.4`; la 8 es
  un salto mayor. No es explotable aquí: las plantillas usan PostgreSQL y Prisma solo carga `mysql2` con una conexión
  MySQL. Pero se instala también con `--omit=dev`, porque `@prisma/client` declara `prisma` como peer opcional.
- **Dónde:** `hex-mockup`, `ddd-mockup`, `clean-mockup`, `mvc-mockup` (`package.json`) y las cuatro capas firebase. Solo
  afecta al `mysql2` que pide `prisma`, no al que un proyecto añada por su cuenta.
- **Cuándo retirarlo:** al subir a una versión estable de Prisma que pida `mysql2` ≥ 3.25.0, probablemente la 7.11.0
  (`npm view prisma@<versión> dependencies.mysql2`). Entonces: borrar solo la entrada `prisma` de `overrides` en los
  cuatro proyectos, ejecutar `npm install`, comprobar `npm ls mysql2` y `npm audit --omit=dev --audit-level=high`, y
  refrescar la capa firebase (`npm run derive-variant` en `cli/`).
- **Quién avisa:** una prueba del CLI (`dev-lockfiles.test.ts`) falla si falta el override y también cuando ya sobra.

## Aviso «The `fromJSON` method is deprecated» en la API con Firebase

- **Qué es:** un aviso en la consola cuando la API pide su primer token de Google con una cuenta de servicio. No es un error.
- **De dónde sale:** de una dependencia. `firebase-admin` 14.5.1 llama a `fromJSON` de `google-auth-library` 11.3.4; las
  plantillas solo usan `cert()`. Con credenciales del entorno no aparece.
- **Qué hacer:** nada, ni silenciarlo. Al subir `firebase-admin`, comprobar si ha desaparecido y borrar esta nota.

## La capa firebase del frontend

- **Qué es:** `cli/variants/firebase/front-react-vite`, la diferencia entre el frontend generado y el que usa Firebase.
  Guarda huellas de `package.json`, `package-lock.json`, los README, `.env.example`, `create-auth-provider.ts` y
  `tests/setup.ts`: si cambia cualquiera en `front-mockup` (también con Dependabot), las pruebas del CLI fallan.
- **Derivarla de nuevo:** generar el frontend en una carpeta con git, aplicar los cambios de Firebase (se pueden copiar
  de `files/`) y ejecutar en `cli/` `node scripts/derive-variant.ts --from <carpeta> --frontend react-vite`.
- **`overrides` de `@grpc/grpc-js`:** el paquete `firebase` trae Firestore, que fija `~1.9.0`, con avisos de seguridad.
  Ningún frontend usa Firestore; `next-mockup` lleva el mismo `overrides`. Quitarlo cuando `@firebase/firestore` pida `>= 1.14`.

## La CSP de `next-mockup` y las actualizaciones

- **Qué es:** algunos estilos de Radix, sonner y Next.js se permiten por su hash (`next-mockup/src/server/csp.ts`). Una
  actualización de Dependabot puede cambiarlos.
- **Quién avisa:** las pruebas de la web compilada y el e2e con Chrome. Dicen qué hash falta o sobra.
- **Qué hacer:** mirar primero qué estilo ha cambiado y después
  [recalcularlo](../../next-mockup/README.md#recalcular-los-hashes-de-la-csp). Nunca añadir `unsafe-inline`.

## Dependabot ignora las versiones mayores de `typescript`

- **Qué arregla:** `typescript-eslint` (8.74.0, la última a 2 de diciembre de 2026) exige `typescript` `>=4.8.4 <6.1.0`.
  Con TypeScript 7, `npm ci` falla con `ERESOLVE` y con él todas las PR que lo incluyen.
- **Dónde:** entradas npm de `.github/dependabot.yml` (raíz) y de las plantillas
  `<maqueta>/.github/dependabot.yml` de los cuatro backends, que acaban en los proyectos generados (el CLI copia
  la regla también a la entrada del frontend). Solo se ignora el salto de versión mayor de `typescript`.
- **Cuándo retirarlo:** cuando `typescript-eslint` admita TypeScript 7
  (`npm view typescript-eslint peerDependencies.typescript`). Entonces: borrar esa regla de cada
  `dependabot.yml`.
