import i18n from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import { initReactI18next } from "react-i18next";
import { en } from "./locales/en";
import { es } from "./locales/es";

export const LANGUAGES = ["es", "en"] as const;
export type Language = (typeof LANGUAGES)[number];

/** Clave de localStorage donde se guarda el idioma elegido en el selector. */
export const LANGUAGE_STORAGE_KEY = "language";

function syncDocumentLanguage(language: string): void {
  document.documentElement.lang = language;
}

/**
 * Español e inglés. El idioma sale de lo elegido en el selector (localStorage) y, si no hay, del
 * navegador; cualquier otro idioma cae en inglés.
 */
export function createI18n(): typeof i18n {
  const instance = i18n.createInstance();
  void instance
    .use(LanguageDetector)
    .use(initReactI18next)
    .init({
      resources: { en: { translation: en }, es: { translation: es } },
      supportedLngs: LANGUAGES,
      nonExplicitSupportedLngs: true,
      load: "languageOnly",
      fallbackLng: "en",
      interpolation: { escapeValue: false },
      detection: {
        order: ["localStorage", "navigator"],
        lookupLocalStorage: LANGUAGE_STORAGE_KEY,
        caches: ["localStorage"],
      },
    });
  syncDocumentLanguage(instance.resolvedLanguage ?? "en");
  instance.on("languageChanged", () => syncDocumentLanguage(instance.resolvedLanguage ?? "en"));
  return instance;
}

const instance = createI18n();
export { instance as i18n };
