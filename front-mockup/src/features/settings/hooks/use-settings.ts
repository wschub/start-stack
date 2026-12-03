import { AUTH_CONFIG_KEY } from "@/app/auth-config";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useApi, useSession } from "@/app/hooks";
import { ApiError } from "@/lib/api/errors";
import { apiErrorText, errorText } from "@/lib/api/error-messages";
import type { Setting } from "@/lib/api/types";
import { notify } from "@/lib/notify";
import { settingsApi } from "../api";
import { settingsKeys } from "../queryKeys";

/** `GET /settings` (con `settings:read`). El idioma va en la clave de caché. */
export function useSettings() {
  const api = useApi();
  const { i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? "es";
  return useQuery({
    queryKey: settingsKeys.list(language),
    queryFn: ({ signal }) => settingsApi.list(api, signal),
  });
}

/**
 * El texto de un fallo de escritura para pintarlo en el propio control: el primer `errors[{ field: "value", code }]`
 * o, si no hay, el del código del error. Nunca el código en crudo.
 */
export function valueErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    const item = error.errors.find((entry) => entry.field === "value");
    if (item) return apiErrorText(item.code);
  }
  return errorText(error);
}

type Snapshot = [readonly unknown[], Setting[] | undefined][];

async function applyOptimistic(
  queryClient: QueryClient,
  key: string,
  change: (setting: Setting) => Setting,
): Promise<Snapshot> {
  await queryClient.cancelQueries({ queryKey: settingsKeys.all });
  const snapshot = queryClient.getQueriesData<Setting[]>({ queryKey: settingsKeys.all });
  queryClient.setQueriesData<Setting[]>({ queryKey: settingsKeys.all }, (list) =>
    list?.map((setting) => (setting.key === key ? change(setting) : setting)),
  );
  return snapshot;
}

function rollback(queryClient: QueryClient, snapshot: Snapshot | undefined): void {
  for (const [key, data] of snapshot ?? []) queryClient.setQueryData(key, data);
}

/**
 * Lo que cambia fuera de la lista de ajustes cuando se toca uno: el registro público lo lee `/auth/config`, así que
 * se invalida para que el enlace «Crea una» y la ruta `/register` reaccionen sin recargar.
 */
function invalidateDependents(queryClient: QueryClient, key: string) {
  void queryClient.invalidateQueries({ queryKey: settingsKeys.all });
  if (key === "public_registration") {
    void queryClient.invalidateQueries({ queryKey: AUTH_CONFIG_KEY });
  }
}

/**
 * `PATCH /settings/:key`, optimista (la fila cambia al instante y vuelve atrás si falla). El error de valor lo
 * pinta el control que llamó (`mutateAsync` lo rechaza); un `404 SETTING_NOT_FOUND` además avisa con un toast.
 */
export function useUpdateSetting() {
  const api = useApi();
  const queryClient = useQueryClient();
  const self = useSession((state) => state.user);

  return useMutation({
    mutationFn: ({ key, value }: { key: string; value: unknown; label?: string | null }) =>
      settingsApi.update(api, key, value),
    onMutate: ({ key, value, label }) =>
      applyOptimistic(queryClient, key, (setting) => ({
        ...setting,
        value,
        source: "db",
        valueLabel: setting.type === "role" ? (label ?? null) : setting.valueLabel,
        warning: undefined,
        updatedAt: new Date().toISOString(),
        updatedBy: self ? { publicId: self.publicId, email: self.email } : setting.updatedBy,
      })),
    onError: (error, _variables, snapshot) => {
      rollback(queryClient, snapshot);
      if (error instanceof ApiError && error.code === "SETTING_NOT_FOUND") {
        notify.error(apiErrorText(error.code));
      }
    },
    onSettled: (_data, _error, { key }) => invalidateDependents(queryClient, key),
  });
}

/** `DELETE /settings/:key`: quita el valor guardado. Optimista no: el valor al que vuelve lo decide el servidor. */
export function useResetSetting() {
  const api = useApi();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (key: string) => settingsApi.reset(api, key),
    onSuccess: (setting) => {
      queryClient.setQueriesData<Setting[]>({ queryKey: settingsKeys.all }, (list) =>
        list?.map((item) => (item.key === setting.key ? setting : item)),
      );
    },
    onError: (error) => notify.error(errorText(error)),
    onSettled: (_data, _error, key) => invalidateDependents(queryClient, key),
  });
}
