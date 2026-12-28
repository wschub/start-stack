import "server-only";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { createI18n, LANGUAGE_COOKIE, pickLanguage, type Language } from "@/i18n";

/** El idioma de esta petición: el elegido en el selector (cookie) o, si no hay, el del navegador. */
export const requestLanguage = cache(async (): Promise<Language> =>
  pickLanguage(
    (await cookies()).get(LANGUAGE_COOKIE)?.value,
    (await headers()).get("accept-language"),
  ),
);

/** Los textos para lo que pinta el servidor. La instancia es de esta petición: compartirla mezclaría idiomas. */
export const translator = cache(async () => createI18n(await requestLanguage()).t);
