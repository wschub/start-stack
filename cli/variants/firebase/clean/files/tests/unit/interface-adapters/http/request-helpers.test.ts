import { describe, expect, it } from "vitest";
import { currentUser } from "../../../../src/interface-adapters/http/current-user.ts";
import { accepted, created, noContent, ok } from "../../../../src/interface-adapters/http/http.ts";
import { ANA, httpRequest } from "../../../helpers/http-request.ts";

describe("respuestas", () => {
  it("cada atajo fija su estado HTTP", () => {
    expect(ok({ a: 1 })).toEqual({ status: 200, body: { a: 1 } });
    expect(created({ a: 1 })).toEqual({ status: 201, body: { a: 1 } });
    expect(accepted()).toEqual({ status: 202 });
    expect(noContent()).toEqual({ status: 204 });
  });
});

describe("currentUser", () => {
  it("devuelve a quien hace la petición", () => {
    expect(currentUser(httpRequest({ user: ANA }))).toBe(ANA);
  });

  it("falla si la ruta no pasó por la autenticación", () => {
    expect(() => currentUser(httpRequest())).toThrow(
      expect.objectContaining({ kind: "unauthenticated" }),
    );
  });
});
