import { mutate } from "@/lib/api/mutate";
import type { Setting } from "@/lib/api/types";

/** Lo único de cada ajuste que llega al navegador. */
export type SettingRow = Omit<Setting, "default" | "updatedBy" | "value"> & {
  value: SettingValue;
  /** El correo de quien lo cambió. */
  updatedBy: string | null;
};
export type SettingValue = string | number | boolean | null;

/** Las rutas de ajustes de `src/server/api-routes.ts`. */
export const settingsApi = {
  update: (key: string, value: SettingValue) =>
    mutate("PATCH", `/api/settings/${key}`, { body: { value } }),
  reset: (key: string) => mutate("DELETE", `/api/settings/${key}`),
};
