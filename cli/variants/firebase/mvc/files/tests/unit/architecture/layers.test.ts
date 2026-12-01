import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { checkLayers, cyclesOf } from "../../helpers/architecture.ts";

const SRC = join(import.meta.dirname, "..", "..", "..", "src");

function readSrc(dir = SRC, out: Record<string, string> = {}): Record<string, string> {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) readSrc(full, out);
    else if (full.endsWith(".ts") && !full.includes(join("src", "generated"))) {
      // El cliente de Prisma es código generado: no es nuestro y no se revisa.
      out[relative(SRC, full).split("\\").join("/")] = readFileSync(full, "utf8");
    }
  }
  return out;
}

describe("arquitectura MVC: reglas de dependencia del código real", () => {
  it("src/ cumple las reglas de capas, de paquetes y no tiene ciclos entre servicios", () => {
    expect(checkLayers(readSrc())).toEqual([]);
  });
});

describe("las reglas detectan lo que deben", () => {
  it("un controlador que toca la base de datos", () => {
    const violations = checkLayers({
      "controllers/x.controller.ts":
        'import { PrismaUserRepository } from "../data/prisma-user.repository.ts";',
    });
    expect(violations).toEqual([expect.objectContaining({ rule: "controllers->data" })]);
  });

  it("una ruta que salta el controlador y llama al servicio", () => {
    const violations = checkLayers({
      "routes/x.routes.ts": 'import { createAuthService } from "../services/auth.service.ts";',
    });
    expect(violations).toEqual([expect.objectContaining({ rule: "routes->services" })]);
  });

  it("un servicio que importa Prisma o Express", () => {
    const violations = checkLayers({
      "services/x.service.ts":
        'import { PrismaClient } from "@prisma/client";\nimport express from "express";',
    });
    expect(violations.map((v) => v.rule)).toEqual(["packages:services", "packages:services"]);
  });

  it("firebase-admin solo se importa en lib/: ni servicios, ni controladores, ni datos", () => {
    const violations = checkLayers({
      "services/x.service.ts": 'import { getAuth } from "firebase-admin/auth";',
      "controllers/x.controller.ts": 'import admin from "firebase-admin";',
      "data/x.ts": 'import admin from "firebase-admin";',
      "lib/identity/x.ts": 'import { getAuth } from "firebase-admin/auth";',
    });
    expect(violations.map((v) => v.file).sort()).toEqual([
      "controllers/x.controller.ts",
      "data/x.ts",
      "services/x.service.ts",
    ]);
  });

  it("un middleware que lee la base de datos directamente", () => {
    const violations = checkLayers({
      "middlewares/m.ts":
        'import { PrismaUserRepository } from "../data/prisma-user.repository.ts";',
    });
    expect(violations).toEqual([expect.objectContaining({ rule: "middlewares->data" })]);
  });

  it("los servicios no pueden formar un ciclo", () => {
    const violations = checkLayers({
      "services/a.service.ts": 'import { b } from "./b.service.ts";',
      "services/b.service.ts": 'import { a } from "./a.service.ts";',
    });
    expect(violations.map((v) => v.rule)).toContain("services-cycle");
    expect(
      cyclesOf(
        new Map([
          ["a", new Set(["b"])],
          ["b", new Set(["a"])],
        ]),
      ),
    ).toEqual([["a", "b", "a"]]);
  });

  it("una dependencia en un solo sentido entre servicios es válida", () => {
    expect(
      checkLayers({
        "services/a.service.ts": 'import { b } from "./b.service.ts";',
        "services/b.service.ts": "export const b = 1;",
      }),
    ).toEqual([]);
  });
});
