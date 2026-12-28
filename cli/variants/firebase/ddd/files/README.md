# ddd-mockup

> 🇬🇧 [English version](README.en.md)

> ⚠️ **Probado una sola vez contra un Firebase real: no es una garantía general.** El 4 de diciembre de 2026, sobre
> `main` tras el PR de despliegue y con un proyecto de Firebase desechable, pasaron 38 comprobaciones de la
> integración Firebase de la plantilla de start-stack:
>
> - `admin:create` y el inicio de sesión del superadministrador con un ID token real.
> - `GET /auth/me` con un token válido, sin token, con algo que no es un token y con la firma alterada.
> - Registro público (abrirlo y cerrarlo), alta de la cuenta en Firebase y `PATCH /auth/me`.
> - `POST /users` con enlace de contraseña, fijar la contraseña con el enlace y entrar.
> - Roles y permisos, y los claims `userId` y `roles` en el token.
> - Desactivar un usuario desde la API (rechazo inmediato y cuenta deshabilitada en Firebase) y reactivarlo.
>
> **No verificado contra un Firebase real:**
>
> - `FIREBASE_CHECK_REVOKED=true`: nunca se ejecutó.
> - Con `false`, una cuenta inhabilitada solo desde la consola de Firebase: la parte de revocación se omitió.
> - La protección del último superadministrador (la cubren las pruebas del backend).
> - Las credenciales del entorno (`FIREBASE_USE_DEFAULT_CREDENTIALS=true`), ni en local ni en Cloud Run.
>
> Antes de usarla en producción, recorre con tu proyecto `npm run admin:create`, el inicio de sesión y el
> registro. El frontend de start-stack con Firebase se probó a mano una vez contra un proyecto real (28 de diciembre de
> 2026); [qué se probó y qué no](https://github.com/wschub/start-stack/blob/main/docs/es/guia-de-uso.md#autenticación-con-firebase).

API backend en Node.js + TypeScript con **Domain-Driven Design** (DDD): contextos delimitados, agregados,
objetos de valor, eventos de dominio y comandos separados de consultas, construida con TDD. Trae resuelto lo que casi todo proyecto necesita antes de escribir su primera funcionalidad: salud del
servicio, identidad con **Firebase Authentication**, roles y permisos dinámicos en la base de datos, errores
traducidos, límites de intentos, Docker y CI.

Los bloques de DDD y las reglas que un test hace cumplir están en
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Para crear tu primer contexto con su tabla, sigue
[docs/ADDING-A-CONTEXT.md](docs/ADDING-A-CONTEXT.md): el recorrido completo con código, de las reglas del
negocio a la ruta HTTP.

```text
src/
  contexts/identity/   el negocio: cuentas, identidad con Firebase, roles y permisos
    domain/            agregados, objetos de valor, eventos, repositorios (interfaces) y servicios
    application/       comandos, consultas, manejadores de eventos, puertos y DTO
    infrastructure/    adaptadores: Prisma, Firebase Admin
    presentation/      HTTP: rutas, controladores y esquemas de entrada
  platform/health/     capacidades técnicas sin modelo de negocio
  shared/              núcleo compartido: AggregateRoot, EventBus, errores, HTTP, i18n, permisos
  composition.ts       único lugar donde se conecta todo
```

## Stack

| Pieza         | Elección                                                  |
| ------------- | --------------------------------------------------------- |
| Runtime       | Node.js 24 (LTS), ESM                                     |
| Lenguaje      | TypeScript 6 en modo `strict`                             |
| HTTP          | Express 5, Zod para validar la entrada                    |
| Base de datos | PostgreSQL 17 con Prisma 7                                |
| Identidad     | Firebase Admin: verifica los ID tokens que emite Firebase |
| Seguridad     | `helmet`, `cors`, `express-rate-limit`                    |
| Logs          | `pino` con id de petición y datos sensibles ocultos       |
| Pruebas       | Vitest, Supertest y Testcontainers                        |
| Calidad       | ESLint, Prettier, husky                                   |

## Requisitos

- Node.js 24 o superior (`nvm use` lee `.nvmrc`).
- Docker, para la base de datos local y para las pruebas de integración.
- Un proyecto de Firebase con Authentication activado y una cuenta de servicio (ver [Configurar Firebase](#configurar-firebase)).

## Puesta en marcha

```bash
npm install
cp .env.example .env          # y rellena las FIREBASE_* (ver Configurar Firebase)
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

| Variable                           | Valores                                                                                                    | Por defecto                                      |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `NODE_ENV`                         | `development`, `test`, `production`                                                                        | `development`                                    |
| `PORT`                             | 1–65535                                                                                                    | `3000`                                           |
| `DATABASE_URL`                     | URL de PostgreSQL                                                                                          | **obligatoria**                                  |
| `LOG_LEVEL`                        | `fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`                                               | `info`                                           |
| `FIREBASE_PROJECT_ID`              | ID del proyecto de Firebase                                                                                | **obligatoria** (salvo credenciales del entorno) |
| `FIREBASE_CLIENT_EMAIL`            | Correo de la cuenta de servicio                                                                            | **obligatoria** (salvo credenciales del entorno) |
| `FIREBASE_PRIVATE_KEY`             | Clave privada de la cuenta de servicio (`\n` como texto)                                                   | **obligatoria** (salvo credenciales del entorno) |
| `FIREBASE_USE_DEFAULT_CREDENTIALS` | `true`, `false`: usa las credenciales del entorno (gcloud, Cloud Run) en lugar de las tres de arriba       | `false`                                          |
| `FIREBASE_CHECK_REVOKED`           | `true`, `false`: rechaza lo revocado en Firebase ([detalle](#firebase_check_revoked))                      | `false`                                          |
| `FIREBASE_REQUIRE_EMAIL_VERIFIED`  | `true`, `false`: exige el correo verificado al registrarse                                                 | `false`                                          |
| `SESSION_COOKIE_ENABLED`           | `true`, `false`: admite además una cookie de sesión ([detalle](#sesión-con-cookie-session_cookie_enabled)) | `false`                                          |
| `SESSION_COOKIE_TTL_SECONDS`       | 300–1209600 (14 días): cuánto dura esa cookie                                                              | `432000` (5 días)                                |
| `PUBLIC_REGISTRATION`              | `true`, `false` (valor **inicial** del ajuste)                                                             | sin definir = cerrado                            |
| `SETTINGS_CACHE_TTL_SECONDS`       | 0–300                                                                                                      | `5`                                              |
| `CORS_ORIGINS`                     | Orígenes exactos separados por comas, sin `/` final ni `*`                                                 | vacío (CORS desactivado)                         |
| `TRUST_PROXY`                      | 0–10: proxies de confianza delante de la API                                                               | `0`                                              |
| `PROXY_SECRET`                     | Secreto compartido con el servidor del frontend, para que envíe la IP real del cliente (32 bytes o más)    | vacío = no se usa                                |

## Endpoints

### Salud

| Método y ruta       | Descripción                                              |
| ------------------- | -------------------------------------------------------- |
| `GET /health`       | Liveness: el proceso está vivo. No consulta dependencias |
| `GET /health/ready` | Readiness: 200 o 503 según el estado de la base de datos |

### Autenticación

| Método y ruta         | Descripción                                                                                                                                                   |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/register` | Crea el usuario local de una cuenta de Firebase ya creada. Responde `404 REGISTRATION_DISABLED` si el ajuste `public_registration` está cerrado (por defecto) |
| `GET /auth/me`        | Perfil del usuario autenticado, con sus roles y permisos                                                                                                      |
| `PATCH /auth/me`      | Edita su propio perfil (nombre, apellido, país, teléfono, idioma). El correo no se puede cambiar; no toca Firebase Auth                                       |
| `GET /auth/config`    | Público. Qué admite este backend: `{ authProvider, publicRegistration, passwordReset, passwordChange }`                                                       |

Las rutas protegidas esperan `Authorization: Bearer <ID token de Firebase>`. El inicio de sesión, la
renovación del token y la recuperación de contraseña los hace el front con el SDK de Firebase: esta API no
tiene `login`, `refresh` ni recuperación de contraseña. Las rutas `POST /auth/session`, `/auth/logout` y
`/auth/logout-all` solo existen con la [sesión con cookie](#sesión-con-cookie-session_cookie_enabled) activada.

**Cambio de contraseña obligatorio.** No existe con Firebase: la contraseña la gestiona Firebase Auth (`GET /auth/config` devuelve `passwordReset` y `passwordChange` en `false`).

**Registro público.** Está **cerrado por defecto**: es el ajuste `public_registration` (ver [Ajustes de la aplicación](#ajustes-de-la-aplicación)). Si se abre, cualquier persona con una cuenta de Firebase puede crear su usuario local, que nace **sin roles ni permisos** (puede entrar y ver su perfil, nada más) salvo que haya un rol por defecto de solo lectura (`default_registration_role`). `GET /auth/config` lo refleja y el frontend oculta el registro.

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

| Método y ruta             | Permiso        | Descripción                                                                                                              |
| ------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `GET /users`              | `users:read`   | Lista de usuarios con sus roles (ver [Listados](#listados))                                                              |
| `POST /users`             | `users:manage` | Crea la cuenta en Firebase y el usuario local, con roles si se piden; el enlace de acceso solo para superadministradores |
| `GET /users/:id`          | `users:read`   | Detalle de un usuario                                                                                                    |
| `PATCH /users/:id`        | `users:update` | Edita su perfil. Correo, estado y credenciales no (400)                                                                  |
| `PATCH /users/:id/status` | `users:update` | Activa o desactiva: `{ status: "ACTIVE" \| "INACTIVE" }`                                                                 |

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

## Configurar Firebase

1. **Crea el proyecto** en la [consola de Firebase](https://console.firebase.google.com) (_Add project_).
2. **Activa Authentication:** _Build → Authentication → Get started_ y, en _Sign-in method_, habilita los
   proveedores que vayas a usar (como mínimo _Email/Password_ para el superadministrador).
3. **Da credenciales a la API** de una de estas dos formas. Sin ninguna, no arranca.

### Opción A: cuenta de servicio (por defecto)

En la consola: _Project settings → Service accounts → Generate new private key_. Se descarga un JSON; copia
tres de sus campos a tu `.env`:

| Variable                | Campo del JSON |
| ----------------------- | -------------- |
| `FIREBASE_PROJECT_ID`   | `project_id`   |
| `FIREBASE_CLIENT_EMAIL` | `client_email` |
| `FIREBASE_PRIVATE_KEY`  | `private_key`  |

La clave va en una sola línea, entre comillas dobles en el `.env` y con los saltos de línea escritos como
`\n`, tal como aparece en el JSON: de `-----BEGIN PRIVATE KEY-----` a `-----END PRIVATE KEY-----\n`. Si pones la
variable en el panel de un proveedor de hosting, pégala sin comillas. La API comprueba al arrancar que la
clave se puede leer.

> ⚠️ **La clave privada nunca se sube a git ni entra en la imagen.** `.env` está ignorado, y también los JSON
> llamados `*firebase-adminsdk*.json`, `service-account*.json` o `*serviceAccount*.json` (en `.gitignore` y en
> `.dockerignore`). **Un archivo con otro nombre no queda cubierto:** guárdalo fuera del proyecto o bórralo
> después de copiar los valores. Si la clave se filtra, elimínala en Google Cloud (_IAM → Service accounts →
> Keys_) y genera otra.

### Opción B: credenciales del entorno (recomendada en producción sobre Google Cloud)

No hay ninguna clave de larga vida que guardar. Pon `FIREBASE_USE_DEFAULT_CREDENTIALS=true`; las tres variables
de la opción A dejan de hacer falta.

- **Cloud Run u otro servicio de GCP:** asigna al servicio una cuenta de servicio con permiso sobre Firebase
  Authentication (rol _Firebase Authentication Admin_).
- **En local:** `gcloud auth application-default login` y, como esas credenciales no suelen indicar el
  proyecto, define `FIREBASE_PROJECT_ID`.

Al arrancar, la API pide un token y averigua el proyecto; si no puede, se detiene y dice por qué.

### `FIREBASE_CHECK_REVOKED`

Desactivar usuarios desde la API (pasarlos a `INACTIVE`) es inmediato con los dos valores: la API consulta el
usuario en la base de datos en cada petición. La variable decide qué pasa con lo que se hace **solo en
Firebase** (consola, Admin SDK u otro servicio). Con `true`, el usuario desactivado desde la API recibe `401`
en lugar de `403` porque su cuenta de Firebase queda deshabilitada y el token se rechaza antes de mirar la base:

| Caso                             | `false` (por defecto)                                     | `true`                                                 |
| -------------------------------- | --------------------------------------------------------- | ------------------------------------------------------ |
| Usuario desactivado desde la API | Rechazo inmediato (`403 ACCOUNT_INACTIVE`)                | Rechazo inmediato (`401 INVALID_TOKEN`)                |
| Cuenta inhabilitada en Firebase  | Sus ID tokens ya emitidos siguen valiendo hasta 1 h       | Rechazo en la siguiente petición (`401 INVALID_TOKEN`) |
| Sesiones revocadas en Firebase   | Los ID tokens ya emitidos siguen valiendo hasta 1 h       | Rechazo en la siguiente petición (`401 INVALID_TOKEN`) |
| Coste                            | El token se verifica sin consultar el estado de la cuenta | Una consulta a Firebase en cada petición con token     |

Con `false`, al arrancar en producción la API lo avisa en el log (en inglés): «las cuentas inhabilitadas o
sesiones revocadas en Firebase seguirán válidas hasta 1 h; desactivar usuarios desde la API sí es inmediato».

> ⚠️ **`FIREBASE_CHECK_REVOKED=true` no se ha verificado contra un Firebase real todavía.** Lo que dice la tabla
> para `true` es el comportamiento del SDK, cubierto solo con pruebas con dobles.

### Sesión con cookie (`SESSION_COOKIE_ENABLED`)

Apagada por defecto: con un frontend de solo navegador (React + Vite) basta el Bearer. Es para un frontend con servidor
propio, como Next.js, que necesita saber quién entra antes de que cargue el JavaScript. Con `true`, la API admite **además**
del Bearer una [cookie de sesión de Firebase](https://firebase.google.com/docs/auth/admin/manage-cookies):

| Método y ruta           | Se identifica con | Descripción                                                                                                                 |
| ----------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/session`    | Solo Bearer       | Cambia el ID token por la cookie. Responde `201 { expiresAt }`. Exige haber iniciado sesión hace menos de 5 minutos         |
| `POST /auth/logout`     | Nada              | Borra la cookie **de ese navegador**, aunque haya caducado                                                                  |
| `POST /auth/logout-all` | Bearer o cookie   | Cierra la sesión en **todos los dispositivos**: Firebase revoca todas las cookies y los tokens de renovación de esa persona |

- **La cookie** se llama `__session` (el único nombre que
  [Firebase Hosting](https://firebase.google.com/docs/hosting/manage-cache) deja pasar) y es `HttpOnly`, `SameSite=Lax`,
  `Path=/`, sin `Domain` y `Secure` en producción. Dura `SESSION_COOKIE_TTL_SECONDS` (5 días) y no se renueva: al caducar
  hay que volver a entrar.
- **Con `Authorization` solo cuenta el Bearer**, aunque no sirva. `POST /auth/register` no admite la cookie.
- **CSRF.** Toda escritura con la cookie necesita la cabecera `X-CSRF-Protection: 1` y, si lleva `Origin`, que esté en
  `CORS_ORIGINS`; si no, `403`. Con Bearer no hace falta. CORS sigue sin admitir credenciales: el navegador no envía la
  cookie a la API desde otro origen, lo hace el servidor del frontend.
- **Ningún `GET` puede cambiar nada**: con `SameSite=Lax` el navegador envía la cookie al seguir un enlace de otro sitio.
  `tests/integration/read-only-routes.test.ts` lo comprueba en todas las rutas, también en las que añadas.
- **Revocación.** Cada petición con cookie consulta a Firebase, también con `FIREBASE_CHECK_REVOKED=false`: una sesión
  revocada o una cuenta inhabilitada dejan de entrar en la siguiente petición, a cambio de esa consulta en cada una. Si
  Firebase no responde es un `500` y la cookie se conserva.
- **Errores:** `401 SESSION_EXPIRED` e `INVALID_SESSION` (la API borra la cookie), `401 RECENT_SIGN_IN_REQUIRED` al
  abrirla, y `403 CSRF_HEADER_MISSING` u `ORIGIN_NOT_ALLOWED`.
- **Permiso.** La cuenta de servicio necesita `firebaseauth.users.createSession`. Lo incluye el rol
  [_Firebase Authentication Admin_](https://docs.cloud.google.com/iam/docs/roles-permissions/firebaseauth); con un rol
  propio, añádelo.

> ⚠️ **Una cookie robada vale hasta que caduque.** `POST /auth/logout` solo borra la de ese navegador: una copia sigue
> entrando. Para anularla usa `POST /auth/logout-all` o desactiva al usuario. `logout-all` no anula los ID tokens ya
> emitidos si `FIREBASE_CHECK_REVOKED=false`: siguen valiendo como Bearer hasta 1 h, aunque no abren otra sesión.

> ⚠️ **Probada una sola vez contra un Firebase real** (28 de diciembre de 2026) y solo con la arquitectura hexagonal; no es
> una garantía general. [Qué se probó, qué no y cuánto tarda](https://github.com/wschub/start-stack/blob/main/docs/es/guia-de-uso.md#sesión-con-cookie).

### Cómo funciona

1. **Cómo se identifica a alguien.** `requireAuth` verifica el ID token, busca al usuario local por su `uid`
   y responde **401** si no existe (`USER_NOT_REGISTERED`), **403** si está inactivo (`ACCOUNT_INACTIVE`) y
   **500** si falla la base de datos o Firebase (nunca 401). Un token vencido, mal formado o inválido da 401
   con `TOKEN_EXPIRED`, `MALFORMED_TOKEN` o `INVALID_TOKEN`.
2. **Registro.** El front inicia sesión o crea la cuenta con el SDK de Firebase y después llama a
   `POST /auth/register` con el ID token y el perfil `{ firstName, lastName, … }`. El correo, el `uid` y el
   proveedor (`password`, `google.com`…) salen del token, no del cuerpo. El usuario nace sin roles. Si ya
   existe un usuario con ese correo y otro `uid` responde 409 (no se enlazan cuentas solas).
3. **Alta por un administrador.** `POST /users` (permiso `users:manage`; sustituye al antiguo `POST /auth/users`)
   crea la cuenta en Firebase, guarda el usuario local, asigna los roles pedidos (`roleIds`) y escribe los claims.
   Solo si quien la crea es **superadministrador** genera y devuelve un `passwordResetLink` de Firebase (con
   `Cache-Control: no-store`) para que la persona fije su contraseña (hasta que exista el envío por correo); para
   cualquier otro, el enlace no se genera. Solo un superadministrador puede conceder `SUPER_ADMIN`. Si Firebase ya tiene ese correo responde 409 `IDENTITY_EMAIL_ALREADY_EXISTS`; si falla el guardado
   en la base, la cuenta recién creada en Firebase se borra.
4. **Claims.** Los roles viajan en el token como custom claims, `{ userId, roles }` (`userId` es el `publicId`
   del usuario; `roles`, solo nombres de rol, nunca permisos). Son una **pista** para el front y otros
   servicios: se actualizan después de confirmar el cambio en la base (al asignar roles, y al renombrar o
   borrar un rol), con concurrencia limitada y los fallos en el log, sin revertir nada.
5. **Estado.** Al pasar un usuario a `INACTIVE` se deshabilita su cuenta de Firebase y se revocan sus refresh
   tokens; al reactivarlo se habilita. La base ya lo bloquea aunque Firebase no responda.
   Si la base dice `ACTIVE` y la cuenta quedó deshabilitada en Firebase (falló la reactivación o se hizo en la
   consola), repetir `PATCH /users/:id/status` con `ACTIVE` la vuelve a habilitar. Nadie puede hacerlo sobre su
   propia cuenta, y a un superadministrador solo lo rehabilita otro. **Desactiva siempre desde la API, no desde la
   consola**: manda la base de datos, y una activación en lote vuelve a habilitar sin avisar las cuentas que alguien
   inhabilitó en la consola.

**Para el front:**

- Inicio de sesión y registro: SDK de Firebase (`signInWithEmailAndPassword`, `createUserWithEmailAndPassword`,
  `signInWithPopup`…); envía `await user.getIdToken()` en `Authorization: Bearer`.
- Recuperar contraseña: `sendPasswordResetEmail(auth, email)` del SDK; esta API no interviene.
- Tras un cambio de roles, el token del usuario sigue llevando los claims anteriores hasta que se renueve:
  llama a `getIdToken(true)` para forzarlo. La API no lo necesita (autoriza contra la base).

## Roles y permisos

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

Si el correo ya existe en Firebase, se enlaza esa cuenta (no se crea otra ni se cambia su contraseña); si no,
se crea con la contraseña indicada. Si el usuario local ya existe, solo se le concede el rol. Sin terminal
interactiva (CI, contenedores) la contraseña se pasa en la variable `ADMIN_PASSWORD`.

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

- La API no guarda contraseñas ni emite tokens: la identidad es de Firebase. Las contraseñas que fija `admin:create` tienen un mínimo de 12 caracteres.
- Los permisos nunca se leen del token.
- Cuerpos de petición estrictos: un campo desconocido es un 400.
- Límites de intentos en memoria por IP: registro 10/h (cuentan todos los intentos) y alta de usuarios por un
  superadministrador 30/h. Con varias instancias hace falta un almacén compartido.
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

Las pruebas no usan Firebase ni emulador: un proveedor de identidad en memoria (`tests/helpers/session-fakes.ts`)
emite tokens `access:<uid>` (también `expired` y `malformed`).

Dos pruebas vigilan cosas que suelen romperse en silencio: `tests/unit/architecture/layers.test.ts` falla
si un import incumple las reglas de capas o un contexto usa el dominio de otro, y `tests/unit/config/env-example.test.ts` falla si
`.env.example` deja de coincidir con las variables que valida el código.

## Docker

```bash
docker compose up -d                                   # solo Postgres (desarrollo)
API_PORT=3100 docker compose --profile app up -d --build   # Postgres + migraciones + API
docker compose --profile app rm -sf api migrate        # detiene y borra la API y la migración
```

La imagen necesita las tres variables `FIREBASE_*` en tu `.env`: `docker compose --profile app` no hereda las
credenciales de tu equipo ([opción A](#configurar-firebase)). `FIREBASE_USE_DEFAULT_CREDENTIALS` también llega al
contenedor, pero el compose no le monta ninguna credencial: con `true`, en tu equipo la API no arranca.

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

| Paso                | Valor                                                                                                                                                                                                                                   |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Instalación         | `npm ci`                                                                                                                                                                                                                                |
| Compilación         | `npm run db:generate && npm run build`                                                                                                                                                                                                  |
| Antes de desplegar  | `npm run db:migrate`                                                                                                                                                                                                                    |
| Arranque            | `npm start`                                                                                                                                                                                                                             |
| Variables a definir | `NODE_ENV=production`, `DATABASE_URL`, `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` (o `FIREBASE_USE_DEFAULT_CREDENTIALS=true` en lugar de las tres de Firebase: recomendado en Google Cloud), `CORS_ORIGINS` |
| Detrás de un proxy  | `TRUST_PROXY=1`                                                                                                                                                                                                                         |

> La CLI de Prisma (`prisma`) es una dependencia de desarrollo. Si tu plataforma elimina las
> `devDependencies` antes de ejecutar `npm run db:migrate`, muévela a `dependencies` o configura la
> plataforma para conservarlas en ese paso.

Sirve la API por HTTPS: los ID tokens viajan en la cabecera `Authorization`.

Al arrancar en producción la API avisa en el log, sin impedirlo, si `CORS_ORIGINS` está vacío o tiene orígenes
`http://`. Dominios y proxy: [guía de uso, «Despliegue»](https://github.com/wschub/start-stack/blob/main/docs/es/guia-de-uso.md#9-despliegue).

Con Firebase, además, avisa si `FIREBASE_CHECK_REVOKED` es `false` (el valor por defecto): «las cuentas
inhabilitadas o sesiones revocadas en Firebase seguirán válidas hasta 1 h; desactivar usuarios desde la API sí es
inmediato».

## Hooks y CI

- **pre-commit:** lint, formato, tipos, pruebas unitarias y de aceptación.
- **pre-push:** pruebas de aceptación e integración (necesita Docker).
- **GitHub Actions** (`.github/workflows/ci.yml`): calidad y pruebas rápidas, integración, y compilación con
  auditoría de dependencias y una prueba de humo de la imagen Docker.
- **Dependabot** (`.github/dependabot.yml`): actualizaciones semanales de npm, GitHub Actions y Docker.

---

Generado con start-stack.
