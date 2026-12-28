import { useEffect, useRef } from "react";
import type { FieldValues } from "react-hook-form";
import {
  type ResourceSheetApi,
  useResourceSheet,
  type UseResourceSheetOptions,
} from "@/components/data-table";

/**
 * El panel de crear y editar cuando la tabla la pinta el servidor. Un guardado que falla puede haber cambiado algo (un paso de
 * varios, o una respuesta que no llegó): la página se vuelve a leer al cerrar, y no antes, para no perder lo escrito.
 */
export function useServerSheet<Row, Values extends FieldValues>(
  options: UseResourceSheetOptions<Row, Values>,
  refresh: () => Promise<void>,
): ResourceSheetApi<Row> {
  const unsure = useRef(false);
  const sheet = useResourceSheet<Row, Values>({
    ...options,
    onSubmit: async (values, context) => {
      unsure.current = true;
      await options.onSubmit(values, context);
      unsure.current = false;
    },
  });
  useEffect(() => {
    if (sheet.isOpen || !unsure.current) return;
    unsure.current = false;
    void refresh();
  }, [sheet.isOpen, refresh]);
  return sheet;
}
