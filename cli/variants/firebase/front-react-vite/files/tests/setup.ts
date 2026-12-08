import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, vi } from "vitest";
import { backend } from "./msw/backend";
import { productsHandlers, productsState } from "./msw/products";

// jsdom no trae matchMedia (lo usan next-themes y el menú lateral) ni ResizeObserver (Radix).
Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }),
});
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);
Element.prototype.scrollIntoView = () => {};
Element.prototype.hasPointerCapture = () => false;
Element.prototype.releasePointerCapture = () => {};

// Las pantallas se prueban contra la API simulada, que habla JWT: aquí ese adaptador hace de doble. El de
// Firebase tiene sus pruebas en tests/firebase, con un SDK simulado.
vi.mock("@/features/auth/create-auth-provider", async () => {
  const { createJwtAuthProvider } = await import("@/features/auth/adapters/jwt-auth-provider");
  return { createAuthProvider: createJwtAuthProvider, missingSettings: () => [] };
});

// La API simulada (MSW): una petición sin handler es un error de la prueba, no una llamada real.
export const server = setupServer(...backend.handlers, ...productsHandlers);
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterAll(() => server.close());

afterEach(() => {
  cleanup();
  server.resetHandlers();
  backend.reset();
  productsState.reset();
  localStorage.clear();
  document.documentElement.className = "";
});
