import type { FieldValues, Path, UseFormReturn } from "react-hook-form";
import { errorText, apiErrorText } from "./error-messages";
import { ApiError } from "./errors";

/**
 * Lleva un error de la API a los campos del formulario y devuelve el texto de un aviso general si algo
 * no encaja en ningún campo (o `null` si todo se asignó). Dos fuentes de campo:
 *  - `errors[{ field, code }]` de la API, si el formulario tiene ese campo;
 *  - `codeToField`: códigos que la API no acompaña de `errors[]` (p. ej. `EMAIL_ALREADY_EXISTS` → `email`).
 * Los textos son siempre los traducidos del código: nunca el código en crudo.
 */
export function applyApiError<V extends FieldValues>(
  form: UseFormReturn<V>,
  error: unknown,
  codeToField: Readonly<Record<string, Path<V>>> = {},
): string | null {
  if (!(error instanceof ApiError)) return errorText(error);
  const known = Object.keys(form.getValues());
  let assigned = false;

  for (const item of error.errors) {
    if (!known.includes(item.field)) continue;
    form.setError(item.field as Path<V>, { type: "server", message: apiErrorText(item.code) });
    assigned = true;
  }
  const field = codeToField[error.code];
  if (field) {
    form.setError(field, { type: "server", message: apiErrorText(error.code) });
    assigned = true;
  }
  return assigned ? null : errorText(error);
}
