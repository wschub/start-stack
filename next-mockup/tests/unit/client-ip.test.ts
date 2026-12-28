import { describe, expect, it } from "vitest";
import { clientIp } from "@/server/client-ip";

const from = (value: string | undefined, hops: number) =>
  clientIp(new Headers(value === undefined ? {} : { "x-forwarded-for": value }), hops);

describe("clientIp", () => {
  it("con 0 saltos no hay IP, diga lo que diga la cabecera", () => {
    expect(from("203.0.113.5", 0)).toBeUndefined();
  });

  it("cuenta desde la derecha: lo que inventa el cliente queda a la izquierda", () => {
    expect(from("203.0.113.5", 1)).toBe("203.0.113.5");
    expect(from("6.6.6.6, 203.0.113.5", 1)).toBe("203.0.113.5");
    expect(from("6.6.6.6, 203.0.113.5, 10.0.0.1", 2)).toBe("203.0.113.5");
    expect(from("6.6.6.6,2001:db8::5", 1)).toBe("2001:db8::5");
  });

  it.each([
    ["sin cabecera", undefined, 1],
    ["vacía", "", 1],
    ["menos direcciones que saltos", "203.0.113.5", 2],
    ["con puerto", "203.0.113.5:4000", 1],
    ["texto", "6.6.6.6, unknown", 1],
    ["inyección", "6.6.6.6, 1.1.1.1 x-otra: 1", 1],
  ])("%s: ninguna, en vez de una dudosa", (_name, value, hops) => {
    expect(from(value, hops)).toBeUndefined();
  });
});
