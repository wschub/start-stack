import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { i18n } from "@/i18n";

vi.mock("@/features/auth/create-auth-provider", () => ({
  createAuthProvider: () => {
    throw new Error("sin sus variables, el proveedor no se puede crear");
  },
  missingSettings: () => ["VITE_UNA", "VITE_OTRA"],
}));

beforeEach(async () => {
  await i18n.changeLanguage("es");
});

describe("faltan variables del proveedor de identidad", () => {
  it("una pantalla las nombra, sin intentar crear el proveedor", async () => {
    render(<App />);

    expect(await screen.findByRole("alert")).toHaveTextContent("VITE_UNA");
    expect(screen.getByRole("alert")).toHaveTextContent("VITE_OTRA");
    expect(screen.getByRole("alert")).toHaveTextContent(".env");
  });
});
