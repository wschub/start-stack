# Contrato de listados

Una sola forma de pedir y recibir listas en las cuatro arquitecturas (hexagonal, DDD, Clean y MVC), con jwt o
con firebase. Es la fuente que usa el frontend: si algo aquí cambia, cambia en las cuatro a la vez (hay pruebas
que lo vigilan en cada una).

Este archivo es la **fuente única** (`docs/list-contract.md` en la raíz del repositorio). `npm run sync-contract-doc`
(en `cli/`) lo copia a `<maqueta>/docs/list-contract.md`, y de ahí viaja a cada proyecto generado; una prueba del CLI
falla si alguna copia difiere.

Cubre `GET /users`, `GET /roles`, `GET /users/summaries` (patrón `cqrs`) y el listado de los módulos generados
con `add module`.

## Petición

```text
GET /users?page=1&pageSize=20&sort=createdAt:desc,email:asc&q=ana
          &filter[status]=ACTIVE&filter[role]=Soporte
          &filter[createdAt][from]=2026-01-01&filter[createdAt][to]=2026-01-31
```

| Parámetro       | Tipo / valores                        | Por defecto                   | Notas                                                              |
| --------------- | ------------------------------------- | ----------------------------- | ------------------------------------------------------------------ |
| `page`          | entero ≥ 1 (máx. 100 000)             | `1`                           | `page < 1` es un 400.                                              |
| `pageSize`      | entero de 1 a 100                     | `20`                          |                                                                    |
| `sort`          | `campo:asc\|desc`, separados por coma | orden por defecto del recurso | Hasta 3 criterios, sin campos repetidos. Sin dirección vale `asc`. |
| `q`             | texto, máx. 100                       | sin búsqueda                  | Sin distinguir mayúsculas; `%` y `_` se toman como texto.          |
| `filter[campo]` | según el campo (ver abajo)            | sin filtro                    | Solo los campos de la lista blanca del recurso.                    |

Tipos de filtro:

- **enum** y **boolean**: `filter[status]=ACTIVE`, `filter[isSystem]=true`.
- **string**: `filter[role]=Soporte` (máx. 100).
- **date-range**: `filter[createdAt][from]=2026-01-01` y/o `filter[createdAt][to]=2026-01-31`. Una fecha sin hora
  en `from` es el inicio de ese día y en `to` el final del día (UTC); también se acepta ISO con hora y zona.

Los corchetes llegan a Express 5 como claves planas (`"filter[status]"`); los lee `parseListQuery`, no el
parser de Express. Un parámetro repetido es un error.

## Respuesta

```json
{
  "data": [{ "...": "..." }],
  "meta": { "page": 1, "pageSize": 20, "total": 42, "totalPages": 3 }
}
```

- `totalPages = max(1, ceil(total / pageSize))`: una lista vacía tiene 1 página.
- Una `page` mayor que `totalPages` es válida: **200** con `data: []` y el `meta` correcto.
- El empate de orden se resuelve siempre de forma estable (por identificador), así la paginación no repite ni
  salta filas.
- No hay alias de la forma anterior: `items` y `search` ya no existen.

## Errores

Todo lo que no esté en la lista blanca (parámetro, campo de `sort`, filtro, valor de enum, fecha inválida,
`page < 1`, parámetro repetido, demasiados criterios) es un **400**:

```json
{
  "code": "VALIDATION_ERROR",
  "message": "…",
  "errors": [{ "field": "sort", "code": "invalid_value" }]
}
```

`errors[].code` es uno de `unrecognized_key` (parámetro, campo o filtro que no está en la lista blanca), `invalid_value`,
`invalid_range`, `too_big` o `duplicate`; nunca incluye el valor recibido.

## Listas blancas por recurso

| Recurso                | `sort` (por defecto)                                                               | `filter`                                                              | `q` busca en             |
| ---------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------ |
| `GET /users`           | `createdAt`, `updatedAt`, `email`, `firstName`, `lastName`, `status` (`email:asc`) | `status` (`ACTIVE`\|`INACTIVE`), `role` (nombre), `createdAt` (rango) | correo, nombre, apellido |
| `GET /roles`           | `name`, `createdAt`, `updatedAt`, `isSystem` (`isSystem:desc,name:asc`)            | `isSystem` (boolean)                                                  | nombre, descripción      |
| `GET /users/summaries` | `email`, `firstName`, `lastName`, `status` (`email:asc`)                           | `status`                                                              | correo, nombre, apellido |

Cada usuario de `GET /users` trae `roles` (los nombres) y, en jwt, `mustChangePassword` (opcional: si no viene, es `false`; en firebase no existe). Cada rol de `GET /roles` trae `permissions` y `userCount` (cuántos usuarios, activos o no, lo tienen). `GET /users/summaries` lee el modelo de lectura del
patrón `cqrs`, que no guarda roles ni fechas de alta, por eso su lista blanca es más corta.

## Dónde vive en el código

|                | Tipos y `buildPage`                      | `parseListQuery`                            | `escapeLike`                             |
| -------------- | ---------------------------------------- | ------------------------------------------- | ---------------------------------------- |
| Hexagonal, DDD | `src/shared/pagination.ts`               | `src/shared/http/list-query.ts`             | `src/shared/database/escape-like.ts`     |
| Clean          | `src/use-cases/pagination/pagination.ts` | `src/interface-adapters/http/list-query.ts` | `src/frameworks/database/escape-like.ts` |
| MVC            | `src/lib/pagination.ts`                  | `src/lib/http/list-query.ts`                | `src/lib/database/escape-like.ts`        |

La lista blanca de cada recurso se declara junto a sus esquemas de entrada (`userListSpec`, `roleListSpec`,
`userSummaryListSpec`).

## Endpoints relacionados

- `POST /users` (`users:manage`): alta por un administrador. En jwt, la contraseña inicial la elige quien da de
  alta y se entrega por otro canal. En firebase no hay contraseña: crea la cuenta en Firebase y el usuario local
  (con roles y claims) y, **solo si quien da el alta es superadministrador**, devuelve un `passwordResetLink` (con
  `Cache-Control: no-store`) para que la persona fije su contraseña. Sustituye al antiguo `POST /auth/users`.
- `PATCH /users/:id` (`users:update`): perfil (nombre, apellido, país, teléfono, idioma). El correo, el estado y las
  credenciales no se editan por aquí (en firebase tampoco se toca Firebase Auth).
- `PATCH /auth/me`: lo mismo, sobre el propio usuario.
- `GET /auth/config` (público): `{ authProvider: "jwt" | "firebase", publicRegistration, passwordReset, passwordChange }`. Es lo
  que el frontend consulta para saber qué pantallas mostrar; en firebase `passwordReset` y `passwordChange` son `false`.
- `GET /settings` (`settings:read`) → `{ data: [ajuste] }` (sin paginar: son pocos). Cada ajuste: `{ key, group, type, value,
valueLabel?, default, source, label, description, options?, envVar?, warning?, updatedAt, updatedBy }`. `type` es
  `boolean | string | number | enum | role` (`role`: `value` es el `publicId` de un rol o `null`, y `valueLabel` su nombre).
  `source` es `db | env | default` (de dónde sale el valor vigente: BD → `.env` → default). `label` y `description` salen en
  el idioma de `Accept-Language`. `warning` indica que el valor guardado dejó de cumplir sus reglas (p. ej. `ROLE_NOT_READ_ONLY`).
  `PATCH /settings/:key` (`settings:manage`) `{ value }` → `200 { setting }`; clave desconocida `404 SETTING_NOT_FOUND`; valor
  inválido `400` con `errors[{ field: "value", code }]` (`INVALID_SETTING_VALUE`, `UNKNOWN_ROLE`, `SYSTEM_ROLE_NOT_ALLOWED`,
  `ROLE_NOT_READ_ONLY`). `DELETE /settings/:key` (`settings:manage`) quita el valor guardado y devuelve `200 { setting }`.
  `public_registration` es un ajuste: `POST /auth/register` existe siempre y responde `404 REGISTRATION_DISABLED` si está
  cerrado; `GET /auth/config` lo lee del mismo ajuste.
- `POST /auth/password/change` (jwt): `{ currentPassword, newPassword }` → `200 { accessToken, tokenType, expiresIn }` y la
  cookie de refresh nueva. Cierra las demás sesiones. Errores `400` con `errors[{ field, code }]`: `INVALID_CURRENT_PASSWORD`
  (`currentPassword`), `SAME_PASSWORD` (`newPassword`) y `WEAK_PASSWORD`. Los access tokens emitidos antes del cambio (o
  de un reset) dejan de valer: `401 PASSWORD_CHANGED`; la sesión nueva que devuelve el cambio sí vale.
- `mustChangePassword` (jwt): el alta por un administrador (`POST /users`) deja el usuario con la marca. Mientras esté, solo
  pasan `GET /auth/me`, `POST /auth/password/change`, `POST /auth/refresh` y `POST /auth/logout`; el resto es
  `403 PASSWORD_CHANGE_REQUIRED`. En firebase no existe.

## Documentos relacionados

Este archivo se copia a cada proyecto generado, por eso los enlaces son absolutos.

- Ajustes de la aplicación (`/settings`, registro público cerrado por defecto, rol por defecto): [guía de uso, sección 7](https://github.com/wschub/start-stack/blob/main/docs/es/guia-de-uso.md#7-ajustes-de-la-aplicación)
  y [usage guide, section 7](https://github.com/wschub/start-stack/blob/main/docs/en/usage-guide.md#7-application-settings).
- Frontend (tablas, filtros en la URL, usuarios, roles y ajustes): [guía de uso, sección Frontend](https://github.com/wschub/start-stack/blob/main/docs/es/guia-de-uso.md#frontend-react--vite).
- Autenticación y `GET /auth/config`: [guía de uso, sección 8](https://github.com/wschub/start-stack/blob/main/docs/es/guia-de-uso.md#8-usuarios-roles-y-cambio-obligatorio-de-contraseña).
