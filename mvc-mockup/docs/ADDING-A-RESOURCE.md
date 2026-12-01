# Añadir un recurso

Recorrido completo para añadir un recurso nuevo (aquí, **productos**) de la base de datos a la ruta HTTP.
Todo el código de esta guía se compiló y pasó `npm run verify` (lint, formato, tipos y 430 pruebas) dentro
de una copia del proyecto; la copia se descartó después.

Para generarlo sin escribirlo a mano, `start-stack add module products --field name --field priceCents:int`
hace el mismo trabajo y conecta el código en los marcadores. Esta guía explica qué hace cada pieza.

## 1. El modelo de datos

En `prisma/schema.prisma`, debajo del marcador `// start-stack:models`:

```prisma
model Product {
  id         Int      @id @default(autoincrement())
  publicId   String   @unique @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  name       String
  priceCents Int
  createdAt  DateTime @default(now())

  @@map("products")
}
```

Después, la migración: `npx prisma migrate dev --name add_products` (con la base de datos arriba).

## 2. El repositorio (`data/`)

El contrato que usan los servicios, en `src/data/repositories/product.repository.ts`:

```ts
import type { ListQuery } from "../../lib/pagination.ts";

/** Un producto tal como lo ve la aplicación: sin ids internos de la base de datos. */
export interface Product {
  publicId: string;
  name: string;
  priceCents: number;
  createdAt: Date;
}

export interface ProductRepository {
  add(product: Omit<Product, "createdAt"> & { createdAt?: Date }): Promise<Product>;
  /** Una página según la consulta ya validada y cuántos hay en total (sin paginar). */
  list(query: ListQuery): Promise<{ items: Product[]; total: number }>;
}
```

La implementación con Prisma, en `src/data/prisma-product.repository.ts`. Es el único archivo que conoce la
tabla `products`:

```ts
import type { Prisma, PrismaClient } from "../generated/prisma/client.ts";
import type { ListQuery } from "../lib/pagination.ts";
import type { Product, ProductRepository } from "./repositories/product.repository.ts";

/** Único sitio que conoce la tabla `products`. */
export class PrismaProductRepository implements ProductRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async add(product: Omit<Product, "createdAt"> & { createdAt?: Date }): Promise<Product> {
    const row = await this.prisma.product.create({
      data: { publicId: product.publicId, name: product.name, priceCents: product.priceCents },
    });
    return {
      publicId: row.publicId,
      name: row.name,
      priceCents: row.priceCents,
      createdAt: row.createdAt,
    };
  }

  async list(query: ListQuery): Promise<{ items: Product[]; total: number }> {
    const where = toWhere(query); // q con escapeLike y filtros: ver "Listado" más abajo
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        orderBy: [
          ...query.sort.map(({ field, direction }) => ({ [field]: direction })),
          { id: "asc" },
        ],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.product.count({ where }),
    ]);
    const items = rows.map((row) => ({
      publicId: row.publicId,
      name: row.name,
      priceCents: row.priceCents,
      createdAt: row.createdAt,
    }));
    return { items, total };
  }
}
```

## 3. El servicio (`services/`)

Aquí viven las reglas de negocio. Recibe el repositorio por parámetro y nunca importa Prisma. En
`src/services/products.service.ts`:

```ts
import { randomUUID } from "node:crypto";
import type { Product, ProductRepository } from "../data/repositories/product.repository.ts";
import { buildPage, type ListQuery, type Page } from "../lib/pagination.ts";

export interface CreateProductInput {
  name: string;
  priceCents: number;
}

/** Productos: reglas de negocio del catálogo. Aquí, el precio nunca es negativo. */
export function createProductsService(deps: { products: ProductRepository }) {
  return {
    async create(input: CreateProductInput): Promise<Product> {
      return deps.products.add({
        publicId: randomUUID(),
        name: input.name.trim(),
        priceCents: input.priceCents,
      });
    },
    async list(query: ListQuery): Promise<Page<Product>> {
      const { items, total } = await deps.products.list(query);
      return buildPage(items, query, total);
    },
  };
}

export type ProductsService = ReturnType<typeof createProductsService>;
```

## 4. Validación (`schemas/`)

`src/schemas/product.schemas.ts`. Un esquema zod por petición; `strict()` rechaza los campos que no conoces:

```ts
import { z } from "zod";
import type { ListSpec } from "../lib/http/list-query.ts";

export const createProductSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    priceCents: z.number().int().min(0).max(100_000_000),
  })
  .strict();
```

## 5. Permisos (`permissions/`)

`src/permissions/products.ts`. Cada módulo declara los suyos con la forma `recurso:acción`:

```ts
import { definePermissions } from "../lib/permissions/permission.ts";

export const PRODUCTS_PERMISSION = {
  read: "products:read",
  manage: "products:manage",
} as const;

export const PRODUCTS_PERMISSIONS = definePermissions("products", {
  [PRODUCTS_PERMISSION.read]: { es: "Ver productos", en: "View products" },
  [PRODUCTS_PERMISSION.manage]: { es: "Crear productos", en: "Create products" },
});
```

## 6. El controlador (`controllers/`)

Lee la petición, valida, llama al servicio y responde. No contiene reglas de negocio. En
`src/controllers/products.controller.ts`:

```ts
import type { RequestHandler } from "express";
import { parseListQuery } from "../lib/http/list-query.ts";
import { parseBody } from "../lib/http/validate.ts";
import type { ProductsService } from "../services/products.service.ts";
import { createProductSchema, productListSpec } from "../schemas/product.schemas.ts";

export interface ProductsControllerDeps {
  products: ProductsService;
}

export function createProductsController(deps: ProductsControllerDeps) {
  const list: RequestHandler = async (req, res) => {
    res.json(await deps.products.list(parseListQuery(req.query, productListSpec)));
  };

  const create: RequestHandler = async (req, res) => {
    const product = await deps.products.create(parseBody(createProductSchema, req.body));
    res.status(201).json({ product });
  };

  return { list, create };
}
```

## 7. La ruta (`routes/`)

Une la ruta, sus middlewares de autenticación y permiso, y el controlador. En
`src/routes/products.routes.ts`:

```ts
import { type RequestHandler, Router } from "express";
import {
  createProductsController,
  type ProductsControllerDeps,
} from "../controllers/products.controller.ts";
import type { PermissionGuard } from "../middlewares/require-permission.ts";
import { PRODUCTS_PERMISSION } from "../permissions/products.ts";

export interface ProductsRouterDeps extends ProductsControllerDeps {
  authenticate: RequestHandler;
  authorize: PermissionGuard;
}

export function createProductsRouter(deps: ProductsRouterDeps): Router {
  const router = Router();
  const controller = createProductsController(deps);
  router.get(
    "/products",
    [deps.authenticate, deps.authorize(PRODUCTS_PERMISSION.read)],
    controller.list,
  );
  router.post(
    "/products",
    [deps.authenticate, deps.authorize(PRODUCTS_PERMISSION.manage)],
    controller.create,
  );
  return router;
}
```

## 8. El cableado (`composition.ts`)

Solo aquí se conectan las piezas. Tres cambios, cada uno junto a su marcador:

```ts
// En imports
import { PrismaProductRepository } from "./data/prisma-product.repository.ts";
import { PRODUCTS_PERMISSIONS } from "./permissions/products.ts";
import { createProductsService } from "./services/products.service.ts";
import { createProductsRouter } from "./routes/products.routes.ts";

// En permissions: el catálogo de producción incluye los del módulo
const permissions = new PermissionRegistry([
  ...AUTH_PERMISSIONS,
  ...USERS_PERMISSIONS,
  ...PRODUCTS_PERMISSIONS,
]);

// En wiring y en routers
const productsService = createProductsService({ products: new PrismaProductRepository(prisma) });
// ...
routers: [
  // ...
  createProductsRouter({ products: productsService, authenticate, authorize }),
],
```

## 9. Pruebas

**Unitaria del servicio** (`tests/unit/services/`). Con un repositorio en memoria pasado por parámetro, sin
base de datos. Prueba la regla, no el HTTP.

**Contrato HTTP** (`tests/acceptance/products.test.ts`). Monta solo el router con `createApp` y prueba
403 sin permiso y 201 con él. Para esto hay que **construir el registro de permisos en la prueba**:

```ts
// Registro propio de la prueba: el compartido (testRegistry) no cambia, porque sus pruebas comparan el catálogo exacto.
const registry = new PermissionRegistry([
  ...AUTH_PERMISSIONS,
  ...USERS_PERMISSIONS,
  ...PRODUCTS_PERMISSIONS,
]);
```

> **Trampa conocida.** Si añades los permisos a `testRegistry()` de `tests/helpers/role-fakes.ts`, fallan
> las pruebas de `auth.test.ts` y `roles.test.ts`, que comparan el catálogo exacto. Y si no los añades a
> ningún registro, `createPermissionGuard` lanza al montar la ruta: es intencionado, para que el error
> aparezca al arrancar y no en la primera petición.

**Integración** (opcional, con Postgres real): el repositorio contra la tabla. Mira
`tests/integration/auth/prisma-role-repository.test.ts` como modelo.

## Listado

`GET /products` usa el contrato común de listados (`page`, `pageSize`, `sort`, `q`, `filter[...]` y la respuesta
`{ data, meta }`; ver [`list-contract.md`](./list-contract.md)). El recurso solo declara su **lista blanca**, junto al
esquema de entrada (`src/schemas/product.schemas.ts`):

```ts
export const productListSpec: ListSpec = {
  sortable: ["createdAt", "name", "priceCents"], // createdAt y todos los campos
  defaultSort: [{ field: "createdAt", direction: "asc" }],
  filters: { createdAt: { type: "date-range" } }, // más cada boolean y cada datetime del módulo
};
```

`add` la deriva de los campos: se ordena por `createdAt` y por cada campo; `q` busca en los campos `string` (y si no
hay ninguno, `searchable: false` y `q` es un 400); se filtra por `createdAt`, los `datetime` (rango) y los `boolean`.
Los `int` se ordenan pero no se filtran. Cualquier otra cosa es un 400. El repositorio traduce `q` con `escapeLike`
(los `%` y `_` son texto) y desempata siempre por `id`. El controlador solo hace `parseListQuery(req.query, productListSpec)`.

## 10. Comprobar

```bash
npm run verify        # lint, formato, tipos y todas las pruebas
```

Si la arquitectura se rompe (por ejemplo, un controlador que importa `PrismaProductRepository`), falla
`tests/unit/architecture/layers.test.ts` y dice qué import incumple qué regla.

---

## SOLID y DRY: qué cumple esta arquitectura y qué no

Sin mentir: las capas simples cumplen algunas de estas reglas y rompen otras. Las que rompe son el precio
de no tener puertos.

| Principio                       | Cumple      | Explicación                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **S** Responsabilidad única     | En parte    | Cada archivo tiene una capa y un recurso. Pero un servicio como `auth.service.ts` reúne registro, login, sesiones y super admin: es grande.                                                                                                                                                                                                   |
| **O** Abierto/cerrado           | No del todo | Añadir un proveedor de base de datos obliga a cambiar los servicios, porque dependen de los repositorios concretos. Añadir un recurso no toca nada existente, salvo el cableado.                                                                                                                                                              |
| **L** Sustitución de Liskov     | Sí          | Los fakes en memoria cumplen los mismos contratos que los repositorios de Prisma; las pruebas de integración lo comprueban.                                                                                                                                                                                                                   |
| **I** Segregación de interfaces | En parte    | Los contratos de repositorio son pequeños, pero no hay interfaces por caso de uso.                                                                                                                                                                                                                                                            |
| **D** Inversión de dependencias | **No**      | Es la ruptura deliberada. Los services son **inyectables** (reciben el repositorio por parámetro), pero **no invertidos**: dependen del tipo del repositorio Prisma concreto, no de una abstracción propia. Para cambiar de base de datos habría que reescribir `data/` y posiblemente algún service. La arquitectura hexagonal sí lo cumple. |
| **DRY** No repetir              | En parte    | Las validaciones y las respuestas de error están en un solo sitio (`schemas/`, `lib/http/`). Pero el mapeo entre el modelo de Prisma y el de la aplicación se escribe a mano en cada repositorio, y los tres métodos de paginación se repiten entre repositorios.                                                                             |

**Lo que se gana:** un flujo que cualquiera entiende a la primera, menos archivos por recurso, tiempos de
arranque y de prueba más cortos, y ninguna capa de abstracción que mantener.

**Lo que se pierde:** cambiar de base de datos o de proveedor es caro, y los servicios no se prueban sin
repositorios en memoria. Si el proyecto crece hacia ese punto, la salida es la hexagonal, no añadir
interfaces a esta.
