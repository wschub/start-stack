# Arquitectura

Este proyecto usa **capas simples (MVC)**: rutas, controladores, servicios y acceso a datos. Es la forma
clásica que casi todo desarrollador reconoce, y la más rápida de arrancar. Sin puertos ni inversión de
dependencias: los servicios usan directamente los repositorios de Prisma. El contrato HTTP es el mismo que
el de las maquetas hexagonal, DDD y Clean.

## Mapa del código

```text
src/
  main.ts            arranque del servidor y del worker (si hay patrón)
  app.ts             Express: cabeceras, CORS, errores, rutas de salud
  composition.ts     raíz de composición: crea repositorios, servicios, routers y el app
  config/env.ts      variables de entorno validadas (zod)
  cli/               comandos de administración (create-admin)

  routes/            rutas HTTP: qué ruta, qué middleware, qué controlador
  controllers/       lee la petición, valida con schemas, llama a un servicio, responde
  schemas/           esquemas zod de cada petición
  middlewares/       autenticación (requireAuth) y permisos (createPermissionGuard)
  services/          reglas de negocio: identidad (registro, alta por un administrador), roles, usuarios
  data/              modelos (User, Role) y repositorios de Prisma
  permissions/       catálogo de permisos por módulo (auth, users)
  lib/               código sin negocio: errores, HTTP, i18n, identidad (el proveedor de Firebase),
                     límites de intentos, scheduler
  generated/        cliente de Prisma (generado; no se edita)

prisma/              esquema y migraciones
tests/
  unit/              servicios, entidades, adaptadores y reglas de arquitectura
  acceptance/        contrato HTTP con repositorios en memoria
  integration/       repositorios de Prisma contra Postgres real
  helpers/           fakes y `wire()`, que cablea servicios igual que composition.ts
```

## Las capas

| Capa          | Qué hace                                                           | Puede importar                                     |
| ------------- | ------------------------------------------------------------------ | -------------------------------------------------- |
| `routes`      | Asocia ruta, middlewares y controlador                             | `controllers`, `middlewares`, `lib`, `permissions` |
| `controllers` | Traduce HTTP a llamadas de servicio y de vuelta                    | `services`, `schemas`, `lib`, `permissions`        |
| `middlewares` | Autenticación y permisos antes del controlador                     | `services`, `lib`, `permissions`                   |
| `services`    | Reglas de negocio y flujos (registro, rotación de sesiones, roles) | `services`, `data`, `lib`, `permissions`           |
| `data`        | Modelos y acceso a la base de datos con Prisma                     | `data`, `lib`, cliente generado                    |
| `lib`         | Utilidades sin negocio y adaptadores técnicos                      | solo `lib`                                         |

Los servicios **no importan Prisma**: reciben sus repositorios por parámetro y los usan. Solo `data/` y la
composición conocen el cliente de Prisma.

**Inyectables, no invertidos.** Los services reciben sus dependencias desde fuera (son inyectables: los
pruebas con fakes y la composición decide qué repositorio usar), pero dependen del tipo del repositorio Prisma
concreto, no de una abstracción propia de la capa de servicio. Cambiar de base de datos exige reescribir `data/`,
y puede que también algún service. Esto es deliberado: es la diferencia con la arquitectura hexagonal, donde los
casos de uso dependen de puertos que ellos mismos definen.

## Reglas de dependencia

`tests/unit/architecture/layers.test.ts` comprueba estas reglas sobre el código real y falla si alguna se
incumple:

- **Las capas solo importan hacia abajo** según la tabla anterior (una ruta nunca llama a un servicio
  saltándose el controlador).
- **Ningún servicio importa `express`, `@prisma/*` ni el cliente generado.**
- **Ninguna capa importa `data` excepto los servicios** (los middlewares llegan a la base de datos solo a
  través de un servicio).
- **`lib` no importa ninguna capa de negocio.**
- **Los servicios no forman ciclos**: si `usersService` depende de `rolesService`, `rolesService` no puede
  depender de `usersService`. Hoy la única dependencia entre servicios es `users → roles` (el cambio de
  estado protege a los superadministradores con los roles).

El test también prueba que las reglas detectan las violaciones: un controlador que importa un repositorio,
una ruta que llama a un servicio o un ciclo entre servicios hacen fallar la comprobación.

## Composición

`composition.ts` es el único lugar donde se crean los repositorios y se conectan los servicios:

```ts
const users = new PrismaUserRepository(prisma);
const roles = new PrismaRoleRepository(prisma);
const identity = new FirebaseIdentityProvider({ auth }); // lib/identity: el único sitio con firebase-admin
const sync = createIdentitySync({ users, roles, identity, onError });
const rolesService = createRolesService({ roles, users, registry: permissions, sync });
const usersService = createUsersService({ users, roles: rolesService, accounts: sync });
const auth = createAuthService({
  users,
  roles,
  identity,
  sync,
  access: rolesService.getUserAccess,
});
```

Para probar sin base de datos, `tests/helpers/wire.ts` hace lo mismo con repositorios en memoria.

## Permisos y roles

Cada módulo declara sus permisos en `src/permissions/<módulo>.ts` con la forma `recurso:acción`.
`composition.ts` los reúne en un `PermissionRegistry`. `roles.service.ts` calcula los permisos efectivos de
cada usuario en cada petición (no viajan en el token), así que un cambio de rol se aplica al instante. Un
permiso que no existe en el registro falla al montar la ruta, no en producción.

## Flujo de una petición: `GET /auth/me`

1. `routes/auth.routes.ts` monta `requireAuth` y delega en el controlador.
2. `middlewares/require-auth.ts` extrae el token `Bearer` y llama a `auth.authenticateAccessToken`.
3. `services/auth.service.ts` verifica el ID token con el proveedor de identidad (`lib/identity`, el único
   sitio que conoce `firebase-admin`): un token vencido, mal formado o inválido es un 401; cualquier otro fallo
   (red, base de datos) sube y responde 500. Después busca al usuario local por su `uid`: 401 si no existe
   (`USER_NOT_REGISTERED`), 403 si está inactivo.
4. `controllers/auth.controller.ts` pide a `roles.service.ts` los roles y permisos **de la base de datos**
   (nunca del token) y responde con el usuario público.

Los roles también se copian al token como custom claims (`identity-sync.service.ts`), solo como pista para el
front: se escriben después de confirmar el cambio en la base y un fallo se registra sin revertir nada.

## Marcadores del CLI

`start-stack add module` inserta código sobre los comentarios `// start-stack:<marcador>` de
`src/composition.ts`, del catálogo de mensajes y de `prisma/schema.prisma`. No los borres ni los muevas.

## Convenciones

- Un nombre de archivo por responsabilidad, en minúsculas y con guiones: `auth.service.ts`,
  `auth.controller.ts`, `auth.routes.ts`, `auth.schemas.ts`.
- Los servicios son funciones de fábrica (`createXService(deps)`) que devuelven un objeto con métodos; sus
  dependencias son repositorios o servicios, nunca el cliente de Prisma.
- Los errores de negocio son `AppError` con un `kind` y un `code`; la capa HTTP los traduce a Problem
  Details en es o en.
- TDD: cada cambio empieza por su prueba.

## Dónde van las pruebas

| Qué                                | Dónde                      | Cómo                                   |
| ---------------------------------- | -------------------------- | -------------------------------------- |
| Reglas de un servicio              | `tests/unit/services/`     | fakes en memoria pasados por parámetro |
| Entidades, adaptadores, utilidades | `tests/unit/`              | sin base de datos                      |
| Contrato HTTP                      | `tests/acceptance/`        | `wire()` + supertest                   |
| Repositorios reales                | `tests/integration/`       | Postgres en Testcontainers             |
| Reglas de capas                    | `tests/unit/architecture/` | análisis de imports del código real    |

## Añadir un recurso

Ver [ADDING-A-RESOURCE.md](ADDING-A-RESOURCE.md): recorrido completo con código y lo que cumple y lo que no
cumple de SOLID y DRY.
