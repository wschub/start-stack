import { createContext, use } from "react";
import type { RoleOption } from "@/server/lists";

export interface SettingsAccess {
  /** Ocultar un control no protege nada: la autorización es de la API. */
  canManage: boolean;
  /** Los que se pueden elegir. `undefined`: no se pueden leer, y el rol por defecto es de solo lectura. */
  roles: readonly RoleOption[] | undefined;
}

/**
 * Lo que necesitan los controles de la tabla. No va en las columnas: cambiarían en cada lectura y la tabla volvería a crear
 * los controles, con lo que se perdería lo que estuvieran mostrando o lo que alguien estuviera escribiendo.
 */
export const SettingsAccessContext = createContext<SettingsAccess>({
  canManage: false,
  roles: undefined,
});
export const useSettingsAccess = () => use(SettingsAccessContext);
