# Añadir un campo a un modelo de lectura

Esta guía recorre un cambio real sobre el modelo de lectura de usuarios que crea `--pattern cqrs`: añadir el
**teléfono móvil** a `user_summaries`. El código está verificado: se aplicó en una copia de un proyecto
generado con `start-stack create --pattern cqrs --architecture hexagonal`, y `npm run verify` pasó
(lint, formato, tipos y todas las pruebas, con Postgres real).

Las rutas son las de hexagonal. En Clean, el proyector está en `src/use-cases/read-models/` y el almacén en
`src/frameworks/database/`; en DDD, el proyector está en
`src/contexts/identity/application/event-handlers/` y los eventos llevan el estado completo.

## 1. El modelo de lectura (Prisma)

En `prisma/schema.prisma`, dentro de `model UserSummary`:

```prisma
  mobilePhone     String?
```

## 2. La migración, con su backfill

Crea la migración sin aplicarla todavía, para poder añadir el relleno de los usuarios que ya existen:

```bash
npx prisma migrate dev --name add_summary_phone --create-only
```

Edita el `migration.sql` generado y añade al final:

```sql
-- Backfill: los resúmenes que ya existían reciben el teléfono de su usuario.
UPDATE "user_summaries" AS s
SET "mobilePhone" = u."mobilePhone"
FROM "users" AS u
WHERE u."publicId" = s."publicId";
```

Después aplícala: `npx prisma migrate dev`.

## 3. Lo que se escribe en el outbox

En `src/modules/users/infrastructure/database/prisma-user.repository.ts`, el `payload` de `user.changed`
(en `add` y en `update`, dentro de la transacción) gana el campo:

```ts
payload: {
  publicId: user.publicId,
  email: user.email,
  firstName: user.firstName,
  lastName: user.lastName,
  mobilePhone: user.mobilePhone,
  status: user.status,
  occurredAt: user.updatedAt.toISOString(),
},
```

Ojo: el cambio afecta a los mensajes nuevos. Los que ya estaban en el outbox no llevan el campo, y el
proyector lo trata como `null`.

## 4. El puerto

En `src/modules/read-models/application/ports/user-summary-store.ts`:

```ts
export interface UserSummary {
  publicId: string;
  email: string;
  firstName: string;
  lastName: string;
  status: string;
  mobilePhone: string | null;
}
```

## 5. El proyector

En `src/modules/read-models/application/use-cases/project-user-change.use-case.ts`, una función que acepta
el campo ausente, y su uso en el cambio de tipo `upsert`:

```ts
function optional(payload: unknown, name: string): string | null {
  const value = typeof payload === "object" && payload !== null ? Reflect.get(payload, name) : undefined;
  return typeof value === "string" && value.length > 0 ? value : null;
}

// dentro de execute(), en el cambio de tipo upsert:
summary: {
  publicId: field(payload, "publicId"),
  email: field(payload, "email"),
  firstName: field(payload, "firstName"),
  lastName: field(payload, "lastName"),
  status: field(payload, "status"),
  mobilePhone: optional(payload, "mobilePhone"),
},
```

## 6. El almacén

En `src/modules/read-models/infrastructure/database/prisma-user-summary-store.ts`, el campo se aplica al
actualizar (`updateMany`) y se devuelve al listar:

```ts
// en apply(), en el data del updateMany:
mobilePhone: summary.mobilePhone,

// en list(), al mapear cada fila:
mobilePhone: row.mobilePhone,
```

La creación (`create`) ya lo incluye, porque copia `summary` entero.

## 7. Las pruebas

Los datos de prueba del proyector, del contrato HTTP y del almacén llevan el campo. Por ejemplo, en la
prueba de integración de `apply`:

```ts
summary: { publicId: LUIS, email: "luis@example.com", firstName: "Luis", lastName: "Pérez", status: "ACTIVE", mobilePhone: null },
```

La prueba de backfill de `prisma-user-summary-store.test.ts` sigue leyendo la migración de `add_user_summaries`.
Para comprobar el relleno del teléfono, añade una prueba que cree un usuario con teléfono, ejecute las dos
migraciones y compruebe el campo.

## 8. Comprobar

```bash
npm run verify
```

---

## Borrado de usuarios

Ninguna arquitectura de start-stack expone borrado de usuarios: no hay ruta `DELETE` de usuarios ni caso de uso
que lo haga. En hexagonal, Clean y DDD solo se borran roles. Por eso el proyector sabe manejar `user.deleted`
(hexagonal y Clean lo tratan como borrado de la fila), pero nadie emite ese evento todavía. Si añades un borrado,
emite `user.deleted` con `publicId` y `occurredAt` dentro de la misma transacción; en DDD, además, tendrías que
añadir el evento al agregado, porque hoy no existe.

## Cuándo cambia el contrato

Añadir un campo es compatible: los clientes existentes ignoran lo que no conocen. Renombrar o quitar un
campo, o cambiar su tipo, rompe a quien lee `GET /users/summaries`. En ese caso, crea una versión nueva del
endpoint y deja la anterior mientras haga falta.

## Lo que cumple y lo que no

- **Responsabilidad única:** el repositorio escribe y anota; el proyector traduce; el almacén guarda; la ruta
  solo lee. Cada cosa está en su archivo.
- **Abierto/cerrado:** un modelo de lectura nuevo no obliga a tocar el existente, pero sí el cableado de
  `composition.ts` y el outbox del repositorio que lo alimenta.
- **Inversión de dependencias:** el proyector depende del puerto `UserSummaryStore`, no de Prisma. En
  hexagonal y en Clean esto se cumple; en DDD el proyector sigue el mismo patrón.
- **DRY:** `processed_messages` se comparte entre todos los modelos de lectura; cada consumidor usa su propio
  nombre. Pero el mismo proyector y el mismo almacén se repiten en las tres arquitecturas, porque cada una
  tiene su propia capa. Si el proyecto crece en modelos de lectura, conviene extraerlos a una librería común.
