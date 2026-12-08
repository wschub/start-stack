import { describe, expect, it, vi } from "vitest";

// El archivo de arranque sustituye la fábrica por la de las pruebas de pantallas: aquí se quiere la de verdad.
const factory = () =>
  vi.importActual<typeof import("@/features/auth/create-auth-provider")>(
    "@/features/auth/create-auth-provider",
  );

const complete = {
  VITE_FIREBASE_API_KEY: "clave",
  VITE_FIREBASE_AUTH_DOMAIN: "demo.firebaseapp.com",
  VITE_FIREBASE_PROJECT_ID: "demo",
};

describe("variables de Firebase", () => {
  it("nombra las que faltan o están en blanco", async () => {
    const { missingSettings } = await factory();

    expect(missingSettings({ ...complete, VITE_FIREBASE_API_KEY: " " })).toEqual([
      "VITE_FIREBASE_API_KEY",
    ]);
    expect(missingSettings({})).toEqual(Object.keys(complete));
    expect(missingSettings(complete)).toEqual([]);
  });
});
