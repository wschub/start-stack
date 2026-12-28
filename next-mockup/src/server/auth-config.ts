import "server-only";
import { headers } from "next/headers";
import type { AuthConfig } from "@/lib/api/types";
import { callApi } from "./api";
import { requestLanguage } from "./language";

/**
 * Si cualquiera puede crear una cuenta hoy: es un ajuste de la API, que además lo comprueba en cada registro. Si no contesta,
 * no se ofrece.
 */
export async function registrationOpen(): Promise<boolean> {
  try {
    const response = await callApi({
      method: "GET",
      path: "/auth/config",
      credential: undefined,
      language: await requestLanguage(),
      incoming: await headers(),
    });
    if (!response.ok) return false;
    return ((await response.json()) as AuthConfig).publicRegistration === true;
  } catch {
    return false;
  }
}
