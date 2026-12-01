import { describe, expect, it } from "vitest";
import { apiUrl } from "@/config";

describe("apiUrl", () => {
  it("usa el backend en local si no hay VITE_API_URL", () => {
    expect(apiUrl(undefined)).toBe("http://localhost:3000");
    expect(apiUrl("  ")).toBe("http://localhost:3000");
  });

  it("quita las barras finales", () => {
    expect(apiUrl("https://api.example.com/")).toBe("https://api.example.com");
  });
});
