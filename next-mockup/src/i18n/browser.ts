import type { i18n } from "i18next";

let current: i18n | undefined;

/** La llama `I18nProvider` desde un efecto: en el servidor, donde sería de varias personas a la vez, no se ejecuta. */
export function setBrowserI18n(instance: i18n): void {
  current = instance;
}

/** Los textos de esta página, para lo que ocurre fuera de un componente. Solo en el navegador. */
export function browserI18n(): i18n {
  if (!current) throw new Error("browserI18n() only works in the browser, after the page starts");
  return current;
}
