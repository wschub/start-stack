# Instrucciones de uso de start-stack

> Documento de trabajo con los comandos en el orden en que se usan. Se irá ampliando con cada comando
> nuevo. La documentación definitiva y la publicación del paquete vienen después.

## 1. Preparar el comando (una vez)

El paquete aún no está en npm, así que se usa desde este repositorio. Requiere Node 24 y, para la base de
datos y las pruebas de integración, Docker corriendo.

```bash
cd start-stack/cli
npm install
npm run build && npm link      # deja disponible el comando `start-stack` en tu máquina
```

El comando enlazado ejecuta lo que hay compilado en `cli/dist`: **después de cambiar el código o
actualizar el repositorio, repite `npm run build`**, o seguirá ejecutando la versión anterior.

Sin enlazarlo, se puede ejecutar directo desde cualquier carpeta:

```bash
node /ruta/a/start-stack/cli/src/bin.ts <comando>
```

## 2. Crear un proyecto

Se ejecuta en la carpeta **donde quieras que se cree** el proyecto (se crea una subcarpeta con su nombre).

```bash
start-stack create <nombre> [opciones]
```

Sin opciones abre el asistente y pregunta todo (tipo, arquitectura, lenguaje, autenticación, frontend,
gestor de paquetes, patrones, Docker, git, instalación y base de datos). Las opciones que aún no existen aparecen
como "coming soon" y no se pueden elegir.

| Opción                                        | Efecto                                                               |
| --------------------------------------------- | -------------------------------------------------------------------- |
| `--architecture <hexagonal\|ddd\|clean\|mvc>` | Arquitectura del proyecto (por defecto `hexagonal`)                  |
| `--auth <jwt\|firebase>`                      | Autenticación (por defecto `jwt`); `firebase` en las 4 arquitecturas |
| `--no-docker`                                 | Sin Dockerfile ni contenedor de la API                               |
| `--no-git`                                    | No inicializa git                                                    |
| `--no-install`                                | No instala dependencias                                              |
| `--no-database`                               | No levanta Postgres ni crea el superadministrador                    |
| `-y`, `--yes`                                 | Sin preguntas: usa los valores por defecto de lo no indicado         |
| `--dry-run`                                   | Lista lo que crearía y no escribe nada                               |

Ejemplos:

```bash
start-stack create tienda-productos                          # asistente
start-stack create tienda-productos -y --architecture ddd    # sin preguntas
start-stack create tienda-productos --dry-run                # solo ver qué crearía
```

Si hay Docker, el asistente puede levantar Postgres (primer puerto libre desde 55432), aplicar las
migraciones y crear el superadministrador. La contraseña se pasa al proyecto por variable de entorno
(`ADMIN_EMAIL` y `ADMIN_PASSWORD` si usas `-y`), nunca como argumento.

### Frontend (React + Vite)

`--frontend react-vite` (o el paso "Frontend" del asistente) genera un monorepo: la API en `backend/` y una
aplicación React + Vite + TypeScript en `frontend/` (sale de la maqueta `front-mockup/`). Sin la opción, el
proyecto sigue siendo plano como siempre.

```bash
start-stack create tienda --frontend react-vite
```

- En la raíz del repositorio generado: `.scaffold.json` (manifiesto; `apps[0]` es el backend con `path: "backend"` y
  `apps[1]` el frontend), `docker-compose.yml`, los hooks de git (`.husky/`, que entran en cada carpeta), la CI y
  Dependabot (`.github/`, con `working-directory` y `/backend` y `/frontend`) y un `README` que explica la
  estructura. Cada carpeta es un proyecto de npm independiente, con su `package-lock.json` y su `npm run verify`.
- `add module`, `add pattern` y `doctor` se ejecutan **desde la raíz**: leen el manifiesto de allí y trabajan en la
  carpeta de `apps[0].path` (dentro de `backend/` avisan de que hay que subir un nivel).
- Por defecto: el backend admite el origen `http://localhost:5173` (`CORS_ORIGINS`), el frontend llama a
  `VITE_API_URL` (`http://localhost:3000`) y Vite puede hacer de proxy de `/api` hacia `localhost:3000`.
- **Cookies:** el refresh token usa `SameSite=Strict` y `Path=/auth`. En producción el frontend y la API deben
  compartir sitio (mismo dominio registrable), y el proxy de Vite (`/api`) no lleva esa cookie.
- **Limitación temporal:** `--auth firebase` con `--frontend react-vite` falla con un mensaje claro; el login de
  Firebase en el frontend aún no está implementado.

### Autenticación con Firebase

Con `--auth firebase` (o el paso "Authentication" del asistente) la identidad la gestiona Firebase y los
roles y permisos siguen en la base de datos, que es la autoridad. Se elige **al crear**: no hay `add auth`.
`-y` sigue usando `jwt`.

```bash
start-stack create tienda --auth firebase
```

- Endpoints: `POST /auth/register` (con el ID token y el perfil), `GET /auth/me`, `PATCH /auth/me` y `POST /users`
  (permiso `users:manage`; genera y devuelve un enlace de reset solo si quien da el alta es superadministrador, y
  borra la cuenta de Firebase si falla el guardado local; sustituye al antiguo `POST /auth/users`). No hay `login`,
  `refresh`, `logout` ni recuperación de contraseña: los hace el front con el SDK de Firebase.
- Variables (en tu `.env`, nunca en el repositorio; `.env.example` va vacío): `FIREBASE_PROJECT_ID`,
  `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`. Obligatorias en producción. Opcionales y apagadas:
  `FIREBASE_CHECK_REVOKED`, `FIREBASE_REQUIRE_EMAIL_VERIFIED`. Desaparecen `JWT_*`, la cookie, SameSite y CSRF.
- El asistente no crea el superadministrador (hacen falta tus credenciales): rellena el `.env` y ejecuta
  `npm run admin:create`. Si el correo ya existe en Firebase, se enlaza esa cuenta.
- Para el front: login y registro con el SDK de Firebase; recuperar contraseña con
  `sendPasswordResetEmail`; tras un cambio de roles, `getIdToken(true)` para renovar los claims
  `{ userId, roles }` (la API autoriza contra la base y no los necesita).
- Disponible en `hexagonal`, `ddd`, `clean` y `mvc`. `doctor`, `add module` y los patrones (`outbox`, y `cqrs`
  donde aplica) funcionan igual: las pruebas que generan usan el helper `tests/helpers/identity.ts`, que la
  variante reemplaza.
- Para quien desarrolla el CLI: la variante es una capa sobre la plantilla (`cli/variants/firebase/<arquitectura>`),
  derivada de un proyecto generado con `npm run derive-variant`; una prueba falla si la maqueta cambia sin volver a derivarla.

## 3. Arrancar el proyecto

```bash
cd tienda-productos
npm run dev                    # servidor con recarga
```

Después abre `http://localhost:3000/health/ready`. Si no se creó el superadministrador durante el
asistente: `npm run admin:create`.

Otros comandos del proyecto generado:

```bash
npm run verify                 # lint + formato + tipos + todas las pruebas (la integración necesita Docker)
npm run test:unit | test:acceptance | test:integration
docker compose up -d           # solo la base de datos
```

## 4. Añadir un módulo

Se ejecuta en la raíz del proyecto generado (donde está `.scaffold.json`).

```bash
start-stack add module <nombre> [opciones]
```

| Opción                  | Efecto                                                                                                               |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `--entity <nombre>`     | Nombre de la entidad en singular (por defecto, el del módulo)                                                        |
| `--path <nombre>`       | Ruta HTTP del módulo, sin barra (por defecto, el nombre del módulo). Los permisos siguen usando el nombre del módulo |
| `--field <nombre:tipo>` | Un campo; se repite. Tipos: `string`, `int`, `boolean`, `datetime`. Por defecto `name:string`                        |
| `--migrate`             | Crea también la migración de Prisma (necesita la base de datos arriba)                                               |
| `--dry-run`             | Lista lo que cambiaría y no escribe nada                                                                             |

Ejemplo:

```bash
start-stack add module catalog --entity product --path products \
  --field name --field priceCents:int --field active:boolean --migrate
```

Qué hace, según la arquitectura del proyecto:

- **hexagonal:** un módulo en `src/modules/<nombre>/` con sus cuatro capas.
- **ddd:** un contexto nuevo en `src/contexts/<nombre>/`, con agregado y evento `<entidad>.created`.
- **clean:** una pieza en cada capa (`entities`, `use-cases`, `interface-adapters`, `frameworks`).
- **mvc:** un repositorio (`data/`), un servicio (`services/`), un controlador, una ruta y su esquema.

En las tres genera crear y listar, los permisos `<nombre>:read` y `<nombre>:manage`, el modelo y el
repositorio de Prisma, los mensajes de error (es y en) y las pruebas (unitarias, de aceptación y de
integración con Postgres real). Lo conecta insertando código encima
de los comentarios `// start-stack:<marcador>` de `src/composition.ts`, del catálogo de mensajes y de
`prisma/schema.prisma`: **no borres ni muevas esos comentarios**. Si falta alguno, o algún archivo ya
existe, se detiene sin escribir nada.

Después del comando:

1. Sin `--migrate`, ejecuta la migración que te imprime: `npx prisma migrate dev --name add_<nombre>`
   (con la base de datos arriba). **Hasta que exista la migración, `npm run verify` falla**: la prueba de
   integración del módulo necesita su tabla.
2. Asigna los permisos nuevos a un rol (el superadministrador los recibe solo).
3. `npm run verify`.

## 5. Patrones

Un patrón es una pieza de arquitectura que se añade de una vez a un proyecto: archivos nuevos, su
migración y las conexiones necesarias. Se elige al crear el proyecto (paso "Patterns" del asistente o
`--pattern`) o después, con:

```bash
start-stack add pattern <nombre> [--migrate] [--dry-run]
```

`--migrate` aplica la migración (`npm run db:migrate`, necesita la base de datos arriba); sin él, el
comando te imprime ese paso. La migración del patrón ya viene escrita: no hace falta `prisma migrate dev`.

### Outbox

**Qué resuelve.** Guardar un cambio y avisar de él son dos escrituras: si el proceso cae entre las dos, el
aviso se pierde. Con outbox el aviso se guarda **en la misma transacción** que el cambio, en la tabla
`outbox_messages`, y un worker lo entrega después. Es la base para colas, notificaciones y reacciones
fiables (por ejemplo, "pago confirmado → actualizar stock y avisar al cliente").

**Qué garantiza.** Entrega _al menos una vez_: un mensaje puede llegar repetido, así que quien lo consuma
debe ignorar los que ya procesó (cada mensaje lleva un `id` estable). Si la entrega falla se reintenta con
espera creciente; tras `OUTBOX_MAX_ATTEMPTS` intentos queda marcado en la tabla (`failedAt`, `lastError`),
no se borra. Varias instancias de la API pueden correr el worker a la vez sin entregar lo mismo dos veces.

**Dónde aplica más.**

| Arquitectura | Dónde queda                                    | Cómo se usa                                                                                                 |
| ------------ | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| hexagonal    | `src/modules/messaging/`                       | El caso de uso llama `outbox.enqueue(...)` dentro de `unitOfWork.run(...)`                                  |
| clean        | `src/use-cases/messaging/` y `src/frameworks/` | Igual que en hexagonal                                                                                      |
| mvc          | `src/services/messaging/` y `src/data/`        | El servicio encola con `unitOfWork.run`; sin puertos: las interfaces son tipos en `src/lib/messaging/`      |
| ddd          | `src/platform/messaging/`                      | Los eventos de dominio de un agregado se escriben en el outbox al guardarlo, dentro de la misma transacción |

**Qué se genera.** El puerto `Outbox` (guardar un mensaje), `UnitOfWork` (una transacción con sus
repositorios), `MessageBroker` (por dónde sale el mensaje) y el caso de uso `DispatchOutbox`, con sus
adaptadores de Prisma y un broker en proceso. El worker arranca en `src/main.ts` y se configura con:

| Variable                  | Por defecto | Para qué                                                     |
| ------------------------- | ----------- | ------------------------------------------------------------ |
| `OUTBOX_WORKER`           | `true`      | Desactívalo en las instancias que no deban entregar mensajes |
| `OUTBOX_POLL_INTERVAL_MS` | `2000`      | Cada cuánto busca mensajes pendientes                        |
| `OUTBOX_BATCH_SIZE`       | `50`        | Cuántos toma por vuelta                                      |
| `OUTBOX_MAX_ATTEMPTS`     | `10`        | Intentos antes de darlo por agotado                          |

**Cómo se usa** (en `src/composition.ts`, donde el patrón dejó `unitOfWork` y `messageBroker`):

```ts
// Encolar, junto con el cambio (hexagonal, clean y mvc)
await unitOfWork.run(async ({ outbox, orders }) => {
  await orders.add(order);
  await outbox.enqueue({ topic: "order.paid", payload: { orderId: order.publicId } });
});

// Reaccionar (los manejadores deben tolerar repetidos: usa message.id)
messageBroker.subscribe("order.paid", async (message) => {
  /* ... */
});
```

Para que `orders` exista dentro de la transacción, devuélvelo en el segundo argumento de
`new PrismaUnitOfWork(prisma, ({ tx }) => ({ orders: new PrismaOrderRepository(tx) }))`. En DDD ese
argumento ya trae `events` (un `OutboxEventBus`): pásaselo al repositorio y sus eventos irán al outbox.

El payload debe ser JSON: las fechas llegan a los consumidores como texto. El broker incluido entrega
dentro del mismo proceso; para una cola externa (Cloud Tasks, Kafka, SQS) bastará con otra implementación
de `MessageBroker`, sin tocar el resto.

### CQRS (modelo de lectura)

**Qué resuelve.** Las lecturas de la lista de usuarios no compiten con las escrituras: un modelo de lectura
aparte (`user_summaries`) se alimenta del outbox y se consulta en `GET /users/summaries`. El CQRS ligero
(casos de uso de escritura separados de los de lectura) ya viene en hexagonal, DDD y Clean; este patrón
añade el modelo de lectura.

**Qué garantiza.** Un cambio de usuario se escribe y se anota en el outbox en la misma transacción. El
proyector aplica cada mensaje una sola vez (`processed_messages`, por `message.id`) y solo si es más reciente
que lo guardado: un mensaje repetido o viejo no altera nada. Un borrado elimina la fila. La lectura va por
detrás de la escritura: el retraso es el intervalo del worker (`OUTBOX_POLL_INTERVAL_MS`).

**Dónde queda.**

| Arquitectura | Proyector                                           | Qué se escribe en el outbox                                       |
| ------------ | --------------------------------------------------- | ----------------------------------------------------------------- |
| hexagonal    | `src/modules/read-models/`                          | `user.changed` (estado completo) en el repositorio                |
| clean        | `src/use-cases/read-models/` y `src/frameworks/`    | `user.changed` (estado completo) en el repositorio                |
| ddd          | `src/contexts/identity/application/event-handlers/` | los eventos de identity: `user.registered`, `user.status_changed` |

**Qué se genera.** La migración `add_user_summaries` (tablas y backfill de los usuarios que ya existían, para
`add pattern` sobre proyectos en uso), el modelo `UserSummary` y `ProcessedMessage`, el proyector, la consulta
`GET /users/summaries` (permiso `users:read`, montada antes que `/users/:id`) y sus pruebas, incluida la de
Postgres real.

```bash
start-stack create tienda --pattern cqrs          # trae también el outbox
start-stack add pattern cqrs --migrate            # sobre un proyecto existente
```

En hexagonal avisa de que suele ser excesivo: el CQRS ligero basta, salvo que las lecturas necesiten otra
forma de datos o escala. No se aplica en MVC.

## 6. Comprobar el proyecto

```bash
start-stack doctor
```

No escribe nada. Se ejecuta en la raíz del proyecto y comprueba que `add module` puede seguir trabajando:

- **Errores** (código de salida 1): falta o está repetido algún marcador `// start-stack:*`; el manifiesto
  lista un módulo sin carpeta; un módulo añadido no tiene su modelo en `prisma/schema.prisma` o no está
  registrado y montado en `src/composition.ts`; a un patrón del manifiesto le falta alguna pieza.
- **Avisos**: una carpeta de módulo que no está en el manifiesto; un módulo sin migración que cree su tabla.

## 7. Todavía no existen

`add` para otras piezas que no sean `module` (lectura por id, actualización, borrado, extender un
contexto DDD existente), más patrones (Cloud Tasks, Kafka, saga), otros lenguajes y bases de datos, frontend y la publicación en npm.

## 8. Para quien desarrolla el CLI

```bash
cd cli
npm run verify                 # lint + formato + tipos + pruebas unitarias
npm run test:e2e               # genera cada arquitectura, añade un módulo con migración, ejecuta `doctor` y su verify (Docker, ~4 min)
```

Cada maqueta (`hex-mockup`, `ddd-mockup`, `clean-mockup`, `mvc-mockup` y, para `--frontend react-vite`, `front-mockup`)
es la plantilla de su arquitectura (o del frontend): lo que se cambia ahí es lo que el CLI genera. Se prueban desde su carpeta con `npm run verify`.
