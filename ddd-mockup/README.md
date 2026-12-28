# ddd-mockup

> 🇬🇧 [English version](README.en.md)

API backend en Node.js + TypeScript con **Domain-Driven Design** (DDD): contextos delimitados, agregados,
objetos de valor, eventos de dominio y comandos separados de consultas, construida con TDD. Trae resuelto lo que casi todo proyecto necesita antes de escribir su primera funcionalidad: salud del
servicio, registro e inicio de sesión, sesiones con refresh rotativo, recuperación de contraseña, roles y
permisos dinámicos, errores traducidos, límites de intentos, Docker y CI.

Los bloques de DDD y las reglas que un test hace cumplir están en
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Para crear tu primer contexto con su tabla, sigue
[docs/ADDING-A-CONTEXT.md](docs/ADDING-A-CONTEXT.md): el recorrido completo con código, de las reglas del
negocio a la ruta HTTP.

```text
src/
  contexts/identity/   el negocio: cuentas, sesiones, recuperación de contraseña, roles y permisos
    domain/            agregados, objetos de valor, eventos, repositorios (interfaces) y servicios
    application/       comandos, consultas, manejadores de eventos, puertos y DTO
    infrastructure/    adaptadores: Prisma, Argon2, JWT, notificaciones
    presentation/      HTTP: rutas, controladores y esquemas de entrada
  platform/health/     capacidades técnicas sin modelo de negocio
  shared/              núcleo compartido: AggregateRoot, EventBus, errores, HTTP, i18n, permisos
  composition.ts       único lugar donde se conecta todo
```

## Stack

| Pieza         | Elección                                                                 |
| ------------- | ------------------------------------------------------------------------ |
| Runtime       | Node.js 24 (LTS), ESM                                                    |
| Lenguaje      | TypeScript 6 en modo `strict`                                            |
| HTTP          | Express 5, Zod para validar la entrada                                   |
| Base de datos | PostgreSQL 17 con Prisma 7                                               |
| Seguridad     | Argon2id, JWT (HS256) con `jose`, `helmet`, `cors`, `express-rate-limit` |
| Logs          | `pino` con id de petición y datos sensibles ocultos                      |
| Pruebas       | Vitest, Supertest y Testcontainers                                       |
| Calidad       | ESLint, Prettier, husky                                                  |

## Requisitos

- Node.js 24 o superior (`nvm use` lee `.nvmrc`).
- Docker, para la base de datos local y para las pruebas de integración.

## Puesta en marcha

```bash
npm install
cp .env.example .env          # y cambia JWT_ACCESS_SECRET: openssl rand -base64 48
docker compose up -d          # Postgres en 127.0.0.1:55433
npm run db:generate           # cliente de Prisma
npm run db:migrate            # crea las tablas y el rol SUPER_ADMIN
npm run admin:create          # crea el primer superadministrador
npm run dev                   # API en http://localhost:3000
```

Comprueba que responde:

```bash
curl http://localhost:3000/health/ready
```

## Scripts

| Script                                                   | Qué hace                                                        |
| -------------------------------------------------------- | --------------------------------------------------------------- |
| `npm run dev`                                            | Servidor con recarga automática                                 |
| `npm run build` / `npm start`                            | Compila a `dist/` y ejecuta el servidor compilado               |
| `npm run verify`                                         | Lint, formato, tipos y **todas** las pruebas (necesita Docker)  |
| `npm test`                                               | Todas las pruebas                                               |
| `npm run test:unit` / `test:acceptance`                  | Pruebas rápidas, sin dependencias externas                      |
| `npm run test:integration`                               | Pruebas contra Postgres real (necesita Docker)                  |
| `npm run lint` / `format` / `format:check` / `typecheck` | Calidad de código                                               |
| `npm run db:generate`                                    | Genera el cliente de Prisma                                     |
| `npm run db:migrate`                                     | Aplica las migraciones pendientes                               |
| `npm run admin:create`                                   | Crea un superadministrador (en producción: `admin:create:prod`) |

## Variables de entorno

Se validan al arrancar (`src/config/env.ts`); si falta alguna o no es válida, el servidor no arranca y dice
cuál. `.env.example` las documenta todas y una prueba comprueba que no se desincronice.

| Variable                         | Valores                                                                                                 | Por defecto                             |
| -------------------------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `NODE_ENV`                       | `development`, `test`, `production`                                                                     | `development`                           |
| `PORT`                           | 1–65535                                                                                                 | `3000`                                  |
| `DATABASE_URL`                   | URL de PostgreSQL                                                                                       | **obligatoria**                         |
| `LOG_LEVEL`                      | `fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`                                            | `info`                                  |
| `JWT_ACCESS_SECRET`              | Al menos 32 caracteres; se rechaza el valor de ejemplo                                                  | **obligatoria**                         |
| `JWT_ISSUER` / `JWT_AUDIENCE`    | Texto                                                                                                   | el nombre del proyecto y `<nombre>-api` |
| `ACCESS_TOKEN_EXPIRATION_TIME`   | Duración: `30s`, `50m`, `1h`, `7d` (máximo 24 h)                                                        | `60m`                                   |
| `REFRESH_TOKEN_EXPIRATION_TIME`  | Duración (máximo 90 d; mayor que la del access token)                                                   | `7d`                                    |
| `PASSWORD_RESET_EXPIRATION_TIME` | Vigencia del enlace de recuperación (máximo 24 h)                                                       | `30m`                                   |
| `PASSWORD_RESET_URL`             | Página del front que recibe el token (`?token=…`)                                                       | `http://localhost:5173/reset-password`  |
| `PASSWORD_RESET_LOG_LINK`        | Solo local: escribe en el log el enlace (o código) de recuperación                                      | `false` (`true` en `.env.example`)      |
| `PUBLIC_REGISTRATION`            | `true`, `false` (valor **inicial** del ajuste)                                                          | sin definir = cerrado                   |
| `SETTINGS_CACHE_TTL_SECONDS`     | 0–300                                                                                                   | `5`                                     |
| `COOKIE_SAME_SITE`               | `strict`, `lax`, `none` (`none` exige `NODE_ENV=production`)                                            | `strict`                                |
| `CORS_ORIGINS`                   | Orígenes exactos separados por comas, sin `/` final ni `*`                                              | vacío (CORS desactivado)                |
| `TRUST_PROXY`                    | 0–10: proxies de confianza delante de la API                                                            | `0`                                     |
| `PROXY_SECRET`                   | Secreto compartido con el servidor del frontend, para que envíe la IP real del cliente (32 bytes o más) | vacío = no se usa                       |

## Endpoints

### Salud

| Método y ruta       | Descripción                                              |
| ------------------- | -------------------------------------------------------- |
| `GET /health`       | Liveness: el proceso está vivo. No consulta dependencias |
| `GET /health/ready` | Readiness: 200 o 503 según el estado de la base de datos |

### Autenticación

| Método y ruta                | Descripción                                                                                                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /auth/register`        | Crea una cuenta. Responde `404 REGISTRATION_DISABLED` si el ajuste `public_registration` está cerrado (por defecto)                                                |
| `POST /auth/login`           | Devuelve el access token y deja el refresh token en una cookie `HttpOnly`                                                                                          |
| `GET /auth/me`               | Perfil del usuario autenticado, con sus roles y permisos                                                                                                           |
| `PATCH /auth/me`             | Edita su propio perfil (nombre, apellido, país, teléfono, idioma). El correo no se puede cambiar                                                                   |
| `POST /auth/refresh`         | Rota el refresh token. Requiere la cookie, `Origin` permitido y la cabecera `X-CSRF-Protection`                                                                    |
| `POST /auth/logout`          | Cierra la sesión (204, idempotente). Mismas protecciones que `refresh`                                                                                             |
| `GET /auth/config`           | Público. Qué admite este backend: `{ authProvider, publicRegistration, passwordReset, passwordChange }`                                                            |
| `POST /auth/password/change` | Cambia su contraseña: `{ currentPassword, newPassword }` (la nueva debe ser distinta). Cierra todas las sesiones y devuelve una sesión nueva para este dispositivo |
| `POST /auth/password/forgot` | Pide recuperar la contraseña. Siempre responde 202                                                                                                                 |
| `POST /auth/password/reset`  | Cambia la contraseña con el token del enlace o con el código                                                                                                       |

Las rutas protegidas esperan `Authorization: Bearer <accessToken>`.

**Cambio de contraseña obligatorio.** Quien da de alta a un usuario (`POST /users`) le fija la contraseña inicial, así que el usuario nace con `mustChangePassword: true` (sale en `/auth/me`, en el login y en los listados). Mientras la marca esté activa solo funcionan `GET /auth/me`, `POST /auth/password/change`, `POST /auth/refresh` y `POST /auth/logout`; el resto responde `403 PASSWORD_CHANGE_REQUIRED`. Cambiar la contraseña (o restablecerla con el enlace) la quita. El registro público y `admin:create` no la ponen. Cambiar o restablecer la contraseña también invalida los access tokens emitidos antes (`401 PASSWORD_CHANGED`): `requireAuth` carga al usuario de la base en cada petición y compara `iat` con `passwordChangedAt` en segundos, así que la sesión nueva que emite el cambio sí vale; desactivar a un usuario o activar `mustChangePassword` también se aplica al instante.

**Registro público.** Está **cerrado por defecto**: es el ajuste `public_registration` (ver [Ajustes de la aplicación](#ajustes-de-la-aplicación)). Si se abre, cualquiera puede crear una cuenta, que nace **sin roles ni permisos** (puede entrar y ver su perfil, nada más) salvo que haya un rol por defecto de solo lectura (`default_registration_role`). `GET /auth/config` lo refleja y el frontend oculta el registro.

### Roles y permisos

| Método y ruta          | Permiso        | Descripción                                          |
| ---------------------- | -------------- | ---------------------------------------------------- |
| `GET /permissions`     | `roles:read`   | Catálogo de permisos agrupado por módulo             |
| `GET /roles`           | `roles:read`   | Lista de roles (ver [Listados](#listados))           |
| `POST /roles`          | `roles:manage` | Crea un rol: `{ name, description?, permissions? }`  |
| `GET /roles/:id`       | `roles:read`   | Detalle de un rol                                    |
| `PATCH /roles/:id`     | `roles:manage` | Edita nombre, descripción o permisos                 |
| `DELETE /roles/:id`    | `roles:manage` | Borra el rol y lo retira de quienes lo tenían        |
| `GET /users/:id/roles` | `roles:read`   | Roles y permisos de un usuario                       |
| `PUT /users/:id/roles` | `roles:assign` | Sustituye los roles de un usuario: `{ roleIds: [] }` |

Cada rol trae `userCount` (usuarios que lo tienen, activos o no): borrarlo se lo quita a todos.

### Ajustes

| Método y ruta           | Permiso           | Descripción                                                                    |
| ----------------------- | ----------------- | ------------------------------------------------------------------------------ |
| `GET /settings`         | `settings:read`   | Todos los ajustes: valor, origen (`db`, `env`, `default`), textos en el idioma |
| `PATCH /settings/:key`  | `settings:manage` | Cambia el valor: `{ value }`                                                   |
| `DELETE /settings/:key` | `settings:manage` | Quita el valor guardado: vuelve a `.env` o al default                          |

### Usuarios

| Método y ruta             | Permiso        | Descripción                                                  |
| ------------------------- | -------------- | ------------------------------------------------------------ |
| `GET /users`              | `users:read`   | Lista de usuarios con sus roles (ver [Listados](#listados))  |
| `POST /users`             | `users:manage` | Crea un usuario con contraseña inicial y, si se piden, roles |
| `GET /users/:id`          | `users:read`   | Detalle de un usuario                                        |
| `PATCH /users/:id`        | `users:update` | Edita su perfil. Correo, estado y credenciales no (400)      |
| `PATCH /users/:id/status` | `users:update` | Activa o desactiva: `{ status: "ACTIVE" \| "INACTIVE" }`     |

### Listados

`GET /users` y `GET /roles` comparten un contrato:

```text
GET /users?page=1&pageSize=20&sort=createdAt:desc&q=ana
          &filter[status]=ACTIVE&filter[role]=Soporte
          &filter[createdAt][from]=2026-01-01&filter[createdAt][to]=2026-01-31
→ { "data": [...], "meta": { "page": 1, "pageSize": 20, "total": 42, "totalPages": 3 } }
```

- `page` ≥ 1 (si no, 400); una página más allá del final responde 200 con `data: []` y el `meta` correcto.
  `pageSize` de 1 a 100 (20 por defecto).
- `sort` admite hasta tres criterios `campo:asc|desc` separados por comas; el empate se resuelve de forma estable.
- `q` busca sin distinguir mayúsculas (los `%` y `_` se toman como texto).
- Las listas blancas se declaran en `presentation/schemas`: usuarios ordenables por `createdAt`, `updatedAt`,
  `email`, `firstName`, `lastName`, `status`; filtrables por `status`, `role` (nombre) y `createdAt` (rango; una fecha
  `to` sin hora incluye todo ese día). Roles ordenables por `name`, `createdAt`, `updatedAt`, `isSystem`; filtrable por
  `isSystem`. Cualquier otro parámetro, campo o valor es un 400 con `errors: [{ field, code }]`.
- Express 5 no entiende los corchetes: `parseListQuery` (`src/shared/http/list-query.ts`) los lee de las claves planas.
- Referencia completa del contrato (también para `GET /users/summaries` y `add module`): [`docs/list-contract.md`](./docs/list-contract.md).

## Sesiones

- El **access token** es un JWT de vida corta que viaja en la cabecera `Authorization`.
- El **refresh token** es opaco, vive en una cookie `HttpOnly` con `Path=/auth` y en la base solo se guarda
  su hash. Cada uso lo **rota**; si alguien reutiliza uno ya consumido, se cierra toda la sesión.
- Como la cookie se envía sola, `refresh` y `logout` exigen además un `Origin` de la lista `CORS_ORIGINS` y
  la cabecera `X-CSRF-Protection`. El front debe hacer una sola renovación a la vez.

## Recuperación de contraseña

`POST /auth/password/forgot` acepta `{ "email": "…", "method": "link" | "code" }` (por defecto `link`):

- **`link`:** genera un token largo de un solo uso, válido 30 minutos. El front lo recibe en
  `PASSWORD_RESET_URL?token=…` y llama a `POST /auth/password/reset` con `{ token, password }`.
- **`code`:** genera un código de 6 dígitos, válido 10 minutos y con 5 intentos. El front llama a
  `POST /auth/password/reset` con `{ email, code, password }`.

En los dos casos la respuesta de `forgot` es la misma exista o no la cuenta, solo se guarda el hash del
secreto, una solicitud nueva invalida la anterior y, al cambiar la contraseña, se cierran todas las
sesiones del usuario.

Las dos reacciones son **manejadores de eventos de dominio**: guardar la solicitud publica
`password_reset.requested` (y un manejador envía el enlace o el código), y cambiar la contraseña publica
`user.password_changed` (y otro cierra las sesiones). Hoy se ejecutan en el mismo proceso; para enviarlos
por una cola basta con otra implementación de `EventBus`.

> **El envío de correo no está incluido.** El adaptador por defecto (`LogPasswordResetNotifier`) solo registra que
> hubo una solicitud, sin token ni correo. En local, `PASSWORD_RESET_LOG_LINK=true` (así viene en el `.env` generado)
> hace que además escriba el enlace o el código; la API **no arranca** si está en `true` con `NODE_ENV=production` o con
> un `PASSWORD_RESET_URL` que no sea `localhost` o `127.0.0.1`. Antes de publicar, implementa el puerto
> `PasswordResetNotifier` con tu proveedor (SMTP, Resend, SES…) y conéctalo en `src/composition.ts`.

## Ajustes de la aplicación

Un **ajuste** es una opción de negocio, no secreta, que un superadministrador cambia sin redesplegar. El catálogo está en el código
(`modules/*/application/settings.ts`, como los permisos): clave, tipo (`boolean`, `string`, `number`, `enum` o `role`), valor por
defecto, esquema de validación, grupo y textos en español e inglés. La base de datos (`app_settings`) guarda **solo** los valores
que alguien cambió: clave, valor, cuándo y quién.

| Ajuste                      | Tipo    | Por defecto | Valor inicial desde `.env` |
| --------------------------- | ------- | ----------- | -------------------------- |
| `public_registration`       | boolean | `false`     | `PUBLIC_REGISTRATION`      |
| `default_registration_role` | role    | ninguno     | —                          |

- **Precedencia:** valor en la BD → `.env` (valor inicial) → default del código. `GET /settings` dice el **origen** de cada valor.
  `DELETE /settings/:key` quita el valor de la BD y vuelve al anterior.
- **Qué NO es un ajuste:** secretos, JWT, base de datos, Firebase y las expiraciones de tokens siguen en `.env`. Una prueba
  impide que un ajuste lea una variable que parezca un secreto.
- **Caché:** cada instancia guarda los ajustes en memoria `SETTINGS_CACHE_TTL_SECONDS` (5 s por defecto). Una escritura se ve al
  instante en la instancia que la hace; **las demás tardan como máximo un TTL** (con varias instancias, el registro puede seguir
  abierto hasta 5 s después de cerrarlo).
- **Fallo de la BD:** con una copia en memoria se sirve el último valor conocido. **Sin ella NO se cae a `.env`**: cada ajuste
  declara un valor `failSafe` (para `public_registration`, cerrado) y se escribe un aviso con la clave.
- **Rol por defecto del registro:** guarda el `publicId` del rol. No puede ser un rol de sistema y **solo puede tener permisos de
  lectura (`*:read`)**, para que registrarse no dé poder de escritura. Se valida al guardar (`UNKNOWN_ROLE`,
  `SYSTEM_ROLE_NOT_ALLOWED`, `ROLE_NOT_READ_ONLY`) y **otra vez al registrar**: si el rol se editó, se borró o ya no cumple, la
  cuenta se crea sin rol y se escribe un aviso. `GET /settings` marca el ajuste con `warning` en ese caso.
- **Proyectos que ya usaban `PUBLIC_REGISTRATION`:** si su `.env` lo define, sigue siendo el valor inicial (origen `env`). Si
  dependían del antiguo valor por defecto (`true`) sin escribirlo, el registro ahora está cerrado: defínelo o ábrelo en Ajustes.

## Roles y permisos

- Cada contexto declara sus **permisos** en el código (en su capa `application`), con la forma
  `recurso:acción`. `GET /permissions` los devuelve agrupados por módulo y con nombre en es/en.
- Los **roles** se crean por la API y se guardan en la base de datos. Un usuario puede tener varios y sus
  permisos son la unión de todos.
- **`SUPER_ADMIN`** es el único rol fijo: lo crea la migración, tiene todos los permisos (también los de
  contextos futuros) y no se puede editar ni borrar.
- Los permisos se comprueban en cada petición: un cambio de rol se aplica al instante, sin esperar a que
  caduque el token. Un usuario recién registrado no tiene ningún rol.
- Salvaguardas: solo un superadministrador concede o retira `SUPER_ADMIN` o cambia el estado de otro
  superadministrador; nadie puede desactivarse a sí mismo; siempre queda al menos uno activo.

El primer superadministrador se crea desde la terminal, porque sin él nadie podría asignar roles:

```bash
npm run admin:create                      # pregunta correo, nombre y contraseña
npm run admin:create -- --email ana@example.com --first-name Ana --last-name Gómez
```

Si la cuenta ya existe, solo se le concede el rol y su contraseña no cambia. Sin terminal interactiva (CI,
contenedores) la contraseña se pasa en la variable `ADMIN_PASSWORD`.

## Errores

Todos los errores son `application/problem+json`:

```json
{
  "type": "about:blank",
  "title": "Forbidden",
  "status": 403,
  "code": "PERMISSION_DENIED",
  "detail": "No tienes el permiso necesario para esta acción."
}
```

- `code` es **estable**: es lo que el front debe usar para decidir qué hacer.
- `detail` se traduce a español o inglés según `Accept-Language`.
- Los errores de validación añaden `errors: [{ field, code }]`.
- Estados: 400 validación, 401 sin autenticar, 403 sin permiso, 404, 409 conflicto, 413 cuerpo demasiado
  grande, 429 demasiados intentos (con `Retry-After`), 503 base de datos no disponible. Cualquier otro
  fallo es un 500 genérico que nunca revela detalles internos.

## Seguridad

- Contraseñas con Argon2id; mínimo 12 caracteres.
- Tras cambiar o restablecer la contraseña, los access tokens anteriores dejan de valer (`passwordChangedAt`, comparado en segundos) y todos los refresh tokens se revocan. **Ventana de 1 s:** un access token emitido en el mismo segundo que el cambio sigue valiendo hasta que caduque (`ACCESS_TOKEN_EXPIRATION_TIME`, 60 min por defecto); la comparación en segundos es lo que evita que la sesión nueva del propio cambio se rechace a sí misma.
- Cuerpos de petición estrictos: un campo desconocido es un 400.
- Límites de intentos en memoria: login 20/15 min por IP y 5/15 min por cuenta (solo fallos), registro
  10/h, renovación 60/15 min, recuperación 10/h por IP y 3/h por cuenta. Con varias instancias hace falta
  un almacén compartido.
- Cabeceras de API JSON: CSP `default-src 'none'`, `X-Frame-Options: DENY`, `Cache-Control: no-store`.
- CORS desactivado salvo para los orígenes de `CORS_ORIGINS`.
- Detrás de un proxy o balanceador, define `TRUST_PROXY` para que los límites usen la IP real del cliente.
- El `id` interno de la base nunca se expone: hacia fuera se usa `publicId` (UUID).

## Pruebas

| Nivel       | Comando                    | Qué cubre                                                              |
| ----------- | -------------------------- | ---------------------------------------------------------------------- |
| Unitarias   | `npm run test:unit`        | Dominio, comandos, consultas, eventos y las reglas de arquitectura     |
| Aceptación  | `npm run test:acceptance`  | El contrato HTTP completo con dobles en memoria                        |
| Integración | `npm run test:integration` | Adaptadores reales contra Postgres (Testcontainers) y flujos completos |

Dos pruebas vigilan cosas que suelen romperse en silencio: `tests/unit/architecture/layers.test.ts` falla
si un import incumple las reglas de capas o un contexto usa el dominio de otro, y `tests/unit/config/env-example.test.ts` falla si
`.env.example` deja de coincidir con las variables que valida el código.

## Docker

```bash
docker compose up -d                                   # solo Postgres (desarrollo)
API_PORT=3100 docker compose --profile app up -d --build   # Postgres + migraciones + API
docker compose --profile app rm -sf api migrate        # detiene y borra la API y la migración
```

- El `docker-compose.yml` es para desarrollo y pruebas locales: **no es una plantilla de producción**. La API del
  contenedor toma del `.env` las variables que documenta `.env.example`, salvo `DATABASE_URL` (la arma el compose),
  `PORT` (fuera del contenedor se elige con `API_PORT`) y `NODE_ENV`, que es `development` salvo que definas
  `API_NODE_ENV`.
- El `Dockerfile` es multi-stage; la imagen final lleva solo las dependencias de producción y corre con el
  usuario `node`, con `HEALTHCHECK`.
- Las migraciones son un paso aparte (servicio `migrate`): la API nunca migra al arrancar.
- Crear el superadministrador en el contenedor:

```bash
docker compose --profile app run --rm -e ADMIN_PASSWORD api \
  node dist/cli/create-admin.js --email ana@example.com --first-name Ana --last-name Gómez
```

## Despliegue sin Docker

Para plataformas que construyen desde el repositorio (Railway, Render y similares):

| Paso                | Valor                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------ |
| Instalación         | `npm ci`                                                                                         |
| Compilación         | `npm run db:generate && npm run build`                                                           |
| Antes de desplegar  | `npm run db:migrate`                                                                             |
| Arranque            | `npm start`                                                                                      |
| Variables a definir | `NODE_ENV=production`, `DATABASE_URL`, `JWT_ACCESS_SECRET`, `CORS_ORIGINS`, `PASSWORD_RESET_URL` |
| Detrás de un proxy  | `TRUST_PROXY=1`                                                                                  |

> La CLI de Prisma (`prisma`) es una dependencia de desarrollo. Si tu plataforma elimina las
> `devDependencies` antes de ejecutar `npm run db:migrate`, muévela a `dependencies` o configura la
> plataforma para conservarlas en ese paso.

Con `NODE_ENV=production` la cookie del refresh token es `Secure`: la API debe servirse por HTTPS.

Al arrancar en producción la API avisa en el log, sin impedirlo, si `PASSWORD_RESET_URL` apunta a esta máquina o no
usa HTTPS, o si `CORS_ORIGINS` está vacío o tiene orígenes `http://`. No definas `PASSWORD_RESET_LOG_LINK`: con `true`
no arranca. Dominios, proxy y cookies: [guía de uso, «Despliegue»](https://github.com/wschub/start-stack/blob/main/docs/es/guia-de-uso.md#9-despliegue).

## Hooks y CI

- **pre-commit:** lint, formato, tipos, pruebas unitarias y de aceptación.
- **pre-push:** pruebas de aceptación e integración (necesita Docker).
- **GitHub Actions** (`.github/workflows/ci.yml`): calidad y pruebas rápidas, integración, y compilación con
  auditoría de dependencias y una prueba de humo de la imagen Docker.
- **Dependabot** (`.github/dependabot.yml`): actualizaciones semanales de npm, GitHub Actions y Docker.

---

Generado con start-stack.
