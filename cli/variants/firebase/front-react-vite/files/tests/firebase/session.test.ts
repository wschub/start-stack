import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { createServices } from "@/app/services";
import { createFirebaseAuthProvider } from "@/features/auth/adapters/firebase-auth-provider";
import { login, logout, restoreSession, retryRestore } from "@/features/auth/session-actions";
import { ADMIN, API } from "../msw/backend";
import { server } from "../setup";
import { fakeSdk } from "./fake-sdk";

type Fake = ReturnType<typeof fakeSdk>;

const services = (fake: Fake) =>
  createServices({
    baseUrl: API,
    createAuth: (options) => createFirebaseAuthProvider(fake.sdk, options),
  });

/** `/auth/me` como la API con Firebase: según el Bearer, y apuntando cada uno que llega. */
function meAnswers(answer: (token: string | null) => Response) {
  const tokens: (string | null)[] = [];
  server.use(
    http.get(`${API}/auth/me`, ({ request }) => {
      const token = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? null;
      tokens.push(token);
      return answer(token);
    }),
  );
  return tokens;
}
const ok = () => HttpResponse.json(ADMIN.me);
const problem = (status: number, code: string) => HttpResponse.json({ status, code }, { status });

describe("sesión con Firebase", () => {
  it("entrar pone el ID token como Bearer", async () => {
    const tokens = meAnswers(ok);
    const app = services(fakeSdk());

    await login(app, { email: "ana", password: "x" });

    expect(tokens).toEqual(["ana-1"]);
    expect(app.session.getState().status).toBe("authenticated");
  });

  // La API con Firebase no admite credenciales por CORS: si se pidieran, el navegador bloquearía todo.
  it("ninguna petición a la API pide cookies", async () => {
    meAnswers(ok);
    const seen: (RequestCredentials | undefined)[] = [];
    const app = createServices({
      baseUrl: API,
      fetch: (url, init) => {
        seen.push(init?.credentials);
        return fetch(url, init);
      },
      createAuth: (options) => createFirebaseAuthProvider(fakeSdk().sdk, options),
    });

    await login(app, { email: "ana", password: "x" });

    expect(seen).toEqual(["omit"]);
  });

  it("al abrir la web recupera la sesión que guardó el SDK", async () => {
    meAnswers(ok);
    const app = services(fakeSdk({ signedIn: "ana" }));

    await restoreSession(app);

    expect(app.session.getState().status).toBe("authenticated");
  });

  it("sin sesión guardada queda como anónimo, sin llamar a la API", async () => {
    const tokens = meAnswers(ok);
    const app = services(fakeSdk());

    await restoreSession(app);

    expect(app.session.getState().status).toBe("anonymous");
    expect(tokens).toEqual([]);
  });

  it("ante un 401 fuerza un token nuevo y repite una vez", async () => {
    const tokens = meAnswers((token) => (token === "ana-1" ? problem(401, "TOKEN_EXPIRED") : ok()));
    const fake = fakeSdk({ signedIn: "ana" });

    await services(fake).api.request("/auth/me");

    expect(tokens).toEqual(["ana-1", "ana-2"]);
    expect(fake.state.forcedRenewals).toBe(1);
  });

  it("varios 401 a la vez comparten una sola renovación", async () => {
    meAnswers((token) => (token === "ana-1" ? problem(401, "TOKEN_EXPIRED") : ok()));
    const fake = fakeSdk({ signedIn: "ana" });
    const { api } = services(fake);

    await Promise.all([api.request("/auth/me"), api.request("/auth/me"), api.request("/auth/me")]);

    expect(fake.state.forcedRenewals).toBe(1);
  });

  it("cuenta de Firebase sin usuario en la API: se cierra, sin bucle de 401", async () => {
    const tokens = meAnswers(() => problem(401, "USER_NOT_REGISTERED"));
    const fake = fakeSdk({ signedIn: "ana" });
    const app = services(fake);

    await restoreSession(app);

    expect(tokens).toHaveLength(2);
    expect(fake.state.signOuts).toBeGreaterThan(0);
    expect(app.session.getState().status).toBe("anonymous");
  });

  it("cuenta inactiva en la API: sale también de Firebase", async () => {
    meAnswers(() => problem(403, "ACCOUNT_INACTIVE"));
    const fake = fakeSdk({ signedIn: "ana" });

    await restoreSession(services(fake));

    expect(fake.state.signOuts).toBe(1);
  });

  it.each(["auth/user-disabled", "auth/user-token-expired", "auth/invalid-user-token"])(
    "si Firebase ya no renueva (%s), no hay sesión y se sale",
    async (code) => {
      const fake = fakeSdk({ signedIn: "ana" });
      fake.state.tokenError = code;
      const app = services(fake);

      await expect(app.auth.refresh()).resolves.toBeNull();
      expect(fake.state.signOuts).toBe(1);
    },
  );

  it("sin red al renovar no se da la sesión por terminada", async () => {
    const fake = fakeSdk({ signedIn: "ana" });
    fake.state.tokenError = "auth/network-request-failed";

    await expect(services(fake).auth.refresh()).rejects.toMatchObject({ code: "NETWORK_ERROR" });
    expect(fake.state.signOuts).toBe(0);
  });

  it.each([
    ["la API falla (500)", undefined, () => problem(500, "INTERNAL_ERROR")],
    ["la API está limitada (429)", undefined, () => problem(429, "TOO_MANY_REQUESTS")],
    ["Firebase no contesta", "auth/network-request-failed", ok],
    ["Firebase falla por dentro", "auth/internal-error", ok],
  ])("al abrir, si %s, no sale de Firebase y se puede reintentar", async (_case, code, answer) => {
    meAnswers(answer);
    const fake = fakeSdk({ signedIn: "ana" });
    fake.state.tokenError = code;
    const app = services(fake);

    await restoreSession(app);
    expect(fake.state.signOuts).toBe(0);
    expect(app.session.getState().status).toBe("unavailable");

    fake.state.tokenError = undefined;
    meAnswers(ok);
    await retryRestore(app);
    expect(app.session.getState().status).toBe("authenticated");
  });

  it("si tras renovar el token la API falla (500), la sesión sigue", async () => {
    meAnswers(ok);
    const fake = fakeSdk({ signedIn: "ana" });
    const app = services(fake);
    await restoreSession(app);

    meAnswers((token) =>
      token === "ana-1" ? problem(401, "TOKEN_EXPIRED") : problem(500, "INTERNAL_ERROR"),
    );
    await expect(app.api.request("/auth/me")).rejects.toMatchObject({ status: 500 });

    expect(fake.state.signOuts).toBe(0);
    expect(app.session.getState().status).toBe("authenticated");
  });

  it("salir hace signOut, y no falla aunque el SDK falle", async () => {
    meAnswers(ok);
    const fake = fakeSdk({ signedIn: "ana" });
    const app = services(fake);
    await restoreSession(app);

    await logout(app);
    expect(fake.state.signOuts).toBe(1);

    fake.sdk.signOut = () => Promise.reject(new Error("sin IndexedDB"));
    await expect(logout(app)).resolves.toBeUndefined();
  });

  it.each([
    ["se cierra", null],
    ["entra otra cuenta", "otra"],
  ])("si en otra pestaña %s, esta vuelve a anónimo", async (_case, next) => {
    meAnswers(ok);
    const fake = fakeSdk({ signedIn: "ana" });
    const app = services(fake);
    await restoreSession(app);

    fake.changeElsewhere(next);

    expect(app.session.getState().status).toBe("anonymous");
  });

  it("el aviso inicial del SDK no cierra nada", async () => {
    const listener = vi.fn();

    services(fakeSdk({ signedIn: "ana" })).auth.onSessionEnded(listener);

    expect(listener).not.toHaveBeenCalled();
  });
});
