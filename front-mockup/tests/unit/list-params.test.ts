import { describe, expect, it } from "vitest";
import { serializeListParams, type ListParams } from "@/lib/api/list-params";

const query = (params?: ListParams) => decodeURIComponent(serializeListParams(params).toString());

describe("serializeListParams (docs/list-contract.md)", () => {
  it("sin parámetros no envía nada: la API aplica sus valores por defecto", () => {
    expect(query()).toBe("");
    expect(query({})).toBe("");
  });

  it("page y pageSize", () => {
    expect(query({ page: 2, pageSize: 50 })).toBe("page=2&pageSize=50");
  });

  it("sort con coma, y sin dirección vale asc (se envía solo el campo)", () => {
    expect(
      query({
        sort: [
          { field: "createdAt", direction: "desc" },
          { field: "email", direction: "asc" },
          { field: "status" },
        ],
      }),
    ).toBe("sort=createdAt:desc,email:asc,status");
  });

  it("q recortado, y un q vacío se omite", () => {
    expect(query({ q: "  ana " })).toBe("q=ana");
    expect(query({ q: "   " })).toBe("");
  });

  it("filtros planos con corchetes: enum, texto y booleano", () => {
    expect(query({ filter: { status: "ACTIVE", role: "Soporte", isSystem: false } })).toBe(
      "filter[status]=ACTIVE&filter[role]=Soporte&filter[isSystem]=false",
    );
  });

  it("rango de fechas: filter[campo][from] y [to], cada uno solo si existe", () => {
    expect(query({ filter: { createdAt: { from: "2026-01-01", to: "2026-01-31" } } })).toBe(
      "filter[createdAt][from]=2026-01-01&filter[createdAt][to]=2026-01-31",
    );
    expect(query({ filter: { createdAt: { from: "2026-01-01" } } })).toBe(
      "filter[createdAt][from]=2026-01-01",
    );
  });

  it("omite los filtros sin valor", () => {
    expect(query({ filter: { status: undefined, role: "" } })).toBe("");
  });

  it("escapa lo que no es seguro en una URL (el contrato lee los corchetes como claves planas)", () => {
    const encoded = serializeListParams({
      q: "a&b=c",
      filter: { role: "Ventas y más" },
    }).toString();
    expect(encoded).toContain("q=a%26b%3Dc");
    expect(new URLSearchParams(encoded).get("filter[role]")).toBe("Ventas y más");
  });

  it("la combinación completa del contrato", () => {
    expect(
      query({
        page: 1,
        pageSize: 20,
        sort: [{ field: "createdAt", direction: "desc" }],
        q: "ana",
        filter: { status: "ACTIVE", createdAt: { from: "2026-01-01" } },
      }),
    ).toBe(
      "page=1&pageSize=20&sort=createdAt:desc&q=ana&filter[status]=ACTIVE&filter[createdAt][from]=2026-01-01",
    );
  });
});
