import { createInstance, type i18n } from "i18next";
import { en } from "./locales/en";
import { es } from "./locales/es";
import { extraEn, extraEs } from "./extra";

export const LANGUAGES = ["es", "en"] as const;
export type Language = (typeof LANGUAGES)[number];

/** En una cookie, y no en localStorage, para que el servidor pinte ya en el idioma elegido. */
export const LANGUAGE_COOKIE = "language";

/** El texto de esa cookie. Sin HttpOnly: el selector de idioma la cambia desde el navegador. */
export const languageCookie = (language: Language): string =>
  `${LANGUAGE_COOKIE}=${language}; Path=/; Max-Age=${60 * 60 * 24 * 365}; SameSite=Lax`;

export const isLanguage = (value: unknown): value is Language =>
  (LANGUAGES as readonly unknown[]).includes(value);

/** El idioma elegido; si no hay, el primero del navegador que tengamos; si no, inglés. */
export function pickLanguage(
  chosen: string | undefined,
  acceptLanguage: string | null | undefined,
): Language {
  if (isLanguage(chosen)) return chosen;
  const accepted = (acceptLanguage ?? "")
    .split(",")
    .map((entry) => entry.trim().split(/[-;]/, 1)[0]?.toLowerCase());
  return accepted.find(isLanguage) ?? "en";
}

/** Una instancia nueva cada vez. En el servidor, una por petición: es estado de una persona. */
export function createI18n(language: Language): i18n {
  const instance = createInstance();
  void instance.init({
    lng: language,
    resources: {
      en: { translation: { ...en, ...extraEn } },
      es: { translation: { ...es, ...extraEs } },
    },
    supportedLngs: LANGUAGES,
    fallbackLng: "en",
    interpolation: { escapeValue: false },
    initAsync: false,
  });
  return instance;
}
