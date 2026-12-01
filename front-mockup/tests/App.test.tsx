import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";
import { apiUrl } from "../src/config";

describe("apiUrl", () => {
  it("usa el backend en local si no hay VITE_API_URL", () => {
    expect(apiUrl(undefined)).toBe("http://localhost:3000");
    expect(apiUrl("  ")).toBe("http://localhost:3000");
  });

  it("quita las barras finales", () => {
    expect(apiUrl("https://api.example.com/")).toBe("https://api.example.com");
  });
});

describe("App", () => {
  it("muestra el título y la URL de la API", () => {
    render(<App />);

    expect(screen.getByRole("heading", { name: "front-mockup" })).toBeInTheDocument();
    expect(screen.getByText("http://localhost:3000")).toBeInTheDocument();
  });
});
