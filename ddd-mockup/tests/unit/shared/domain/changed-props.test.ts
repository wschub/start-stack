import { describe, expect, it } from "vitest";
import { changedProps } from "../../../../src/shared/domain/changed-props.ts";

describe("changedProps", () => {
  const before = {
    name: "Ana",
    phone: null as string | null,
    at: new Date(1000),
    permissions: ["a", "b"],
  };

  it("sin cambios, nada; una fecha o una lista iguales no cuentan aunque sean otro objeto", () => {
    expect(changedProps(before, { ...before })).toEqual({});
    expect(
      changedProps(before, { ...before, at: new Date(1000), permissions: ["a", "b"] }),
    ).toEqual({});
  });

  it("devuelve solo lo distinto, también lo que pasa a null", () => {
    expect(changedProps(before, { ...before, name: "Eva" })).toEqual({ name: "Eva" });
    expect(changedProps({ ...before, phone: "+34600" }, before)).toEqual({ phone: null });
    expect(changedProps(before, { ...before, at: new Date(2000) })).toEqual({ at: new Date(2000) });
    for (const permissions of [["a"], ["b", "a"], ["a", "b", "c"]]) {
      expect(changedProps(before, { ...before, permissions })).toEqual({ permissions });
    }
  });
});
