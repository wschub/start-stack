import { useState } from "react";
import { apiErrorText, errorText } from "@/lib/api/error-messages";
import { ApiError } from "@/lib/api/errors";
import { useRefresh } from "@/lib/use-refresh";

/** El motivo, traducido: el del propio valor si la API lo da, o el general. */
function reasonOf(error: unknown): string {
  const item = error instanceof ApiError && error.errors.find(({ field }) => field === "value");
  return item ? apiErrorText(item.code) : errorText(error);
}

/**
 * Guarda un ajuste y vuelve a leer la página: hasta entonces se ve el valor anterior. El cierre de sesión, el registro y la
 * entrada lo leen de la API cada vez, así que no hay nada más que refrescar.
 */
export function useSaveSetting() {
  const refresh = useRefresh();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** `true` si se guardó. */
  async function run(change: () => Promise<unknown>): Promise<boolean> {
    setSaving(true);
    setError(null);
    let saved = false;
    let unreachable = false;
    try {
      await change();
      saved = true;
    } catch (failure) {
      setError(reasonOf(failure));
      unreachable = failure instanceof ApiError && failure.code === "NETWORK_ERROR";
    }
    // Si no se llegó a la API, refrescar solo cambiaría la tabla por una página de error.
    if (!unreachable) await refresh();
    setSaving(false);
    return saved;
  }

  return { saving, error, setError, run };
}
