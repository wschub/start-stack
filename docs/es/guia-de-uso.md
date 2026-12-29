# Guía de uso de start-stack

Los comandos de start-stack, en el orden en que se usan. Requiere **Node 24+** y, para la base de datos y las
pruebas de integración, **Docker** corriendo. English: [usage guide](../en/usage-guide.md).

## 1. Empezar

No hace falta instalar nada:

```bash
npx start-stack create mi-api
# o
npm create start-stack mi-api
```

(Si prefieres el comando corto: `npm i -g start-stack` y luego `start-stack create mi-api`.) Para ejecutarlo desde un
clon del repositorio, mira [CONTRIBUTING.es.md](../../CONTRIBUTING.es.md).

## 2. Crear un proyecto

Se ejecuta en la carpeta **donde quieras que se cree** el proyecto (se crea una subcarpeta con su nombre).

```bash
start-stack create <nombre> [opciones]
```

Sin opciones abre el asistente y pregunta todo (tipo, arquitectura, lenguaje, autenticación, frontend, gestor de
paquetes, patrones, Docker, git, instalación y base de datos). Las opciones que aún no existen aparecen como
"coming soon" y no se pueden elegir. El asistente está en inglés.

El paso _Frontend_ dice qué variante se va a generar, según la autenticación que acabas de elegir. Con Firebase:

```text
○ None (API only)                     solo la API
○ Next.js (Firebase)                  API y web con servidor propio, las dos con Firebase
● React + Vite (Firebase)             API y web, las dos con Firebase
○ Angular — coming soon               próximamente
```

Con JWT, la opción es `React + Vite (JWT)`; `Next.js (JWT)` sale como "coming soon". Para cambiar de variante, vuelve a empezar y elige la otra autenticación.

Antes de escribir nada muestra un resumen, «Your project», con la arquitectura, la autenticación, el frontend y los
patrones, y pregunta `Generate this project?`. Si respondes que no, no se crea nada. Con `-y` el resumen sale igual, sin
preguntar. En CI o en un script, sin terminal interactiva, usa siempre `-y`: sin él, el comando termina con un error.

| Opción                                        | Efecto                                                                              |
| --------------------------------------------- | ----------------------------------------------------------------------------------- |
| `--architecture <hexagonal\|ddd\|clean\|mvc>` | Arquitectura del proyecto (por defecto `hexagonal`)                                 |
| `--auth <jwt\|firebase>`                      | Autenticación (por defecto `jwt`); `firebase` en las 4 arquitecturas                |
| `--frontend <none\|react-vite\|next>`         | Añade una web en `frontend/` (por defecto, ninguna); `next` exige `--auth firebase` |
| `--pattern <outbox\|cqrs>`                    | Añade un patrón; se repite (`cqrs` requiere `outbox`)                               |
| `--no-docker`                                 | Sin Dockerfile ni contenedor de la API                                              |
| `--no-git`                                    | No inicializa git                                                                   |
| `--no-install`                                | No instala dependencias                                                             |
| `--no-database`                               | No levanta Postgres ni crea el superadministrador                                   |
| `-y`, `--yes`                                 | Sin preguntas: muestra el resumen y usa los valores por defecto de lo no indicado   |
| `--dry-run`                                   | Lista lo que crearía y no escribe nada                                              |

Ejemplos:

```bash
start-stack create tienda-productos                          # asistente
start-stack create tienda-productos -y --architecture ddd    # sin preguntas
start-stack create tienda-productos --dry-run                # solo ver qué crearía
start-stack create tienda -y --architecture clean --frontend react-vite
start-stack create tienda -y --auth firebase --frontend next
```

Si hay Docker, el asistente puede levantar Postgres (primer puerto libre desde 55432), aplicar las migraciones y
crear el superadministrador. La contraseña se pasa al proyecto por variable de entorno (`ADMIN_EMAIL` y
`ADMIN_PASSWORD` si usas `-y`), nunca como argumento.

### Qué incluye el proyecto generado

- Autenticación (JWT con cookie de refresco rotatoria, o Firebase), recuperación de contraseña, **cambio obligatorio
  de contraseña** para los usuarios que da de alta un administrador y `GET /auth/config` (público) para que un frontend
  sepa qué admite el backend.
- **Roles y permisos** dinámicos, `SUPER_ADMIN` protegido y endpoints de **usuarios** y **roles** con el
  [contrato de listados](../list-contract.md) común (paginación, orden, filtros).
- **Ajustes de la aplicación** (sección 7): el **registro público nace cerrado**.
- Errores traducidos (es/en), límites de peticiones, Docker, CI, Dependabot y pruebas unitarias, de aceptación y de
  integración con Postgres real.

### Frontend (React + Vite)

`--frontend react-vite` (o el paso "Frontend" del asistente) genera un monorepo: la API en `backend/` y una
aplicación React + Vite + TypeScript en `frontend/` (sale de la maqueta `front-mockup/`). Trae inicio de sesión,
registro y recuperación de contraseña (si el backend los admite), perfil, cambio obligatorio de contraseña, panel,
**usuarios**, **roles y permisos** y **ajustes**, tema claro/oscuro, español/inglés y menús y rutas protegidos por
permiso. Sin la opción, el proyecto es plano.

```bash
start-stack create tienda --frontend react-vite
cd tienda/backend  && npm run dev      # API en :3000
cd tienda/frontend && npm run dev      # web en :5173
cd tienda/frontend && npm run verify   # lint + formato + tipos + pruebas + compilación
```

- En la raíz del repositorio generado: `.scaffold.json` (manifiesto; `apps[0]` es el backend con `path: "backend"` y
  `apps[1]` el frontend), `docker-compose.yml`, los hooks de git (`.husky/`, que entran en cada carpeta), la CI y
  Dependabot (`.github/`) y un `README` (es/en) que explica la estructura. Cada carpeta es un proyecto de npm
  independiente, con su `package-lock.json` y su `npm run verify`.
- `add module`, `add pattern` y `doctor` se ejecutan **desde la raíz**: leen el manifiesto de allí y trabajan en la
  carpeta de `apps[0].path` (dentro de `backend/` avisan de que hay que subir un nivel).
- **Variables:** el frontend lee `VITE_API_URL` (`http://localhost:3000` por defecto; se incrusta al compilar: no
  pongas secretos en `VITE_*`). El backend admite el origen `http://localhost:5173` (`CORS_ORIGINS`): añade ahí el
  del frontend al desplegar (ver [Despliegue](#9-despliegue)).
- **Cookies:** el refresh token usa `SameSite=Strict` y `Path=/auth`. En producción el frontend y la API deben
  compartir sitio (mismo dominio registrable), y el proxy de Vite (`/api`) no lleva esa cookie.
- **Con Firebase** (`--auth firebase`) este frontend no usa cookies: la sesión es del SDK. Rellena `FIREBASE_*` en `backend/.env` y
  `VITE_FIREBASE_*` en `frontend/.env`, del mismo proyecto; `doctor` avisa si falta algo o no coinciden.

Detalle del frontend: [front-mockup/README.md](https://github.com/wschub/start-stack/blob/main/front-mockup/README.md).

### Frontend (Next.js)

`--frontend next` genera el mismo monorepo con una web de **Next.js 16** (App Router) en `frontend/`. Hoy solo existe con
Firebase, en las cuatro arquitecturas.

```bash
start-stack create tienda --auth firebase --frontend next
cd tienda/backend  && npm run dev      # API en :3000
cd tienda/frontend && npm run dev      # web en :3001
cd tienda/frontend && npm run verify   # lint, formato, tipos, pruebas, compilación y pruebas de la web compilada
```

Tiene las mismas pantallas que la de React: inicio de sesión, registro, recuperación de contraseña, panel, perfil, usuarios,
roles y ajustes. Lo que cambia es quién habla con la API:

|                        | React + Vite                                  | Next.js                                                              |
| ---------------------- | --------------------------------------------- | -------------------------------------------------------------------- |
| Quién llama a la API   | El navegador                                  | El servidor de Next.js; el navegador no conoce su dirección          |
| Sesión con Firebase    | ID token, guardado por el SDK en el navegador | Cookie `__session`, que JavaScript no puede leer                     |
| Configuración          | `VITE_*`, se incrusta al compilar             | Se lee al arrancar: la misma compilación vale para cualquier entorno |
| Coste de cada consulta | La API verifica el token sin salir a la red   | La API pregunta a Firebase ([cifras](#sesión-con-cookie))            |
| Despliegue             | Archivos estáticos                            | Un servidor de Node más                                              |

**Variables de `frontend/.env`.** Ninguna lleva `NEXT_PUBLIC_`:

| Variable         | Qué es                                                                                              |
| ---------------- | --------------------------------------------------------------------------------------------------- |
| `API_URL`        | Dirección de la API, vista desde el servidor de Next.js                                             |
| `APP_ORIGIN`     | Dirección pública de la web, sin barra final. Tiene que estar en el `CORS_ORIGINS` de la API        |
| `FIREBASE_WEB_*` | `API_KEY`, `AUTH_DOMAIN` y `PROJECT_ID` de la app web, del mismo proyecto que la API                |
| `CLIENT_IP_HOPS` | Cuántos proxies hay delante de la web. Viene en `0`: [cámbiala al desplegar](#client_ip_hops)       |
| `PROXY_SECRET`   | El mismo que en la API. El CLI genera uno y lo escribe en `backend/.env` y en `frontend/.env.local` |

El CLI deja puesto `SESSION_COOKIE_ENABLED=true` en la API. Solo faltan los datos de Firebase, y `doctor` avisa de los que
estén vacíos. Si una variable está mal, el servidor no arranca y dice cuál, sin mostrar su valor.

**Política de seguridad de contenido (CSP).** El navegador solo ejecuta los scripts de la web y solo se conecta a ella y a
Firebase. Antes de añadir nada de otro sitio:

- Una fuente, una imagen, un servicio externo o el inicio de sesión con Google **se bloquean** hasta que añadas su dirección en
  `src/server/csp.ts`.
- `npm run dev` usa una política más débil: comprueba los cambios con `npm run build` y `npm start`.
- Algunos estilos se permiten por su hash. Si al actualizar una librería falla una prueba, dice cuál es el nuevo; en el
  [README de la web](https://github.com/wschub/start-stack/blob/main/next-mockup/README.md#recalcular-los-hashes-de-la-csp)
  está cómo cambiarlo.
- No protege de una dependencia maliciosa ni limita a dónde llevan los enlaces.

**Docker.** `docker compose --env-file backend/.env --profile app up --build` levanta Postgres, la API y la web. En la imagen de
la web no entra ningún `.env`: la configuración se da al arrancar el contenedor.

Detalle de la web: [next-mockup/README.md](https://github.com/wschub/start-stack/blob/main/next-mockup/README.md).

### Autenticación con Firebase

> ⚠️ **Probado una sola vez contra un Firebase real: no es una garantía general.** El 4 de diciembre de 2026, sobre
> `main` tras el PR de despliegue y con un proyecto de Firebase desechable, pasaron 38 comprobaciones de la variante
> Firebase:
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
> Todo lo demás de la API está cubierto solo por pruebas con un proveedor de identidad en memoria y un SDK simulado.
>
> **El frontend con Firebase**, probado a mano una vez el 28 de diciembre de 2026 (UTC), antes de la 0.2.0, contra un
> proyecto de Firebase de pruebas:
>
> - El inicio de sesión del administrador.
> - El registro y la verificación del correo: el mensaje llega y su enlace funciona.
> - La recuperación de contraseña, también de una cuenta que nunca tuvo contraseña.
> - El alta por un administrador: el enlace, elegir la contraseña y entrar.
>
> **No verificado en el frontend contra un Firebase real:**
>
> - Un enlace de contraseña caducado.
> - Que Firebase rechace una contraseña débil: la política de ese proyecto solo exigía 12 caracteres, que la web ya
>   comprueba.
> - La recuperación de contraseña con una API key restringida.
> - La sesión compartida entre pestañas, la misma respuesta con un correo desconocido y retomar un registro a medias:
>   comprobado solo en un navegador contra el emulador de Firebase Auth.
>
> **La web de Next.js con Firebase**, probada una vez el 29 de diciembre de 2026 (UTC), antes de la 0.3.0, contra un proyecto de
> Firebase de pruebas, en `localhost` y con la arquitectura hexagonal:
>
> - Entrar desde Chrome, leer y escribir con la cookie, cerrar sesión y cerrarla en todos los dispositivos.
> - 20 cookies falsas o dañadas: firma, contenido o cabecera alterados, firmadas con otra clave, vacías y con basura. La API y la
>   web las rechazaron todas.
> - Ni la cookie, ni los tokens, ni `PROXY_SECRET` aparecieron en los registros.
> - Con React: entrar y renovar el token desde Chrome, enviando solo el origen.
>
> **No verificado con Next.js contra un Firebase real:**
>
> - El registro, la verificación del correo y la recuperación de contraseña: solo en Chrome con el emulador.
> - Las arquitecturas `ddd`, `clean` y `mvc`.
> - Una API key restringida por dominio, tampoco con React.
> - Un despliegue: ni la latencia ni el valor de `CLIENT_IP_HOPS`.
>
> Para probarlo con tu proyecto: [prueba manual](prueba-firebase.md).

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
- Desaparecen `JWT_*` y la cookie de refresco. Opcionales y apagadas: `FIREBASE_CHECK_REVOKED`,
  `FIREBASE_REQUIRE_EMAIL_VERIFIED` y `SESSION_COOKIE_ENABLED` ([sesión con cookie](#sesión-con-cookie)).
- El asistente no crea el superadministrador (hacen falta tus credenciales): configura Firebase (abajo) y ejecuta
  `npm run admin:create`. Si el correo ya existe en Firebase, se enlaza esa cuenta.
- Para el front: login y registro con el SDK de Firebase; recuperar contraseña con
  `sendPasswordResetEmail`; tras un cambio de roles, `getIdToken(true)` para renovar los claims
  `{ userId, roles }` (la API autoriza contra la base y no los necesita).
- Disponible en `hexagonal`, `ddd`, `clean` y `mvc`. `doctor`, `add module` y los patrones (`outbox`, y `cqrs`
  donde aplica) funcionan igual: las pruebas que generan usan el helper `tests/helpers/identity.ts`, que la
  variante reemplaza.
- Los ajustes de la aplicación, el guard del registro y el rol por defecto funcionan igual con Firebase (la ruta de registro exige el token).

#### Configurar Firebase

1. Crea el proyecto en la [consola de Firebase](https://console.firebase.google.com) (_Add project_).
2. Activa Authentication (_Build → Authentication → Get started_) y habilita en _Sign-in method_ tus proveedores
   (como mínimo _Email/Password_).
3. Da credenciales a la API. **Sin una de estas dos formas no arranca**, ni en desarrollo ni en producción:
   - **Cuenta de servicio (por defecto).** _Project settings → Service accounts → Generate new private key_, y copia
     del JSON a tu `.env`: `FIREBASE_PROJECT_ID` (`project_id`), `FIREBASE_CLIENT_EMAIL` (`client_email`) y
     `FIREBASE_PRIVATE_KEY` (`private_key`, en una línea, entre comillas y con los saltos escritos como `\n`). La
     clave se comprueba al arrancar.
   - **Credenciales del entorno (recomendada en producción sobre Google Cloud).**
     `FIREBASE_USE_DEFAULT_CREDENTIALS=true`. En Cloud Run, asigna al servicio una cuenta de servicio con el rol
     _Firebase Authentication Admin_; en local, `gcloud auth application-default login` y define
     `FIREBASE_PROJECT_ID`. No hay ninguna clave de larga vida que guardar.
4. `npm run db:migrate && npm run admin:create && npm run dev`.

> ⚠️ **La clave privada nunca se sube a git.** El proyecto generado ignora `.env` y los JSON llamados
> `*firebase-adminsdk*.json`, `service-account*.json` o `*serviceAccount*.json` (en `.gitignore` y
> `.dockerignore`). **Un archivo con otro nombre no queda cubierto:** guárdalo fuera del proyecto.

`start-stack doctor` avisa si las variables siguen vacías en `.env`.

#### El frontend con Firebase

Esto es para React + Vite. Para la otra web, mira [Frontend (Next.js)](#frontend-nextjs).

```bash
start-stack create tienda --auth firebase --frontend react-vite
```

Funciona con las cuatro arquitecturas. Además de las credenciales de la API en `backend/.env`, rellena en `frontend/.env`
`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN` y `VITE_FIREBASE_PROJECT_ID` (_Project settings → Your apps_, app web
del **mismo proyecto**). No son secretos, pero la clave de la cuenta de servicio sí: nunca va en el frontend.

| Pantalla                    | Qué hace con Firebase                                                                                                                                      |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inicio de sesión            | Con el SDK. La sesión vive en el navegador, sobrevive a recargar y la comparten las pestañas; la API recibe el ID token en `Authorization`                 |
| Registro                    | Si `PUBLIC_REGISTRATION` lo permite. Crea la cuenta en Firebase y el usuario en la API; si se queda a medias, repetirlo con la misma contraseña lo retoma  |
| Verificación del correo     | Solo con `FIREBASE_REQUIRE_EMAIL_VERIFIED=true`: Firebase envía el correo y la web espera a que se abra el enlace                                          |
| Recuperar contraseña        | Firebase envía el correo y sirve la página para elegir la nueva. La respuesta es la misma exista o no la cuenta                                            |
| Alta por un administrador   | Sin contraseña. Un superadministrador ve **una sola vez** un enlace para que la persona elija la suya; caduca, y después sirve «¿Olvidaste tu contraseña?» |
| Cambiar contraseña (perfil) | No está disponible                                                                                                                                         |

En la consola de Firebase, _Authentication → Settings_, pon la política de contraseñas en 12 caracteres como mínimo (por
defecto son 6, y la web no puede imponer los suyos a quien llame directamente a Firebase) y deja activada la protección
contra la enumeración de correos.

#### Sesión con cookie

`SESSION_COOKIE_ENABLED=true` hace que la API admita, **además** del Bearer, una cookie de sesión de Firebase. Es para un
frontend con servidor propio, como Next.js: con `--frontend next` ya viene en `true`. Con React + Vite déjala en `false`.

- `POST /auth/session` cambia el ID token de un inicio de sesión de hace menos de 5 minutos por la cookie `__session`
  (`HttpOnly`, `SameSite=Lax`, `Secure` en producción). Dura `SESSION_COOKIE_TTL_SECONDS`: 5 días por defecto, de 5 minutos
  a 14 días, sin renovación.
- Toda escritura con la cookie exige la cabecera `X-CSRF-Protection` y un origen de `CORS_ORIGINS`.
- Cada petición con cookie pregunta a Firebase si la sesión sigue vigente, sea cual sea `FIREBASE_CHECK_REVOKED`.
- La cuenta de servicio necesita el permiso `firebaseauth.users.createSession`, incluido en el rol
  [_Firebase Authentication Admin_](https://docs.cloud.google.com/iam/docs/roles-permissions/firebaseauth).

> ⚠️ **Una cookie robada vale hasta que caduque.** `POST /auth/logout` solo borra la de ese navegador. Para anularla hay que
> cerrar la sesión en todos los dispositivos (`POST /auth/logout-all`) o desactivar al usuario.
>
> `logout-all` no anula los **ID tokens** ya emitidos si `FIREBASE_CHECK_REVOKED=false`: siguen valiendo como Bearer hasta
> 1 h, aunque no pueden abrir otra sesión.

**Cuánto tarda.** Medido desde una red local contra un Firebase real, con 20 peticiones `GET /auth/me` de cada tipo:

| Identificación | Mediana | Media  | Percentil 95 |
| -------------- | ------- | ------ | ------------ |
| Bearer         | 10 ms   | 16 ms  | 35 ms        |
| Cookie         | 159 ms  | 217 ms | 482 ms       |

El ID token se verifica en la propia API, con las claves públicas de Google en memoria. La cookie necesita además una llamada
a Firebase en cada petición, que es lo que permite rechazar enseguida una sesión revocada. Desde un servidor desplegado las
cifras serán otras: mídelas ahí.

> ⚠️ **Probada una sola vez contra un Firebase real: no es una garantía general.** El 28 de diciembre de 2026, con un
> proyecto de Firebase de pruebas y la arquitectura **hexagonal**, pasaron los 22 casos:
>
> - Crear la cookie, sus atributos, el inicio de sesión reciente y el límite de intentos.
> - Usarla para leer y escribir, con y sin permiso; la defensa CSRF; que el Bearer mande sobre la cookie; cookies
>   manipuladas y tokens cambiados de sitio; y que ningún GET cambie nada.
> - Que deje de valer al desactivar al usuario, cambiar su contraseña, inhabilitar la cuenta en Firebase, usar `logout-all`
>   o caducar; y que una copia siga valiendo después de `logout`.
> - Con la cookie apagada, las mismas respuestas que la 0.2.0 con Bearer.
>
> **No verificado contra un Firebase real:**
>
> - Las arquitecturas `ddd`, `clean` y `mvc`: las cubren sus propias pruebas, con un proveedor de identidad en memoria.
> - Una cuenta de servicio sin `firebaseauth.users.createSession`. Una prueba automática simula esa respuesta de Google: la
>   API contesta un 500 genérico, sin cookie, y el motivo queda solo en el log.
> - La latencia desde un servidor desplegado.
>
> Para probarla con tu proyecto: [prueba manual, sección 6](prueba-firebase.md#6-cookie-de-sesión).

**Con Next.js** ten en cuenta:

- **Latencia y cuotas:** cada petición con cookie es una consulta a Firebase. Una página que pide varios datos hace varias: la
  de inicio, hasta cinco, y tarda unos 300 ms con las cifras de arriba. Con mucho tráfico, revisa las
  [cuotas de Firebase Authentication](https://firebase.google.com/docs/auth/limits).
- **Varios proyectos en `localhost`:** las cookies no distinguen puertos y todas se llaman `__session`, así que entrar en un
  proyecto cierra la sesión del otro. Usa una ventana privada o un nombre distinto para cada uno, como `a.localhost`.
- **Firmas falsificadas:** el emulador de Firebase emite cookies sin firmar. Que una firma falsa se rechace solo se comprueba
  contra un Firebase real. La API y la web de Next.js pasaron esa prueba [una vez](#autenticación-con-firebase).

El `README.md` del proyecto generado trae las rutas, los errores y el detalle.

#### `FIREBASE_CHECK_REVOKED`: qué cubre cada valor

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
- **Con frontend**, avisa también si la web y la API no se van a entender en local: `VITE_API_URL` apunta a un puerto
  que no es el de la API, o `CORS_ORIGINS` no incluye el origen de la web (`http://localhost:5173`, o el puerto de
  `vite.config.ts`). Compara los `.env` del proyecto; no mira una API desplegada ni comprueba qué está arrancado.

## 7. Ajustes de la aplicación

Un **ajuste** es una opción de negocio, no secreta, que el superadministrador cambia sin redesplegar. El catálogo
está en el código; la base de datos (`app_settings`) solo guarda los valores que alguien cambió.

| Ajuste                      | Tipo    | Por defecto | Valor inicial desde `.env` |
| --------------------------- | ------- | ----------- | -------------------------- |
| `public_registration`       | boolean | `false`     | `PUBLIC_REGISTRATION`      |
| `default_registration_role` | role    | ninguno     | —                          |

- **Endpoints:** `GET /settings`, `PATCH /settings/:key` (`{ "value": ... }`) y `DELETE /settings/:key` (vuelve a
  `.env` o al valor por defecto). Permisos `settings:read` y `settings:manage`; el superadministrador los recibe solo.
- **Precedencia:** base de datos → `.env` → valor por defecto; cada valor informa de su **origen**
  (`db`, `env`, `default`). En el frontend: pantalla **Ajustes** (`/settings`).
- **Registro cerrado por defecto:** `POST /auth/register` responde `404 REGISTRATION_DISABLED`. Ábrelo desde Ajustes
  (el frontend pide confirmación) o con `PUBLIC_REGISTRATION=true` como valor inicial. Si tu `.env` ya lo definía, sigue
  siendo el valor inicial.
- **Rol por defecto del registro:** el rol que reciben las cuentas nuevas. Debe ser un rol que no sea de sistema y
  solo con permisos de lectura (`*:read`); se valida al guardar **y otra vez al registrar** (si deja de cumplirlo, la
  cuenta se crea sin rol y se avisa en el log y en la fila del ajuste).
- **Caché y fallos:** caché en memoria de `SETTINGS_CACHE_TTL_SECONDS` (5 s; otras instancias ven el cambio en un TTL
  como máximo). Si la base de datos falla y no hay valor en caché, cada ajuste usa su `failSafe` (cerrado para el
  registro); nunca cae a `.env`.

```bash
curl -X PATCH http://localhost:3000/settings/public_registration \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{"value": true}'
```

## 8. Usuarios, roles y cambio obligatorio de contraseña

- **Usuarios** (`/users`): listado, alta (`users:manage`), edición, activar/desactivar (`users:update`) y asignación de
  roles (`roles:assign`). El último superadministrador activo está protegido.
- **Roles** (`/roles`, `/permissions`): crear, editar y borrar roles con cualquier conjunto de permisos (`roles:manage`);
  los roles de sistema son inmutables. Los cambios de permisos se aplican al instante, porque se autoriza contra la base
  de datos y no contra el token.
- **Cambio obligatorio (jwt):** quien da de alta un administrador nace con `mustChangePassword: true`. Mientras la
  tenga solo funcionan `GET /auth/me`, `POST /auth/password/change`, `POST /auth/refresh` y `POST /auth/logout`; lo demás
  responde `403 PASSWORD_CHANGE_REQUIRED`. El frontend lleva a una pantalla de cambio sin menú.
- **`GET /auth/config`** (público): `{ authProvider, publicRegistration, passwordReset, passwordChange }`; con
  Firebase, recuperar y cambiar contraseña son `false`.
- **Listados:** `page`, `pageSize`, `sort=campo:dir`, `q`, `filter[campo]`, con lista blanca por recurso. Referencia:
  [contrato de listados](../list-contract.md).

## 9. Despliegue

**Con los dominios que dan por defecto las plataformas (`vercel.app`, `railway.app`, `onrender.com`, `run.app`) el
frontend y la API quedan en sitios distintos y la sesión no sobrevive ahí: hace falta un dominio propio con
subdominios, o un proxy que sirva los dos en el mismo origen.**

Esto aplica a `jwt`, que guarda la sesión en una cookie. Con Firebase no: el frontend de React no usa ninguna, y la de Next.js es de
la propia web. «Mismo sitio» es el mismo dominio
registrable: `app.ejemplo.com` y `api.ejemplo.com` lo son; `a.vercel.app` y `b.vercel.app` no, porque esos sufijos están
en la [Public Suffix List](https://publicsuffix.org).

> El `docker-compose.yml` del proyecto generado es para desarrollo y pruebas locales, **no es una plantilla de
> producción**.

### Variables de la API

```bash
NODE_ENV=production                 # la cookie pasa a Secure: sirve la API por HTTPS
DATABASE_URL=postgresql://…
JWT_ACCESS_SECRET=…                 # openssl rand -base64 48
PASSWORD_RESET_URL=https://app.ejemplo.com/reset-password
PASSWORD_RESET_LOG_LINK=false       # el .env generado la trae en true: cámbiala
CORS_ORIGINS=https://app.ejemplo.com
TRUST_PROXY=1                       # número de proxies delante
COOKIE_SAME_SITE=strict
```

**Al pasar a producción, pon `PASSWORD_RESET_LOG_LINK=false` (o quítala).** El `.env` generado la trae en `true` y con
`NODE_ENV=production` la API no arranca: `Invalid or missing environment variables: PASSWORD_RESET_LOG_LINK (…)`. Pasa
igual al probar el compose con `API_NODE_ENV=production` y ese `.env`.

Con Firebase y `SESSION_COOKIE_ENABLED=true`, la cuenta de servicio necesita además `firebaseauth.users.createSession`
([detalle](#sesión-con-cookie)).

Con Firebase no hay `JWT_ACCESS_SECRET`, `PASSWORD_RESET_URL`, `PASSWORD_RESET_LOG_LINK` ni `COOKIE_SAME_SITE`; añade
sus credenciales ([Configurar Firebase](#configurar-firebase)). Antes de arrancar: `npm run db:migrate`; después, el
superadministrador:
`npm run admin:create:prod` (en la imagen: `node dist/cli/create-admin.js`).

### El frontend de React

- `VITE_API_URL` se incrusta **al compilar**: cada dominio exige volver a compilar.
- Es una aplicación de una sola página: el servidor debe responder `index.html` en cualquier ruta que no sea un archivo
  (en Nginx, `try_files`); si no, recargar en `/users` da 404.

Con Firebase, además:

- `VITE_FIREBASE_*` también se incrusta al compilar.
- No hay cookies: el frontend y la API pueden estar en sitios distintos, también en los dominios de las plataformas. Basta
  con poner el origen del frontend en `CORS_ORIGINS`. En la opción A sobra `proxy_cookie_path`.
- Añade el dominio del frontend en _Authentication → Settings → Authorized domains_.
- Restringe la API key a tus dominios (Google Cloud → _APIs y servicios → Credenciales_), **cuando ya hayas terminado de probar
  sin restricción**: así, si algo falla, sabes que es por ella. Usa el dominio entero (`app.ejemplo.com/*`), no una página: la web
  envía en `Referer` solo su origen (`strict-origin`), nunca la ruta. Según la
  [ayuda de Google](https://support.google.com/cloud/answer/6158862), con solo el origen no valen las restricciones a una página
  concreta. Que valgan las de dominio se deduce de ahí: **no lo hemos comprobado con una clave restringida real**. Conviene incluir también el
  de `VITE_FIREBASE_AUTH_DOMAIN`, donde están las páginas de Firebase que abren los enlaces de los correos; no lo
  hemos comprobado con una clave restringida: prueba la recuperación de contraseña después de restringirla.

### El frontend de Next.js

Es un servidor de Node: despliégalo con su `Dockerfile` o con `npm run build` y `npm start`. La API puede estar en otro dominio o
en una red privada, porque el navegador nunca la llama. Las opciones A y B, que vienen después, son para React.

```bash
# API
NODE_ENV=production                 # la cookie pasa a Secure
CORS_ORIGINS=https://app.ejemplo.com
SESSION_COOKIE_ENABLED=true
PROXY_SECRET=…                      # openssl rand -base64 32

# Web
API_URL=https://api.ejemplo.com
APP_ORIGIN=https://app.ejemplo.com  # exactamente lo que sale en el navegador
CLIENT_IP_HOPS=1                    # número exacto de proxies delante de la web
PROXY_SECRET=…                      # el mismo
FIREBASE_WEB_API_KEY=…              # y FIREBASE_WEB_AUTH_DOMAIN y FIREBASE_WEB_PROJECT_ID
```

- Sirve la web por HTTPS: con `Secure`, el navegador no envía la cookie por HTTP.
- Añade el dominio de la web a los dominios autorizados de Firebase y restringe la API key, igual que con React.
- Pon la web cerca de la API: cada página hace una o más peticiones entre las dos.

> ⚠️ **Todavía no se ha probado desplegada.** Está probada en local: con un navegador y el emulador de Firebase, y en
> contenedores. Mide en tu servidor la latencia y comprueba `CLIENT_IP_HOPS`.

#### `CLIENT_IP_HOPS`

Es el número exacto de proxies de confianza **delante de la web** (`TRUST_PROXY` cuenta los que hay delante de la API). Sirve para
que cada persona tenga sus propios límites de intentos.

| Valor              | Qué pasa                                                                               |
| ------------------ | -------------------------------------------------------------------------------------- |
| `0`                | No se envía ninguna IP: todas las personas comparten los límites y una puede agotarlos |
| De menos           | Se toma la IP de un proxy: también los comparten                                       |
| **El número real** | Cada persona tiene los suyos                                                           |
| De más             | Cualquiera puede inventarse su IP y saltárselos                                        |

Cuenta cada pieza que añade una dirección a `X-Forwarded-For`: solo un Nginx o el balanceador de la plataforma, `1`; una CDN y
además un balanceador, `2`. Compruébalo ya desplegada, con un token inventado:

```bash
WEB=https://app.ejemplo.com
for i in $(seq 31); do
  curl -s -o /dev/null -w '%{http_code}\n' -X POST "$WEB/api/auth/session" -H "Origin: $WEB" \
    -H 'X-CSRF-Protection: 1' -H 'Authorization: Bearer token.que.falla' -H "X-Forwarded-For: 6.6.6.$i"
done
```

1. Deben salir 30 veces `401` y después `429`. Si no llega el `429`, tu valor es de más: la IP inventada cuenta.
2. Repite **una** petición desde otra red, como la del móvil: debe dar `401`. Si da `429`, tu valor es de menos y las dos redes
   comparten el límite.

Tu red se queda 15 minutos sin poder iniciar sesión.

### Opción A: mismo origen, con la API en `/api`

Frontend: `VITE_API_URL=/api npm run build`. API: `CORS_ORIGINS=https://app.ejemplo.com` (necesaria aunque no haya CORS:
la comprobación CSRF la usa) y `TRUST_PROXY=1` (`2` si hay además un balanceador delante).

```nginx
server {
  listen 443 ssl;
  server_name app.ejemplo.com;
  # ssl_certificate y ssl_certificate_key

  root /srv/web;                       # el contenido de frontend/dist
  location / { try_files $uri /index.html; }

  location /api/ {
    proxy_pass http://api:3000/;       # la barra final quita /api
    proxy_cookie_path /auth /api/auth; # imprescindible: sin esto la sesión se pierde al recargar
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  }
}
```

> Este ejemplo de Nginx está **probado sin TLS** (HTTP en local, con Chromium). Las líneas de certificado y HTTPS no se
> han probado.

### Opción B: subdominios de un dominio propio

`https://app.ejemplo.com` y `https://api.ejemplo.com`. Frontend: `VITE_API_URL=https://api.ejemplo.com`. API:
`CORS_ORIGINS=https://app.ejemplo.com`, `COOKIE_SAME_SITE=strict` y `TRUST_PROXY` según los proxies que haya delante.

### Excepción sin garantías: `COOKIE_SAME_SITE=none`

Con sitios distintos, `COOKIE_SAME_SITE=none` (exige `NODE_ENV=production`) depende de las cookies de terceros: los
navegadores que las bloquean, como Safari, pierden la sesión al recargar. Solo se ha visto funcionar en Chromium. Usa
A o B.

### `TRUST_PROXY`

Es el número exacto de proxies delante de la API. De menos: todos los clientes comparten los límites de intentos. De
más: un cliente puede falsificar su IP.

### `PROXY_SECRET`

Para un frontend **con servidor propio**, como Next.js: todas las peticiones llegan desde ese servidor, así
que sin esto todas las personas compartirían los límites de intentos. Ese servidor envía la IP real en `X-Client-IP` y el
secreto en `X-Proxy-Secret`. La API solo hace caso a la IP si el secreto coincide; si no, la ignora **sin rechazar la
petición** y usa la de siempre (`TRUST_PROXY`). Con React + Vite déjala vacía.

- **Dónde va:** `.env` en la API y `.env.local` en el frontend; git ignora los dos. Con `--frontend next`, el CLI genera uno y lo
  escribe en los dos.
- **Qué más necesita:** [`CLIENT_IP_HOPS`](#client_ip_hops) en la web. Con `0` no se envía ninguna IP.
- **Valor:** 32 bytes aleatorios o más, el mismo en los dos: `openssl rand -base64 32`. No va en `VITE_*` ni en
  `NEXT_PUBLIC_*`, que son públicas.
- **Rotarlo:** genera otro, cámbialo en la API y en el frontend y reinicia los dos. Entre un reinicio y otro la aplicación
  sigue funcionando; solo se comparten los límites de intentos durante ese rato.
- **Si se filtra,** rótalo: quien lo tenga puede inventarse su IP y saltarse los límites de intentos. No da acceso a ninguna
  cuenta.
- `start-stack doctor` avisa si es corto, falta o no coincide. No muestra el valor.

### Avisos al arrancar

Con `NODE_ENV=production` la API arranca, pero avisa en el log si:

- `PASSWORD_RESET_URL` apunta a `localhost` o `127.0.0.1`, o no usa HTTPS;
- `CORS_ORIGINS` está vacío o tiene orígenes `http://`.

El aviso pasará a error cuando exista el adaptador de correo.

Con Firebase, además, avisa si `FIREBASE_CHECK_REVOKED` es `false` (el valor por defecto): «las cuentas
inhabilitadas o sesiones revocadas en Firebase seguirán válidas hasta 1 h; desactivar usuarios desde la API sí es
inmediato»
([qué cubre cada valor](#firebase_check_revoked-qué-cubre-cada-valor)).

### Recuperación de contraseña

Con Firebase los correos los envía Firebase y este apartado no aplica. Con `jwt` no hay envío de correo: implementa `PasswordResetNotifier` para que funcione en producción. Sin él, el log solo dice que
hubo una solicitud. `PASSWORD_RESET_LOG_LINK=true` escribe el enlace en el log **solo en local**: la API no arranca si
está en `true` con `NODE_ENV=production` o con un `PASSWORD_RESET_URL` que no sea `localhost` o `127.0.0.1`. El `.env`
generado la trae encendida; no lo copies al servidor.

### Comprobar

1. `GET /health/ready` responde 200.
2. Entra y recarga la página: la sesión sigue.
3. Cierra sesión y recarga: pide entrar.
4. En las herramientas del navegador, la cookie es `HttpOnly` y `Secure`, con `Path` `/auth` (`/api/auth` en la opción A).
   Con Firebase, el frontend de React no usa cookie: comprueba que las peticiones a la API llevan `Authorization` y que no hay errores de CORS.
   Con Next.js, la cookie es `__session`, `HttpOnly` y `Secure`, con `Path` `/`, y el navegador no llama a la API.
5. Recarga en `/users`: carga la aplicación, no un 404.
6. Con Next.js, la consola del navegador no muestra bloqueos de la CSP en ninguna pantalla que hayas cambiado.

## 10. Todavía no existen

`add` para otras piezas que no sean `module` (lectura por id, actualización, borrado, extender un contexto DDD
existente), más patrones (Cloud Tasks, Kafka, saga), otros lenguajes y bases de datos, Next.js con JWT y otros frontends.
