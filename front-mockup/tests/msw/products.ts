/** Un recurso de ejemplo (productos) para probar los componentes genéricos sin depender de usuarios. */
import { http, HttpResponse } from "msw";
import { API } from "./backend";
import { runList, type ListSpec } from "./list-engine";

export interface Product extends Record<string, unknown> {
  id: string;
  name: string;
  category: "A" | "B" | "C";
  price: number;
  inStock: boolean;
  createdAt: string;
}

const seed = (): Product[] =>
  Array.from({ length: 45 }, (_, index) => {
    const n = index + 1;
    return {
      id: `p${String(n).padStart(2, "0")}`,
      name: `Producto ${String(n).padStart(2, "0")}`,
      category: (["A", "B", "C"] as const)[index % 3] ?? "A",
      price: n * 10,
      inStock: n % 2 === 0,
      createdAt: `2026-01-${String((index % 28) + 1).padStart(2, "0")}T10:00:00.000Z`,
    };
  });

export const productsSpec: ListSpec<Product> = {
  sort: ["name", "price", "createdAt", "category"],
  search: ["name"],
  filters: {
    category: { kind: "enum", field: "category", values: ["A", "B", "C"] },
    inStock: { kind: "boolean", field: "inStock" },
    createdAt: { kind: "date-range", field: "createdAt" },
  },
  id: "id",
};

export const productsState = {
  items: seed(),
  /** Cada GET /products recibido, con su query. */
  requests: [] as string[],
  /** Estado HTTP con el que fallarán las próximas `failTimes` peticiones de lista. */
  failNext: null as number | null,
  failTimes: 1,
  /** Errores de validación que devolverá el próximo POST/PATCH (una vez). */
  rejectWrite: null as { field: string; code: string }[] | null,
  reset() {
    this.items = seed();
    this.requests = [];
    this.failNext = null;
    this.failTimes = 1;
    this.rejectWrite = null;
  },
};

const problem = (status: number, errors?: { field: string; code: string }[]) =>
  HttpResponse.json(
    {
      type: "about:blank",
      title: "Error",
      status,
      code: status === 400 ? "VALIDATION_ERROR" : "INTERNAL_ERROR",
      detail: "x",
      ...(errors ? { errors } : {}),
    },
    { status, headers: { "Content-Type": "application/problem+json" } },
  );

export const productsHandlers = [
  http.get(`${API}/products`, ({ request }) => {
    const url = new URL(request.url);
    productsState.requests.push(url.search);
    if (productsState.failNext) {
      const status = productsState.failNext;
      if (--productsState.failTimes <= 0) productsState.failNext = null;
      return problem(status);
    }
    return runList(productsState.items, url, productsSpec);
  }),

  http.post(`${API}/products`, async ({ request }) => {
    const body = (await request.json()) as { name: string; price: number };
    if (productsState.rejectWrite) {
      const errors = productsState.rejectWrite;
      productsState.rejectWrite = null;
      return problem(400, errors);
    }
    const product: Product = {
      id: `p${productsState.items.length + 1}`,
      name: body.name,
      category: "A",
      price: body.price,
      inStock: true,
      createdAt: new Date().toISOString(),
    };
    productsState.items.push(product);
    return HttpResponse.json({ product }, { status: 201 });
  }),

  http.patch(`${API}/products/:id`, async ({ request, params }) => {
    const body = (await request.json()) as Partial<Product>;
    if (productsState.rejectWrite) {
      const errors = productsState.rejectWrite;
      productsState.rejectWrite = null;
      return problem(400, errors);
    }
    const product = productsState.items.find((item) => item.id === params.id);
    if (!product) return problem(404);
    Object.assign(product, body);
    return HttpResponse.json({ product });
  }),
];
