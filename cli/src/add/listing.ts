import { type Field, type ModuleSpec, type Names, TYPES } from "./spec.ts";

/**
 * Listado del módulo generado, con el contrato común (`docs/list-contract.md`). Las listas blancas se derivan
 * de los campos declarados:
 * - `sort`: `createdAt` y todos los campos (el modelo generado no tiene `updatedAt`).
 * - `q`: los campos `string`; sin ninguno, `searchable: false` y `q` es un 400.
 * - `filter`: `createdAt` y los `datetime` (rango) y los `boolean`. Los `int` y los `string` no se filtran.
 */

const stringFields = (spec: ModuleSpec): Field[] => spec.fields.filter((f) => f.type === "string");
const booleanFields = (spec: ModuleSpec): Field[] =>
  spec.fields.filter((f) => f.type === "boolean");
const dateFields = (spec: ModuleSpec): Field[] => spec.fields.filter((f) => f.type === "datetime");

/** Nombre de la constante con la lista blanca. */
export const listSpecName = (names: Names): string => `${names.entityCamel}ListSpec`;

/** Consulta por defecto para las pruebas: primera página, por `createdAt`. */
export const DEFAULT_QUERY_NAME = "DEFAULT_LIST_QUERY";

export function listSpecLines(spec: ModuleSpec, names: Names): string[] {
  const filters = [
    `    createdAt: { type: "date-range" },`,
    ...dateFields(spec).map((f) => `    ${f.name}: { type: "date-range" },`),
    ...booleanFields(spec).map((f) => `    ${f.name}: { type: "boolean" },`),
  ];
  return [
    `/**`,
    ` * Lo que \`GET /${names.path}\` permite ordenar y filtrar, derivado de los campos del módulo. Todo lo demás es`,
    ` * un 400. \`q\` busca en los campos de texto${stringFields(spec).length === 0 ? " (no hay ninguno: q no se acepta)" : ""}.`,
    ` */`,
    `export const ${listSpecName(names)}: ListSpec = {`,
    `  sortable: [${["createdAt", ...spec.fields.map((f) => f.name)].map((n) => `"${n}"`).join(", ")}],`,
    `  defaultSort: [{ field: "createdAt", direction: "asc" }],`,
    ...(stringFields(spec).length === 0 ? [`  searchable: false,`] : []),
    `  filters: {`,
    ...filters,
    `  },`,
    `};`,
    ``,
  ];
}

/** `list(query)` de Prisma, más sus funciones auxiliares (van después de la clase). */
export function prismaListLines(
  spec: ModuleSpec,
  names: Names,
  style: "class" | "plain" = "class",
): { method: string[]; helpers: string[] } {
  const E = names.EntityPascal;
  const e = names.entityCamel;
  const texts = stringFields(spec);
  const dates = ["createdAt", ...dateFields(spec).map((f) => f.name)];
  return {
    method: [
      `  async list(query: ListQuery): Promise<{ items: ${E}[]; total: number }> {`,
      `    const where = toWhere(query);`,
      `    const [rows, total] = await this.prisma.$transaction([`,
      `      this.prisma.${e}.findMany({`,
      `        where,`,
      `        orderBy: [...query.sort.map(({ field, direction }) => ({ [field]: direction })), { id: "asc" }],`,
      `        skip: (query.page - 1) * query.pageSize,`,
      `        take: query.pageSize,`,
      `      }),`,
      `      this.prisma.${e}.count({ where }),`,
      `    ]);`,
      ...(style === "class"
        ? [
            `    const items = rows.map((row) =>`,
            `      ${E}.restore({`,
            `        publicId: row.publicId,`,
            ...spec.fields.map((field) => `        ${field.name}: row.${field.name},`),
            `        createdAt: row.createdAt,`,
            `      }),`,
            `    );`,
          ]
        : [
            `    const items = rows.map((row) => ({`,
            `      publicId: row.publicId,`,
            ...spec.fields.map((field) => `      ${field.name}: row.${field.name},`),
            `      createdAt: row.createdAt,`,
            `    }));`,
          ]),
      `    return { items, total };`,
      `  }`,
    ],
    helpers: [
      ``,
      `/** Traduce la búsqueda y los filtros del listado a un \`where\` de Prisma. */`,
      `function toWhere(query: ListQuery): Prisma.${E}WhereInput {`,
      `  const conditions: Prisma.${E}WhereInput[] = [];`,
      ...(texts.length > 0
        ? [
            `  if (query.q) {`,
            `    // escapeLike: \`%\` y \`_\` se buscan como texto, no como comodines.`,
            `    const contains = { contains: escapeLike(query.q), mode: "insensitive" } as const;`,
            `    conditions.push({ OR: [${texts.map((f) => `{ ${f.name}: contains }`).join(", ")}] });`,
            `  }`,
          ]
        : []),
      ...booleanFields(spec).flatMap((f) => [
        `  const ${f.name}Filter = query.filters.${f.name};`,
        `  if (typeof ${f.name}Filter === "boolean") conditions.push({ ${f.name}: ${f.name}Filter });`,
      ]),
      ...dates.flatMap((name) => [
        `  const ${name}Range = query.filters.${name};`,
        `  if (typeof ${name}Range === "object") {`,
        `    conditions.push({`,
        `      ${name}: {`,
        `        ...(${name}Range.from ? { gte: ${name}Range.from } : {}),`,
        `        ...(${name}Range.to ? { lte: ${name}Range.to } : {}),`,
        `      },`,
        `    });`,
        `  }`,
      ]),
      `  return conditions.length > 0 ? { AND: conditions } : {};`,
      `}`,
    ],
  };
}

/** `list(query)` del repositorio en memoria: hace lo mismo que el real, para que la aplicación no note la diferencia. */
export function fakeListLines(spec: ModuleSpec, names: Names): string[] {
  const E = names.EntityPascal;
  const texts = stringFields(spec);
  const dates = ["createdAt", ...dateFields(spec).map((f) => f.name)];
  return [
    `  async list(query: ListQuery): Promise<{ items: ${E}[]; total: number }> {`,
    `    let rows = [...this.items];`,
    ...(texts.length > 0
      ? [
          `    if (query.q) {`,
          `      const q = query.q.toLowerCase();`,
          `      rows = rows.filter((row) =>`,
          `        [${texts.map((f) => `row.${f.name}`).join(", ")}].some((text) => text.toLowerCase().includes(q)),`,
          `      );`,
          `    }`,
        ]
      : []),
    ...booleanFields(spec).flatMap((f) => [
      `    const ${f.name}Filter = query.filters.${f.name};`,
      `    if (typeof ${f.name}Filter === "boolean") rows = rows.filter((row) => row.${f.name} === ${f.name}Filter);`,
    ]),
    ...dates.flatMap((name) => [
      `    const ${name}Range = query.filters.${name};`,
      `    if (typeof ${name}Range === "object") {`,
      `      rows = rows.filter(`,
      `        (row) =>`,
      `          (!${name}Range.from || row.${name} >= ${name}Range.from) &&`,
      `          (!${name}Range.to || row.${name} <= ${name}Range.to),`,
      `      );`,
      `    }`,
    ]),
    `    const key = (row: ${E}, field: string): number | string => {`,
    `      const value: unknown = Reflect.get(row, field);`,
    `      if (value instanceof Date) return value.getTime();`,
    `      return typeof value === "boolean" ? Number(value) : (value as number | string);`,
    `    };`,
    `    rows.sort((a, b) => {`,
    `      for (const { field, direction } of query.sort) {`,
    `        const x = key(a, field);`,
    `        const y = key(b, field);`,
    `        if (x !== y) return (x < y ? -1 : 1) * (direction === "asc" ? 1 : -1);`,
    `      }`,
    `      return 0;`,
    `    });`,
    `    const start = (query.page - 1) * query.pageSize;`,
    `    return { items: rows.slice(start, start + query.pageSize), total: rows.length };`,
    `  }`,
  ];
}

export function defaultQueryLines(): string[] {
  return [
    `/** Primera página, por \`createdAt\`: la consulta por defecto de las pruebas. */`,
    `export const ${DEFAULT_QUERY_NAME}: ListQuery = {`,
    `  page: 1,`,
    `  pageSize: 20,`,
    `  sort: [{ field: "createdAt", direction: "asc" }],`,
    `  q: undefined,`,
    `  filters: {},`,
    `};`,
    ``,
  ];
}

/** Dos valores del primer campo, uno menor y otro mayor, para probar el orden. */
const VARIANTS: Record<Field["type"], [string, string]> = {
  string: ['"Alpha"', '"Beta"'],
  int: ["1", "2"],
  boolean: ["false", "true"],
  datetime: ['"2026-01-10T10:00:00.000Z"', '"2026-02-10T10:00:00.000Z"'],
};

/** Los dos objetos de ejemplo (`low` y `high`) variando solo el primer campo, y datos para las pruebas. */
export function listFixtures(spec: ModuleSpec) {
  const first = spec.fields[0] as Field;
  const [lowValue, highValue] = VARIANTS[first.type];
  const object = (value: string, domain = false) =>
    `{ ${spec.fields
      .map((f) => {
        const literal = f === first ? value : TYPES[f.type].sample;
        return `${f.name}: ${domain && f.type === "datetime" ? `new Date(${literal})` : literal}`;
      })
      .join(", ")} }`;
  const text = stringFields(spec)[0];
  const flag = booleanFields(spec)[0];
  return {
    first,
    low: object(lowValue),
    high: object(highValue),
    lowDomain: object(lowValue, true),
    highDomain: object(highValue, true),
    lowValue,
    highValue,
    /** Búsqueda con otras mayúsculas y cuántas filas encuentra (de las dos creadas). */
    search: text
      ? text === first
        ? { term: "ALPHA", hits: 1 }
        : { term: TYPES.string.sample.slice(1, -1).toUpperCase(), hits: 2 }
      : undefined,
    flag: flag
      ? {
          name: flag.name,
          trueHits: flag === first ? 1 : 2,
          falseHits: flag === first ? 1 : 0,
        }
      : undefined,
    searchable: text !== undefined,
  };
}

/** Pruebas de aceptación del listado (se añaden dentro del `describe` de la ruta). */
export function listAcceptanceTests(spec: ModuleSpec, names: Names): string[] {
  const path = `/${names.path}`;
  const f = listFixtures(spec);
  const post = (body: string) =>
    `await request(app).post("${path}").set("Authorization", admin).send(${body});`;
  const get = (query: string) =>
    `request(app).get(${JSON.stringify(path + query)}).set("Authorization", admin)`;
  const setup = [
    `    const { app, userWith } = await build();`,
    `    const admin = await userWith("admin@example.com", ["${names.module}:manage", "${names.module}:read"]);`,
    `    ${post(f.high)}`,
    `    ${post(f.low)}`,
  ];
  return [
    ``,
    `  it("pagina con el sobre { data, meta } y una página más allá del final es válida", async () => {`,
    ...setup,
    ``,
    `    const second = await ${get("?pageSize=1&page=2")};`,
    `    const beyond = await ${get("?pageSize=1&page=9")};`,
    ``,
    `    expect(second.status).toBe(200);`,
    `    expect(second.body.data).toHaveLength(1);`,
    `    expect(second.body.meta).toEqual({ page: 2, pageSize: 1, total: 2, totalPages: 2 });`,
    `    expect(beyond.body).toEqual({ data: [], meta: { page: 9, pageSize: 1, total: 2, totalPages: 2 } });`,
    `  });`,
    ``,
    `  it("ordena por un campo declarado", async () => {`,
    ...setup,
    ``,
    `    const desc = await ${get(`?sort=${f.first.name}:desc`)};`,
    `    const asc = await ${get(`?sort=${f.first.name}:asc`)};`,
    ``,
    `    expect(desc.body.data.map((item: Record<string, unknown>) => item.${f.first.name})).toEqual([${f.highValue}, ${f.lowValue}]);`,
    `    expect(asc.body.data.map((item: Record<string, unknown>) => item.${f.first.name})).toEqual([${f.lowValue}, ${f.highValue}]);`,
    `  });`,
    ``,
    ...(f.search
      ? [
          `  it("q busca sin distinguir mayúsculas en los campos de texto", async () => {`,
          ...setup,
          ``,
          `    const found = await ${get(`?q=${f.search.term}`)};`,
          `    const none = await ${get("?q=zzzz-no-existe")};`,
          `    const wildcard = await ${get("?q=%25")};`,
          ``,
          `    expect(found.body.meta.total).toBe(${f.search.hits});`,
          `    expect(none.body.meta.total).toBe(0);`,
          `    expect(wildcard.body.meta.total).toBe(0);`,
          `  });`,
          ``,
        ]
      : []),
    ...(f.flag
      ? [
          `  it("filtra por el campo booleano ${f.flag.name}", async () => {`,
          ...setup,
          ``,
          `    const yes = await ${get(`?filter[${f.flag.name}]=true`)};`,
          `    const no = await ${get(`?filter[${f.flag.name}]=false`)};`,
          ``,
          `    expect([yes.body.meta.total, no.body.meta.total]).toEqual([${f.flag.trueHits}, ${f.flag.falseHits}]);`,
          `  });`,
          ``,
        ]
      : []),
    `  it("filtra por rango de createdAt", async () => {`,
    ...setup,
    ``,
    `    const all = await ${get("?filter[createdAt][from]=2000-01-01")};`,
    `    const future = await ${get("?filter[createdAt][from]=2999-01-01")};`,
    ``,
    `    expect([all.body.meta.total, future.body.meta.total]).toEqual([2, 0]);`,
    `  });`,
    ``,
    `  it("rechaza con 400 lo que no está en la lista blanca", async () => {`,
    `    const { app, userWith } = await build();`,
    `    const admin = await userWith("admin@example.com", ["${names.module}:read"]);`,
    `    const rejected = [`,
    `      "?search=x",`,
    `      "?sort=publicId:asc",`,
    `      "?sort=updatedAt:asc",`,
    `      "?filter[nope]=1",`,
    `      "?page=0",`,
    ...(f.searchable ? [] : [`      "?q=x",`]),
    `    ];`,
    ``,
    `    for (const query of rejected) {`,
    `      const res = await request(app).get(\`${path}\${query}\`).set("Authorization", admin);`,
    `      expect([query, res.status, res.body.code]).toEqual([query, 400, "VALIDATION_ERROR"]);`,
    `    }`,
    `  });`,
  ];
}

/** Pruebas de integración del listado con Postgres real (dentro del `describe`). */
export function listIntegrationTests(
  spec: ModuleSpec,
  names: Names,
  make: (domainObject: string, wireObject: string, date: "T0" | "T1") => string,
): string[] {
  const f = listFixtures(spec);
  const low = (date: "T0" | "T1") => make(f.lowDomain, f.low, date);
  const high = (date: "T0" | "T1") => make(f.highDomain, f.high, date);
  const query = (overrides: string) => `{ ...${DEFAULT_QUERY_NAME}, ${overrides} }`;
  const ids = (expr: string) => `${expr}.items.map((item) => item.publicId)`;
  return [
    ``,
    `  it("ordena por un campo declarado, pagina con el total y desempata de forma estable", async () => {`,
    `    const low = ${low("T0")};`,
    `    const high = ${high("T1")};`,
    `    await repository.add(low);`,
    `    await repository.add(high);`,
    ``,
    `    const desc = await repository.list(${query(`sort: [{ field: "${f.first.name}", direction: "desc" }]`)});`,
    `    const second = await repository.list(${query("page: 2, pageSize: 1")});`,
    ``,
    `    expect(${ids("desc")}).toEqual([high.publicId, low.publicId]);`,
    `    expect([second.total, ${ids("second")}]).toEqual([2, [high.publicId]]);`,
    `  });`,
    ...(f.search
      ? [
          ``,
          `  it("q no distingue mayúsculas y trata % y _ como texto, no como comodines", async () => {`,
          `    await repository.add(${low("T0")});`,
          `    await repository.add(${high("T1")});`,
          ``,
          `    expect((await repository.list(${query(`q: "${f.search.term}"`)})).total).toBe(${f.search.hits});`,
          `    expect((await repository.list(${query(`q: "%"`)})).total).toBe(0);`,
          `    expect((await repository.list(${query(`q: "_"`)})).total).toBe(0);`,
          `  });`,
        ]
      : []),
    ...(f.flag
      ? [
          ``,
          `  it("filtra por el campo booleano ${f.flag.name}", async () => {`,
          `    await repository.add(${low("T0")});`,
          `    await repository.add(${high("T1")});`,
          ``,
          `    const yes = await repository.list(${query(`filters: { ${f.flag.name}: true }`)});`,
          `    const no = await repository.list(${query(`filters: { ${f.flag.name}: false }`)});`,
          ``,
          `    expect([yes.total, no.total]).toEqual([${f.flag.trueHits}, ${f.flag.falseHits}]);`,
          `  });`,
        ]
      : []),
    ``,
    `  it("filtra por rango de createdAt", async () => {`,
    `    await repository.add(${low("T0")});`,
    `    await repository.add(${high("T1")});`,
    ``,
    `    const fromT1 = await repository.list(${query("filters: { createdAt: { from: T1 } }")});`,
    `    const untilT0 = await repository.list(${query("filters: { createdAt: { to: T0 } }")});`,
    ``,
    `    expect([fromT1.total, untilT0.total]).toEqual([1, 1]);`,
    `  });`,
  ];
}
