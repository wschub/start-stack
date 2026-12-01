import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n, LANGUAGE_STORAGE_KEY } from "@/i18n";
import { en } from "@/i18n/locales/en";
import { es } from "@/i18n/locales/es";

function keys(value: object, prefix = ""): string[] {
  return Object.entries(value).flatMap(([key, child]) =>
    typeof child === "object" && child !== null
      ? keys(child, `${prefix}${key}.`)
      : [`${prefix}${key}`],
  );
}

function browserLanguages(...languages: string[]) {
  vi.spyOn(navigator, "languages", "get").mockReturnValue(languages);
  vi.spyOn(navigator, "language", "get").mockReturnValue(languages[0] ?? "en");
}

afterEach(() => vi.restoreAllMocks());

describe("i18n", () => {
  it("es y en tienen exactamente las mismas claves y ninguna vacía", () => {
    expect(keys(es).sort()).toEqual(keys(en).sort());
    for (const value of [...Object.values(keys(es)), ...Object.values(keys(en))]) {
      expect(value).not.toBe("");
    }
  });

  it("toma el idioma del navegador (es-CO → es)", () => {
    browserLanguages("es-CO", "en");
    expect(createI18n().resolvedLanguage).toBe("es");
  });

  it("un idioma que no tenemos cae en inglés", () => {
    browserLanguages("fr-FR");
    expect(createI18n().resolvedLanguage).toBe("en");
  });

  it("lo elegido en el selector gana al navegador y se recuerda", async () => {
    browserLanguages("en-US");
    localStorage.setItem(LANGUAGE_STORAGE_KEY, "es");
    const instance = createI18n();
    expect(instance.resolvedLanguage).toBe("es");

    await instance.changeLanguage("en");
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe("en");
    expect(document.documentElement.lang).toBe("en");
  });
});
