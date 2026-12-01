import { i18n, LANGUAGES, type Language } from "@/i18n";

/** ¿Es un idioma que la interfaz tiene? (el perfil guarda el de la API, p. ej. `es`). */
export function isSupportedLanguage(value: string): value is Language {
  return (LANGUAGES as readonly string[]).includes(value);
}

/**
 * El idioma del perfil fija el de la interfaz al iniciar sesión y al guardar el perfil. En el arranque
 * con sesión restaurada no se aplica: ahí manda lo que la persona eligió en el selector.
 */
export function applyProfileLanguage(locale: string): void {
  if (isSupportedLanguage(locale) && i18n.resolvedLanguage !== locale)
    void i18n.changeLanguage(locale);
}
