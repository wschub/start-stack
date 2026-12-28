import { describe, expect, it } from "vitest";
import { createI18n, pickLanguage } from "@/i18n";

describe("idioma", () => {
  it("manda el elegido; luego el del navegador; luego inglés", () => {
    expect(pickLanguage("en", "es")).toBe("en");
    expect(pickLanguage(undefined, "fr-FR,es-AR;q=0.8,en;q=0.5")).toBe("es");
    expect(pickLanguage("../../etc", "fr")).toBe("en");
    expect(pickLanguage(undefined, null)).toBe("en");
  });

  it("cada instancia es independiente: dos personas no se cambian el idioma", async () => {
    const [ana, bob] = [createI18n("es"), createI18n("en")];
    await bob.changeLanguage("en");

    expect(ana.t("auth.logout")).toBe("Cerrar sesión");
    expect(bob.t("auth.logout")).not.toBe("Cerrar sesión");
  });
});
