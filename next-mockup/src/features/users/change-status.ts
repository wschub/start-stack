import type { UserStatus } from "./resource";
import { usersApi } from "./users-api";

/** Cuántas peticiones a la vez: cada una le cuesta a la API una consulta a Firebase. */
const AT_ONCE = 5;

export interface BulkResult {
  ok: number;
  errors: unknown[];
}

/** Una petición por persona, de cinco en cinco: que una falle no impide las demás. */
export async function changeStatusOf(
  ids: readonly string[],
  status: UserStatus,
): Promise<BulkResult> {
  const result: BulkResult = { ok: 0, errors: [] };
  for (let i = 0; i < ids.length; i += AT_ONCE) {
    const batch = ids.slice(i, i + AT_ONCE).map((id) => usersApi.setStatus(id, status));
    for (const outcome of await Promise.allSettled(batch)) {
      if (outcome.status === "fulfilled") result.ok += 1;
      else result.errors.push(outcome.reason);
    }
  }
  return result;
}
