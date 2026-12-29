# front-mockup

> 🇬🇧 [English version](README.en.md)

Aplicación web en **React + Vite + TypeScript**, el frontend de referencia de start-stack: inicio de sesión contra la
API, rutas protegidas por permiso, panel con cifras reales, tabla de usuarios, perfil, tema claro/oscuro y español/inglés. Con
`start-stack create <nombre> --frontend react-vite` se genera en la carpeta `frontend/` de un repositorio que
también lleva el backend en `backend/`.

## Stack

| Pieza          | Elección                                                                   |
| -------------- | -------------------------------------------------------------------------- |
| Runtime        | Node.js 24 (LTS), ESM                                                      |
| UI             | React 19, Tailwind CSS 4, shadcn/ui (Radix), lucide                        |
| Rutas          | react-router 8 en modo biblioteca, carga por ruta (`lazy`)                 |
| Datos y estado | TanStack Query (servidor), Zustand (sesión), cliente `fetch` tipado a mano |
| Formularios    | react-hook-form + zod                                                      |
| i18n           | i18next: español e inglés                                                  |
| Pruebas        | Vitest, Testing Library, MSW (API simulada desde el contrato)              |
| Calidad        | ESLint, Prettier, husky                                                    |

## Puesta en marcha

```bash
npm ci
cp .env.example .env     # ya viene hecho en un proyecto generado
npm run dev              # http://localhost:5173 (la API debe estar en VITE_API_URL)
```

Para entrar necesitas un usuario: el superadministrador que crea `npm run admin:create` en el backend.

## Scripts

| Script              | Qué hace                                                                    |
| ------------------- | --------------------------------------------------------------------------- |
| `npm run dev`       | Servidor de desarrollo en el puerto 5173                                    |
| `npm run build`     | Comprueba los tipos y compila a `dist/`                                     |
| `npm test`          | Pruebas (Vitest, con la API simulada por MSW)                               |
| `npm run verify`    | Lint, formato, tipos, pruebas y compilación                                 |
| `npm run ui:update` | Vuelve a copiar los componentes de shadcn/ui con la versión fijada del lock |
| `npm run ui:check`  | Comprueba, sin red, que ningún componente copiado se editó a mano           |

## Variables de entorno

| Variable                    | Por defecto             | Para qué sirve                                          |
| --------------------------- | ----------------------- | ------------------------------------------------------- |
| `VITE_API_URL`              | `http://localhost:3000` | URL base de la API (sin barra final)                    |
| `VITE_FIREBASE_API_KEY`     | (vacía)                 | API key de la app web de Firebase                       |
| `VITE_FIREBASE_AUTH_DOMAIN` | (vacía)                 | Dominio de autenticación (`<proyecto>.firebaseapp.com`) |
| `VITE_FIREBASE_PROJECT_ID`  | (vacía)                 | El mismo proyecto que `FIREBASE_PROJECT_ID` en la API   |

Se leen al compilar (Vite las incrusta en el código): cambiar `VITE_API_URL` exige volver a ejecutar `npm run build`.
No pongas secretos en variables `VITE_*`: acaban en el JavaScript que descarga el navegador. El backend admite por
defecto el origen `http://localhost:5173` (`CORS_ORIGINS`); al desplegar, añade el origen del frontend ahí.

## Sesión con Firebase

La sesión es del SDK de Firebase: guarda el refresh token en el navegador (IndexedDB), renueva el ID token y la
comparten las pestañas. La API solo recibe ese token como `Authorization: Bearer`; no hay cookie de sesión.

- **Riesgo que se asume:** el refresh token está al alcance de JavaScript, así que un XSS podría llevárselo. Y salir
  (`signOut`) solo lo borra de este navegador: no lo revoca en el servidor. Para cortar una cuenta, desactívala desde
  la API (revoca sus sesiones en Firebase).
- **Restringe la API key:** en Google Cloud → APIs y servicios → Credenciales, limita la clave a los sitios web de tus
  dominios (y a `localhost` para desarrollo). Conviene incluir también el de `VITE_FIREBASE_AUTH_DOMAIN`, donde están
  las páginas de Firebase que abren los enlaces de los correos; no lo hemos comprobado con una clave restringida:
  prueba la recuperación de contraseña después de restringirla. La clave no es secreta, pero sin restricción se puede
  usar desde cualquier sitio.
- Sin las tres variables `VITE_FIREBASE_*` la web muestra una pantalla que las nombra; `npm run build` no falla.
- Al abrir la web se espera a que el SDK lea la sesión. Ante un 401 se pide un token nuevo (una sola vez, compartida)
  y se repite la petición. Los códigos `auth/*` del SDK se traducen en `adapters/firebase-errors.ts`.

## Estructura

```text
src/
  app/             servicios compartidos (API, autenticación, sesión) y su contexto de React
  components/
    ui/            shadcn/ui copiado: NO se edita (lo vigila shadcn.lock.json)
    layout/        menú lateral, cabecera, menú de usuario, selector de tema e idioma
  features/        una carpeta por funcionalidad: auth, dashboard, profile, users, roles
  i18n/            es.ts y en.ts (mismas claves; una prueba lo comprueba)
  lib/api/         cliente tipado, errores normalizados y serializador de listados
  routes/          router.tsx (rutas y guards) y nav.ts (entradas del menú)
tests/             pruebas; tests/msw/backend.ts es la API simulada
```

## Sesión y permisos

- `AuthProvider` (`features/auth/auth-provider.ts`) es la interfaz; aquí la implementa el adaptador de Firebase
  (`adapters/firebase-auth-provider.ts`), elegido en `features/auth/create-auth-provider.ts`. El adaptador JWT queda
  solo como doble en las pruebas de pantallas (`tests/setup.ts`).
- La sesión (usuario, roles y permisos de `GET /auth/me`) está en un store de Zustand. `useCan()("users:read")` sirve
  para ocultar partes de la interfaz y los guards `RequireAuth`, `RequirePermission` y `RequireRole` protegen rutas.
  Un permiso se declara en dos sitios que deben coincidir: la ruta (`routes/router.tsx`) y su entrada del menú
  (`routes/nav.ts`). **Ocultar es comodidad; la API es quien autoriza.**
- Los listados se piden con `api.list(path, params)`; el serializador sigue el [contrato de listados](https://github.com/wschub/start-stack/blob/main/docs/list-contract.md). Las cifras del
  panel salen de `meta.total` de una página de un elemento, sin endpoints nuevos.

## Tabla de usuarios y componentes de tabla

`/users` (permiso `users:read`) es una tabla dirigida por el servidor: columnas correo, nombre, roles, estado y alta;
orden por `createdAt`, `updatedAt`, `email`, `firstName`, `lastName` y `status` (hasta 3 criterios); filtros `q`,
`filter[status]`, `filter[role]` (las opciones salen de `GET /roles?pageSize=100`) y `filter[createdAt]` (rango).
Todo el estado va en la URL (`?page=2&sort=email:desc&filter[status]=ACTIVE`): sobrevive a recargar y se comparte.

- **Acciones** (con `can()`): editar y activar/desactivar (`users:update`), alta (`users:manage`). No hay borrado.
  No puedes desactivarte a ti mismo ni tocar a un superadministrador sin serlo (la acción sale deshabilitada); el
  último superadministrador activo lo protege la API y se explica con un aviso.
- **Un solo Sheet** crea y edita (`useResourceSheet`): el correo no se edita; los errores de la API se asignan a su
  campo (`409 EMAIL_ALREADY_EXISTS` → campo correo) y el resto sale como aviso con texto traducido.
- **Acciones masivas** (activar/desactivar seleccionados): una petición por usuario con `Promise.allSettled`, con
  resumen de éxitos y fallos; después se limpia la selección.
- **Sincronización tabla ↔ Sheet:** ambos leen la caché de TanStack Query (claves en `features/users/queryKeys.ts`:
  `['users','list',params]`, `['users','detail',id]`). Las mutaciones son optimistas (`onMutate` actualiza todas las
  listas cacheadas y el detalle), vuelven atrás en `onError` (con aviso) y refrescan en `onSettled`; si con el filtro
  activo la fila deja de cumplirlo, sale tras el refetch. No se recarga la página ni se copian datos a `useState`.

Los componentes genéricos están en `src/components/data-table/` y no saben de usuarios:

```ts
const productsResource = defineResource({            // lo que admite la API de ese recurso
  sortable: ["name", "price"], filters: { category: "select" }, search: true,
});
const col = createColumns<Product>()(productsResource);
const columns = [
  col.text("name", { label: "Nombre", sortable: true, filter: { type: "text" } }), // «text» = búsqueda global q
  col.badge("category", { label: "Categoría", filter: { type: "select", options } }),
  col.number("price", { label: "Precio", sortable: true }),
  // col.text("secret", { sortable: true })  ← error de compilación: no está en la lista blanca
];
<DataTable tableId="products" resource={productsResource} path="/products"
  queryKey={(params) => ["products", "list", params]} columns={columns} getRowId={(r) => r.id} />
```

`DataTable` (servidor) y `DataTableLocal` (en memoria) comparten interfaz y columnas: paginación (10/20/50/100),
orden, filtros (`text`, `select`, `boolean`, `date-range`), columnas visibles, selección de filas, acciones por fila y
masivas. `useResourceSheet` pinta el formulario con un `ResourcePresenter` (hoy solo el Sheet; un modal o una página
aparte serían otro presentador). Limitación: una tabla por URL (los parámetros no llevan prefijo).

## Cuenta: registro, recuperar contraseña, perfil

Con Firebase, las pantallas son las mismas que con JWT; cambia quién hace el trabajo:

- **Registro:** crea la cuenta en Firebase, da de alta el usuario con `POST /auth/register` y vuelve al login. Si el
  segundo paso falla, la cuenta de Firebase **no se borra**: repetir el registro con la misma contraseña lo retoma.
- **Correo sin verificar:** si la API lo exige (`FIREBASE_REQUIRE_EMAIL_VERIFIED=true`), se envía el correo de Firebase y
  una pantalla ofrece «Ya lo verifiqué» y «Reenviar correo».
- **Recuperar contraseña:** el correo y la página para elegir la nueva son de Firebase; la API no interviene. Solo por
  enlace, sin código. El enlace del login sale aunque `/auth/config` diga `passwordReset: false`.
- **Alta por un administrador:** sin contraseña. Un superadministrador recibe un enlace que se muestra **una sola vez** y
  caduca; quien lo abra elige la contraseña de la cuenta. Si caducó, la persona usa «¿Olvidaste tu contraseña?».
- **Cambiar contraseña** desde el perfil: no está disponible con Firebase.

En la consola de Firebase (Authentication → Settings) revisa dos ajustes:

- **Política de contraseñas:** los 12–128 caracteres solo los comprueba esta web, y cualquiera con la API key puede crear
  cuentas sin pasar por ella. Pon ahí también un mínimo de 12: por defecto son 6. La página de recuperación de Firebase
  aplica la política de Firebase, no la de aquí.
- **Protección contra la enumeración de correos:** déjala activada. En los proyectos anteriores al 15 de septiembre de
  2023 viene desactivada. Con ella, pedir la recuperación responde igual exista o no la cuenta; sin ella, Firebase lo
  delata a quien llame a su API, aunque esta web muestre siempre el mismo mensaje. El registro sí revela que un correo
  está ocupado, con o sin protección.

Que alguien cree una cuenta en Firebase con el registro cerrado no le da acceso: la API la rechaza.

Lo que sigue describe las pantallas; lo que habla de códigos, tokens de reset y sesiones revocadas es de la
autenticación JWT.

Al arrancar, la aplicación lee `GET /auth/config` (TanStack Query, una vez) y muestra solo lo que el backend admite:
`publicRegistration` → `/register` y el enlace «Crea una»; `passwordReset` → `/forgot-password`, `/reset-password` y el
enlace «¿Olvidaste tu contraseña?»; `passwordChange` → la sección «Cambiar contraseña» del perfil. Las rutas
deshabilitadas redirigen a `/login`. **Si la configuración no se puede leer, la app asume solo inicio de sesión**
(registro y recuperación ocultos) y no se rompe.

- **Registro** (`/register`): correo, contraseña (12–128 caracteres, sin reglas de composición; se muestra la política),
  nombre y apellido. `201` → aviso y paso a `/login` **sin abrir sesión**. Las cuentas nuevas nacen **sin roles ni
  permisos**: el panel les dice «tu cuenta aún no tiene permisos» hasta que un administrador les asigne un rol.
- **Recuperar** (`/forgot-password`): correo y método (enlace o código de 6 dígitos). La respuesta es siempre la misma
  exista o no la cuenta. **Reset** (`/reset-password?token=…`): el token se lee una vez y se quita de la URL con
  `history.replaceState`; `index.html` lleva `<meta name="referrer" content="strict-origin">`, que solo envía el origen. Un reset correcto revoca todas
  las sesiones: lleva al login.
- **Token de reset en local:** el backend no envía correos. Con `PASSWORD_RESET_LOG_LINK=true` (así viene en el `.env`
  generado; solo vale en local) el notificador por defecto escribe el enlace o el código en el **log del backend**: copia
  el `token` de ahí. Sin la variable solo queda constancia de la solicitud. En producción sustituye el notificador
  (`PasswordResetNotifier`) por un proveedor real de correo (SES, Resend, SMTP…) en la composición del backend.
- **Perfil** (`/profile`): nombre, apellido e idioma (`PATCH /auth/me`); el correo, los roles y los permisos son de solo
  lectura. El idioma del perfil fija el de la interfaz al iniciar sesión y al guardar.
- **Cambiar contraseña** (perfil): actual + nueva + confirmación (`POST /auth/password/change`). La respuesta trae un
  access token nuevo que sustituye al de memoria (la cookie de refresh la gestiona el navegador); las demás sesiones se
  cierran. Un `401 PASSWORD_CHANGED` (la contraseña cambió desde otro sitio) se resuelve con la renovación normal del
  cliente: si la cookie sigue valiendo se repite la petición; si no, se pide entrar de nuevo.
- Los campos de contraseña llevan mostrar/ocultar y `autocomplete` correcto (`username`, `current-password`,
  `new-password`); todos los códigos de error se traducen (nunca se enseña el código en crudo).

## Cambio obligatorio de contraseña

Con jwt, el usuario que crea un administrador (`POST /users`) nace con `mustChangePassword: true`. Mientras la tenga, la API solo
deja usar `GET /auth/me`, el cambio de contraseña, el refresh y cerrar sesión (el resto responde `403 PASSWORD_CHANGE_REQUIRED`).
El frontend lo refleja así:

- **Guard global:** si el usuario de la sesión tiene `mustChangePassword === true` (ausente = `false`, como en Firebase), toda
  ruta protegida redirige a `/change-password`, una pantalla propia sin menú lateral que reutiliza el formulario de cambio del
  perfil (la contraseña «actual» es la inicial que dio el administrador) y tiene siempre a la vista «Cerrar sesión». Al cambiarla,
  el token nuevo sustituye al de memoria, la marca pasa a `false` en el store y se entra al panel. El login con la marca va directo.
- **403 `PASSWORD_CHANGE_REQUIRED`** (p. ej. un administrador pone la marca con la sesión abierta): el 403 existente relee
  `/auth/me` (permitido), el store recibe la marca y el guard entra en juego. No se trata como «perdí un permiso»: no hay
  redirección a `/403` y la relectura es una sola (no hay bucle).
- **Alta con Firebase:** el Sheet no pide contraseña; cada persona elige la suya. Si quien da el alta es superadministrador,
  la API devuelve un enlace para elegirla: se enseña una vez, con un botón para copiarlo, y se descarta al cerrar. No pasa por
  la caché de consultas, la URL ni la consola. Envíalo por un canal privado: quien lo abra controla la cuenta. Caduca (el plazo lo
  fija Firebase) y la aplicación no genera otro: si ya no sirve, la persona usa «¿Olvidaste tu contraseña?». Los demás
  administradores ven la indicación de usar «¿Olvidaste tu contraseña?».
- **Administración:** el Sheet de alta avisa (solo con JWT) de que el usuario deberá cambiar su contraseña, y la
  tabla tiene la columna oculta por defecto «Cambio de clave pendiente», que solo se ofrece si el listado trae el campo. Las
  columnas de `DataTable` admiten `defaultHidden` y `availableWhen(rows)` en su `meta`.

## Ajustes de la aplicación

`/settings` (entrada de menú y ruta con `settings:read`; cambiar valores pide `settings:manage`) lista los ajustes de negocio
que un superadministrador cambia sin redesplegar (`GET /settings`, `PATCH /settings/:key`, `DELETE /settings/:key`). Usa
`DataTableLocal` (son pocos) con nombre y descripción, valor editable, origen (`Por defecto`, `Entorno` o `Aplicación`),
grupo y último cambio (fecha y quién). Los textos vienen de la API en el idioma de la petición, y el idioma va en la clave de caché.

- **Controles por tipo:** `boolean` → interruptor que guarda al instante (optimista, con vuelta atrás); `string` y `number` →
  campo con botón «Guardar» o Enter (**no** guarda en cada tecla; muestra «Sin guardar»); `enum` → selector; `role` → selector
  con «Ninguno» y los roles de `GET /roles?pageSize=100` que ya se sabe que valen (no de sistema, solo permisos `*:read`). El
  resto lo valida el backend. Sin `settings:manage` el valor es de solo lectura; sin `roles:read`, el rol se ve con su nombre
  (`valueLabel`).
- **Registro público:** activarlo pide confirmación («cualquier persona podrá crear una cuenta»); desactivarlo no. Tras cambiarlo
  se invalida `/auth/config`, así el enlace «Crea una» y la ruta `/register` reaccionan sin recargar. `/auth/config` además se
  relee al recuperar el foco (válido 5 s), porque otro administrador puede haberlo cambiado.
- **Restablecer** (`DELETE`): aparece cuando el origen es «Aplicación», con confirmación breve; el valor vuelve a `.env` o al
  valor por defecto.
- **Avisos:** si el rol por defecto se borró o dejó de ser de solo lectura, la fila lo dice (`warning`); el registro seguiría
  creando cuentas sin rol.
- **Errores:** `400 errors[{ field: "value", code }]` (`INVALID_SETTING_VALUE`, `UNKNOWN_ROLE`, `SYSTEM_ROLE_NOT_ALLOWED`,
  `ROLE_NOT_READ_ONLY`) salen traducidos bajo el propio control; `404 SETTING_NOT_FOUND`, como toast. Nunca el código en crudo.
- **Sincronización:** claves en `features/settings/queryKeys.ts` (`["settings", "list", idioma]`).

## Roles y permisos

`/roles` (permiso `roles:read`; crear, editar y borrar piden `roles:manage`) usa los mismos componentes que usuarios:
`DataTable` dirigido por el servidor (orden por `name`, `createdAt`, `updatedAt` e `isSystem`; `q` busca en nombre y
descripción; `filter[isSystem]`), un solo Sheet para crear y editar y mutaciones optimistas con vuelta atrás.

- **Roles de sistema** (`isSystem`): Editar y Eliminar salen deshabilitadas con un tooltip. Si la API aun así responde
  `SYSTEM_ROLE_IMMUTABLE`, se avisa con un toast.
- **Eliminar** abre un `AlertDialog` que dice «N usuarios perderán este rol» (`userCount`): el backend se lo quita a
  todos en cascada, y el frontend lo avisa antes.
- **Permisos:** `GET /permissions` (agrupados por módulo, con la etiqueta en el idioma de la petición). El selector tiene
  «seleccionar todo» por grupo y un contador. El idioma va en la clave de caché: al cambiarlo se vuelve a pedir.
  `UNKNOWN_PERMISSION` (la API devuelve `errors[{field:"permissions", code:<clave>}]`) se avisa en el selector con la
  clave; `ROLE_NAME_TAKEN` (409) va al campo del nombre.
- **Sincronización:** las claves de caché están en `features/roles/queryKeys.ts` (`["roles", …]`). Crear, editar o
  borrar un rol invalida también `["users"]` (la columna de roles) y las opciones de rol de los filtros y del Sheet de
  usuarios, que cuelgan de `["roles", "options"]`.
- **Roles en el Sheet de usuarios:** casillas con los roles (`GET /roles?pageSize=100`; **el máximo de la API es 100
  roles**, más allá habría que paginar o buscar). Solo se muestran con `roles:assign` **y** `roles:read`. Se guarda en
  orden perfil → estado → roles, y `PUT /users/:id/roles` solo si el conjunto cambió. Un fallo parcial deja guardado lo
  anterior y avisa (`SUPER_ADMIN_REQUIRED`, `LAST_SUPER_ADMIN` traducidos). La columna de roles se actualiza al instante.
- **`Accept-Language`:** el cliente de la API lo envía en cada petición con el idioma actual.
- **Permisos frescos.** El backend aplica los cambios de roles al instante, pero `can()` usa lo que leyó de
  `/auth/me`. Se relee `/auth/me` (a) al recuperar el foco de la ventana si pasaron más de 5 s, (b) ante cualquier 403
  y (c) cuando quien está conectado se edita a sí mismo (sus roles, o los permisos de un rol que posee). Menú y guards
  reaccionan, y si se pierde el permiso de la página actual se pasa a `/403`.

## shadcn/ui

Los componentes están copiados en `src/components/ui` con una versión fijada del CLI de shadcn (`shadcn.lock.json`,
con la licencia y la huella SHA-256 de cada archivo). Para actualizar: `npm run ui:update` (o
`npm run ui:update -- --version X.Y.Z`), revisa `git diff` y ejecuta `npm run verify`. Para añadir un componente,
añade su nombre a `components` en el lock y vuelve a ejecutar `ui:update`. Una prueba falla si un archivo copiado
cambia, sobra o falta, o si una dependencia tiene una licencia no permitida. El registro de shadcn importa `cn` del
paquete `cn`; `ui:update` lo reencamina a `@/lib/utils` (que lo reexporta) para que puedas personalizarlo en un solo sitio.
