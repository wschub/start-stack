/**
 * Las claves de caché de los ajustes. El idioma va en la clave: las etiquetas y descripciones salen en el idioma
 * de la petición (`Accept-Language`), así que al cambiarlo se vuelven a pedir.
 */
export const settingsKeys = {
  all: ["settings"] as const,
  list: (language: string) => ["settings", "list", language] as const,
};
