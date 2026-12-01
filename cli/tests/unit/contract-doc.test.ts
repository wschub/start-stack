import { describe, expect, it } from "vitest";
import { outdatedCopies } from "../../scripts/sync-contract-doc.ts";

describe("documento del contrato de listados", () => {
  it("las copias de las cuatro maquetas son idénticas a docs/list-contract.md (npm run sync-contract-doc)", () => {
    expect(outdatedCopies()).toEqual([]);
  });
});
