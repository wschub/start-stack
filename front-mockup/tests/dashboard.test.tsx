import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { i18n } from "@/i18n";
import { ADMIN, backend, SUPPORT } from "./msw/backend";
import { renderApp } from "./test-utils";

beforeEach(async () => {
  await i18n.changeLanguage("es");
});

/** La tarjeta de un KPI por su título (el texto «Roles» también está en el menú). */
function kpi(label: string): HTMLElement {
  const card = screen.getAllByTestId("kpi").find((el) => within(el).queryByText(label));
  if (!card) throw new Error(`No hay KPI «${label}»`);
  return card;
}

describe("dashboard", () => {
  it("los KPIs salen de meta.total: usuarios totales, activos, inactivos y roles", async () => {
    // Con sesión y token reales, como al entrar por el login.
    renderApp("/", { signedInAs: ADMIN });

    expect(await within(await findKpi("Usuarios totales")).findByText("7")).toBeInTheDocument();
    expect(await within(kpi("Usuarios activos")).findByText("5")).toBeInTheDocument();
    expect(await within(kpi("Usuarios inactivos")).findByText("2")).toBeInTheDocument();
    expect(await within(kpi("Roles")).findByText("3")).toBeInTheDocument();
  });

  it("pide solo una fila por KPI (pageSize=1) y filtra por estado con filter[status]", async () => {
    renderApp("/", { signedInAs: ADMIN });
    await within(await findKpi("Roles")).findByText("3");

    const searches = backend.state.requests
      .filter((r) => r.method === "GET" && r.path !== "/auth/me")
      .map((r) => `${r.path}${decodeURIComponent(r.search)}`);
    expect(searches.sort()).toEqual([
      "/roles?page=1&pageSize=1",
      "/users?page=1&pageSize=1",
      "/users?page=1&pageSize=1&filter[status]=ACTIVE",
      "/users?page=1&pageSize=1&filter[status]=INACTIVE",
    ]);
  });

  it("sin roles:read no muestra el KPI de roles ni lo pide", async () => {
    renderApp("/", { signedInAs: SUPPORT });

    await within(await findKpi("Usuarios totales")).findByText("7");
    expect(screen.getAllByTestId("kpi")).toHaveLength(3);
    expect(() => kpi("Roles")).toThrow();
    expect(backend.state.requests.some((r) => r.path === "/roles")).toBe(false);
  });
});

async function findKpi(label: string) {
  await waitFor(() => kpi(label));
  return kpi(label);
}
