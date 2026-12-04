import { generateKeyPairSync } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { type ApiProcess, startApi } from "../helpers/server-process.ts";

/** Cuenta de servicio desechable: la clave se genera en cada ejecución y no da acceso a nada. */
const privateKey = generateKeyPairSync("rsa", { modulusLength: 2048 })
  .privateKey.export({ type: "pkcs8", format: "pem" })
  .toString();
const production = {
  NODE_ENV: "production",
  DATABASE_URL: "postgresql://clean:clean@127.0.0.1:1/none",
  FIREBASE_PROJECT_ID: "proyecto-desechable",
  FIREBASE_CLIENT_EMAIL: "nadie@proyecto-desechable.iam.gserviceaccount.com",
  FIREBASE_PRIVATE_KEY: privateKey,
};

describe("arranque de la API (proceso real)", { timeout: 30_000 }, () => {
  let api: ApiProcess | undefined;

  afterEach(async () => {
    await api?.stop();
    api = undefined;
  });

  it("en producción avisa de CORS vacío", async () => {
    api = await startApi(production);

    await api.waitFor(/"variable":"CORS_ORIGINS"/);
    expect(api.output()).not.toContain('"variable":"PASSWORD_RESET_URL"');
  });

  it("en producción avisa de que sin FIREBASE_CHECK_REVOKED lo revocado en Firebase sigue valiendo", async () => {
    api = await startApi(production);

    await api.waitFor(/API listening/);
    expect(api.output()).toContain('"variable":"FIREBASE_CHECK_REVOKED"');
    expect(api.output()).toContain(
      "FIREBASE_CHECK_REVOKED is false: accounts disabled or sessions revoked in Firebase stay valid " +
        "for up to 1 h; deactivating users from the API is immediate",
    );
  });

  it.each([
    ["en producción con FIREBASE_CHECK_REVOKED=true", { FIREBASE_CHECK_REVOKED: "true" }],
    ["fuera de producción", { NODE_ENV: "development" }],
  ])("%s no avisa de la revocación", async (_case, variables) => {
    api = await startApi({ ...production, ...variables });

    await api.waitFor(/API listening/);
    expect(api.output()).not.toContain('"variable":"FIREBASE_CHECK_REVOKED"');
  });
});
