# Arquitectura

API backend en Node.js + TypeScript con **arquitectura hexagonal** (puertos y adaptadores), organizada como
un monolito **por módulos**. Este documento explica las capas, las reglas de dependencia que un test hace
cumplir, cómo se conecta todo y cómo añadir un módulo nuevo.

## Mapa del código

```text
src/
  main.ts            arranque: lee el entorno, levanta el servidor, programa tareas y gestiona el apagado
  composition.ts     raíz de composición: conecta adaptadores con casos de uso
  app.ts             aplicación Express: seguridad, CORS, lectura de JSON, rutas y manejo de errores
  config/env.ts      variables de entorno validadas con Zod
  shared/            piezas sin lógica de negocio que usan todos los módulos
    errors/          AppError (tipo + código estable)
    http/            Problem Details, validación de entrada, límite de intentos, logger, servidor
    i18n/            idiomas y catálogo de mensajes (es/en)
    permissions/     definición de permisos y su catálogo (PermissionRegistry)
  modules/
    <módulo>/
      domain/          entidades, servicios de dominio e interfaces de repositorio
      application/     casos de uso y puertos hacia el exterior
      infrastructure/  adaptadores: base de datos, criptografía, servicios externos
      presentation/    HTTP: rutas, controladores, esquemas de entrada, middlewares
  generated/prisma/  cliente de Prisma (no se versiona; se crea con `npm run db:generate`)
```

Módulos actuales:

- `health`: liveness y readiness.
- `auth`: identidad con Firebase (registro, `GET /auth/me`, alta por un superadministrador), roles y permisos.
- `users`: entidad `User`, su repositorio, el DTO público y la administración de usuarios.

Además, `src/cli/create-admin.ts` es un segundo punto de entrada (línea de comandos) que reutiliza
`composition.ts` para crear el primer superadministrador.

## Las capas

| Capa             | Qué contiene                                                                                                                         | Qué no puede contener                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| `domain`         | Entidades con sus invariantes (`User`, `Role`), servicios de dominio (`password-policy`) e **interfaces** de repositorio             | HTTP, base de datos, librerías externas                     |
| `application`    | Casos de uso (una clase con `execute`) y **puertos**: interfaces de lo que el caso de uso necesita del exterior (`IdentityProvider`) | Adaptadores concretos, Express, Prisma, Zod                 |
| `infrastructure` | **Adaptadores** que implementan los puertos y repositorios: `PrismaUserRepository`, `FirebaseIdentityProvider`                       | Rutas, controladores o cualquier cosa de `presentation`     |
| `presentation`   | Rutas, controladores, esquemas Zod de entrada y middlewares. Traduce HTTP ↔ casos de uso                                             | Adaptadores de `infrastructure` (los recibe ya construidos) |

Las dependencias apuntan siempre hacia el dominio:

```text
presentation ──► application ──► domain ◄── infrastructure (implementa puertos y repositorios)
```

## Reglas de dependencia

`tests/unit/architecture/layers.test.ts` analiza todos los imports de `src/` y falla si alguno incumple
estas reglas. La lógica está en `tests/helpers/architecture.ts` y tiene sus propias pruebas
(`check-imports.test.ts`).

| Regla | Enunciado                                                                                                                                                                                                                                            |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1    | `domain/**` solo importa de `domain/**`, `shared/**` y módulos nativos de Node (`node:*`).                                                                                                                                                           |
| R2    | `application/**` importa de `domain/**`, `application/**`, `shared/**` y `node:*`; nunca de `infrastructure/**` ni de `presentation/**`.                                                                                                             |
| R3    | `presentation/**` importa de `application/**`, `domain/**` y `shared/**`; nunca de `infrastructure/**`.                                                                                                                                              |
| R4    | `infrastructure/**` importa de `domain/**`, `application/**` (puertos), `shared/**` y librerías externas; nunca de `presentation/**`.                                                                                                                |
| R5    | `shared/**` nunca importa de `modules/**`.                                                                                                                                                                                                           |
| R6    | `src/generated/**` solo lo importan `infrastructure/**` y `composition.ts`.                                                                                                                                                                          |
| R7    | `domain/**` y `application/**` no importan librerías de web, base de datos, log ni criptografía: `express`, `cors`, `helmet`, `cookie-parser`, `express-rate-limit`, `@prisma/*`, `pg`, `pino*`, `jose`, `@node-rs/argon2`, `zod`, `firebase-admin`. |
| R8    | `domain/**` y `application/**` no importan `shared/http/**`: el núcleo no conoce HTTP, aunque esté en `shared`.                                                                                                                                      |
| R9    | `src/config/**` solo lo importan `main.ts`, `composition.ts` y `src/cli/**`; el resto recibe la configuración por parámetros.                                                                                                                        |
| —     | **Entre módulos** solo se consume el `domain` y la `application` del otro (entidades, repositorios, puertos, DTO públicos); nunca su `infrastructure` ni su `presentation`.                                                                          |

Si el test falla, el mensaje indica la regla, el archivo y el import, por ejemplo:

```text
R2: src/modules/auth/application/use-cases/register-user.use-case.ts → ../../infrastructure/identity/firebase-identity-provider.ts
```

La solución casi nunca es mover el import: es definir un puerto en `application/ports` (o una interfaz en
`domain/repositories`), implementarlo en `infrastructure` e inyectarlo desde `composition.ts`.

## Composición

`src/composition.ts` es el **único** lugar donde se crean los adaptadores y se entregan a los casos de uso y a
los routers. Nada más en el código hace `new PrismaUserRepository(...)`.

```ts
const users = new PrismaUserRepository(prisma); // adaptador (infrastructure)
const identity = new FirebaseIdentityProvider({ auth }); // adaptador (infrastructure)

const authRouter = createAuthRouter({
  registerUser: new RegisterUser({ users }), // caso de uso (application)
  accessTokens: identity, // el puerto, no la clase de Firebase
  // …
});
```

- Los casos de uso reciben sus dependencias por el constructor, tipadas con la **interfaz** (puerto o
  repositorio), nunca con la clase concreta.
- Los módulos no leen `process.env` ni importan `config/env.ts`: `composition.ts` les pasa los valores que
  necesitan (credenciales de Firebase, orígenes permitidos).
- `app.ts` recibe los routers y las sondas ya construidos; por eso las pruebas de aceptación pueden montar la
  aplicación con dobles en memoria, sin base de datos.

## Permisos y roles

La autorización es **dinámica**: los roles viven en la base de datos y los crea el superadministrador; los
permisos los declara el código.

- **Permiso:** una clave estable `recurso:acción` (`users:read`). Cada módulo declara los suyos en
  `application/permissions.ts` con `definePermissions`, con un nombre en cada idioma.
- **Catálogo:** `composition.ts` reúne las listas de todos los módulos en un `PermissionRegistry`. Falla al
  arrancar si hay claves repetidas o mal formadas.
- **Rol:** un nombre y una lista de claves de permiso (`roles`, `role_permissions`). Un usuario puede tener
  varios roles (`user_roles`); sus permisos son la unión.
- **`SUPER_ADMIN`:** rol de sistema creado en la migración. Tiene todos los permisos del catálogo, incluidos
  los de módulos que se añadan después, y no se puede editar ni borrar.
- **Protección de rutas:** `authorize("users:read")` después de `authenticate`. Los permisos se consultan en
  cada petición (no viajan en el token), así un cambio de rol se aplica al instante. Pedir un permiso que
  no está en el catálogo falla al montar las rutas.

```ts
const read = [deps.authenticate, deps.authorize(USERS_PERMISSION.read)];
router.get("/users", read, controller.list);
```

Los middlewares `authenticate` y `authorize` pertenecen a `auth`. Los demás módulos **no los importan** (sería
usar la `presentation` de otro módulo): los reciben ya construidos desde `composition.ts`, igual que
cualquier otra dependencia. Del mismo modo, `users` no sabe de roles: expone el puerto `UserStatusGuard` y
`auth` lo implementa para proteger a los superadministradores.

## Flujo de una petición: `GET /auth/me`

1. **`app.ts`** aplica lo transversal: id de petición y log, cabeceras de seguridad, CORS y lectura del JSON
   con límite de tamaño.
2. **Ruta** (`presentation/routes/auth.routes.ts`): monta `requireAuth` y delega en el controlador.
3. **Middleware** (`presentation/middlewares/require-auth.ts`): extrae el token `Bearer` y lo verifica a
   través del puerto `AccessTokenVerifier`. No sabe que existe Firebase. Un token vencido, mal formado o
   inválido es un 401 (`TOKEN_EXPIRED`, `MALFORMED_TOKEN`, `INVALID_TOKEN`).
4. **Adaptador** (`infrastructure/identity/firebase-identity-provider.ts`): llama a `verifyIdToken` del SDK y
   traduce sus errores a `IdentityProviderError`. Cualquier otro fallo (red, credenciales) sube tal cual y
   responde 500, nunca 401. `firebase-admin` solo existe en esta capa (R7).
5. **Middleware**: busca al usuario local con `UserRepository.findByFirebaseUid`; 401 si no existe
   (`USER_NOT_REGISTERED`), 403 si está inactivo. Los permisos no vienen del token: se consultan en la base.
6. **Controlador**: `GetUserAccess` lee los roles y permisos de la base y responde con el usuario
   convertido con `toPublicUser` (nunca la entidad ni el `uid`).

Los roles también se copian al token como custom claims (`SyncRoleClaims`), solo como pista para el front:
se escriben **después** de confirmar el cambio en la base y un fallo se registra sin revertir nada.

Si algo falla, el código lanza un `AppError` con un tipo (`unauthenticated`, `conflict`…) y un código estable
(`USER_NOT_REGISTERED`). Express 5 lleva el error al manejador de `shared/http/error-handler.ts`, que
responde `application/problem+json` con el `detail` traducido según `Accept-Language`. Cualquier error
desconocido se convierte en un 500 genérico, sin detalles internos.

## Marcadores del CLI

En `src/composition.ts`, `src/main.ts`, `src/config/env.ts`, `.env.example`, el catálogo de mensajes y
`prisma/schema.prisma` hay comentarios como `// start-stack:imports` o `// start-stack:routers`. Son los
puntos donde `start-stack add module <nombre>` y `start-stack add pattern <patrón>` insertan código:
siempre justo encima del comentario. No cambian nada en tiempo de ejecución, pero si los borras o los
mueves los comandos se negarán a tocar el archivo. `start-stack doctor` avisa si falta alguno.

## Convenciones

**Nombres de archivo** (kebab-case, con sufijo de rol):

| Pieza                   | Ejemplo                                                                             |
| ----------------------- | ----------------------------------------------------------------------------------- |
| Entidad                 | `domain/entities/user.entity.ts`                                                    |
| Interfaz de repositorio | `domain/repositories/user.repository.ts`                                            |
| Servicio de dominio     | `domain/services/password-policy.ts`                                                |
| Puerto                  | `application/ports/identity-provider.ts`                                            |
| Caso de uso             | `application/use-cases/register-user.use-case.ts`                                   |
| Adaptador               | `infrastructure/database/prisma-user.repository.ts` (prefijo = tecnología)          |
| Rutas y controlador     | `presentation/routes/auth.routes.ts`, `presentation/controllers/auth.controller.ts` |
| Esquemas de entrada     | `presentation/schemas/auth.schemas.ts`                                              |

**Código:**

- ESM con imports relativos que incluyen la extensión `.ts`.
- Sin `enum` ni _parameter properties_: campos explícitos asignados en el constructor (compatible con el
  _type stripping_ de Node).
- Los cuerpos de las peticiones se validan con esquemas Zod **estrictos**: un campo desconocido es un 400.
- Todo código de error nuevo debe tener mensaje en español y en inglés en `shared/i18n/messages.ts`; hay una
  prueba que lo comprueba.
- El `id` numérico de la base de datos nunca sale de la persistencia: hacia fuera se usa `publicId` (UUID).

## Dónde van las pruebas

| Nivel       | Carpeta              | Qué prueba                                                                                   | Dependencias      |
| ----------- | -------------------- | -------------------------------------------------------------------------------------------- | ----------------- |
| Unitarias   | `tests/unit/`        | Dominio, casos de uso (con dobles de `tests/helpers`), `shared`, configuración, arquitectura | Ninguna           |
| Aceptación  | `tests/acceptance/`  | El contrato HTTP completo con Supertest: rutas, cabeceras, errores, límites de intentos      | Dobles en memoria |
| Integración | `tests/integration/` | Los adaptadores reales contra Postgres (Testcontainers) y el flujo de punta a punta          | Docker            |

`npm run test:unit` y `npm run test:acceptance` corren en cada commit; `npm run test:integration`, en cada
push. `npm run verify` lo ejecuta todo junto con lint, formato y tipos.

## Cómo añadir un módulo a mano

> La guía [ADDING-A-MODULE.md](ADDING-A-MODULE.md) hace este mismo recorrido con el código completo de
> un ejemplo (productos), sus pruebas y el principio que protege cada paso. Esto es el resumen.

Ejemplo: un módulo `products`. Trabaja de dentro hacia fuera, escribiendo primero la prueba de cada paso.

1. **Carpetas:** `src/modules/products/{domain,application,infrastructure,presentation}`.
2. **Dominio:** la entidad en `domain/entities/product.entity.ts` (con sus validaciones, lanzando `AppError`)
   y la interfaz `domain/repositories/product.repository.ts`. Pruebas en `tests/unit/modules/products/`.
3. **Aplicación:** un caso de uso por operación en `application/use-cases/`, que recibe el repositorio por el
   constructor. Si necesita algo del exterior que no sea un repositorio, define un puerto en
   `application/ports/`. Pruebas unitarias con un repositorio en memoria (`tests/helpers`).
4. **Persistencia:** añade el modelo a `prisma/schema.prisma` y ejecuta `npx prisma format`,
   `npx prisma migrate dev --name create_products` y `npm run db:generate`. Implementa
   `infrastructure/database/prisma-product.repository.ts`. Pruebas en `tests/integration/products/`.
5. **Permisos:** declara los del módulo en `application/permissions.ts`
   (`definePermissions("products", { "products:read": { es: "Ver productos", en: "View products" } })`).
6. **Presentación:** esquemas Zod estrictos en `presentation/schemas/`, el controlador y un
   `createProductsRouter(deps)` en `presentation/routes/`, que recibe `authenticate` y `authorize` y protege
   cada ruta con su permiso. Pruebas en `tests/acceptance/`.
7. **Mensajes:** añade a `shared/i18n/messages.ts` (es y en) los códigos de error nuevos.
8. **Composición:** en `composition.ts`, crea el repositorio y los casos de uso, añade el router a
   `routers` y suma `PRODUCTS_PERMISSIONS` al `PermissionRegistry`: con eso los permisos nuevos aparecen en
   `GET /permissions` y se pueden asignar a cualquier rol. Es el único archivo fuera del módulo que hay que tocar, además del esquema de Prisma y los mensajes.
9. **Verifica:** `npm run verify`. El test de arquitectura confirmará que el módulo nuevo respeta las capas.
