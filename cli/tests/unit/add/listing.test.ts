import { describe, expect, it } from "vitest";
import { renderClean } from "../../../src/add/render-clean.ts";
import { renderDdd } from "../../../src/add/render-ddd.ts";
import { renderHexagonal } from "../../../src/add/render-hexagonal.ts";
import { renderMvc } from "../../../src/add/render-mvc.ts";
import { buildSpec } from "../../../src/add/spec.ts";

/** El archivo con la lista blanca (`<entidad>ListSpec`) de lo que genera cada arquitectura. */
function listSpecOf(render: ReturnType<typeof renderHexagonal>): string {
  const [, text] = [...render.files].find(([, content]) => content.includes("ListSpec = {")) ?? [];
  if (text === undefined) throw new Error("no hay lista blanca");
  const start = text.indexOf("ListSpec = {");
  return text.slice(start, text.indexOf("\n};", start) + 3);
}

const renderers = { renderHexagonal, renderDdd, renderClean, renderMvc };

describe.each(Object.entries(renderers))(
  "lista blanca del listado generado: %s",
  (_name, render) => {
    const spec = buildSpec({
      module: "orders",
      fields: ["title:string", "priceCents:int", "paid:boolean", "shippedAt:datetime"],
    });

    it("ordena por createdAt y por todos los campos declarados; por defecto, createdAt:asc", () => {
      const text = listSpecOf(render(spec));

      expect(text).toContain('sortable: ["createdAt", "title", "priceCents", "paid", "shippedAt"]');
      expect(text).toContain('defaultSort: [{ field: "createdAt", direction: "asc" }]');
      expect(text).not.toContain("updatedAt");
    });

    it("filtra createdAt y los datetime (rango) y los boolean; los int y los string no se filtran", () => {
      const text = listSpecOf(render(spec));

      expect(text).toContain('createdAt: { type: "date-range" }');
      expect(text).toContain('shippedAt: { type: "date-range" }');
      expect(text).toContain('paid: { type: "boolean" }');
      expect(text).not.toMatch(/priceCents: \{ type/);
      expect(text).not.toMatch(/title: \{ type/);
      expect(text).not.toContain("searchable");
    });

    it("sin campos string, q no se acepta (searchable: false) y no se genera búsqueda", () => {
      const noText = buildSpec({ module: "counters", fields: ["total:int", "active:boolean"] });
      const rendered = render(noText);

      expect(listSpecOf(rendered)).toContain("searchable: false");
      const repository = [...rendered.files].find(([path]) =>
        /prisma-counters\.repository\.ts$/.test(path),
      );
      expect(repository?.[1]).not.toContain("escapeLike");
    });

    it("con campos string, el repositorio busca con escapeLike y la lista responde { data, meta }", () => {
      const rendered = render(spec);
      const all = [...rendered.files.values()].join("\n");

      expect(all).toContain("escapeLike(query.q)");
      expect(all).toContain("buildPage(");
      expect(all).not.toMatch(/list\.body\.orders|\{ orders: \[/);
    });
  },
);
