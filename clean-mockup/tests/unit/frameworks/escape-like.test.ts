import { describe, expect, it } from "vitest";
import { escapeLike } from "../../../src/frameworks/database/escape-like.ts";

describe("escapeLike", () => {
  it("escapa los comodines de LIKE y la barra", () => {
    expect(escapeLike("100%_real\\")).toBe("100\\%\\_real\\\\");
  });

  it("deja el resto del texto igual", () => {
    expect(escapeLike("ana gómez@example.com")).toBe("ana gómez@example.com");
  });
});
