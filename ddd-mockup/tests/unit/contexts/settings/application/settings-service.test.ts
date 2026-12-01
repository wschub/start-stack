import { describe, expect, it } from "vitest";
import { testSettings } from "../../../../helpers/settings-fakes.ts";

const KEY = "public_registration";

describe("SettingsService: precedencia y origen", () => {
  it("sin nada guardado ni en .env vale el default (false) y el origen es default", async () => {
    const { service } = testSettings();

    const resolved = await service.resolve(KEY);

    expect(resolved).toMatchObject({ value: false, source: "default", updatedAt: null });
  });

  it(".env aporta el valor inicial (origen env)", async () => {
    const { service } = testSettings({ env: true });

    expect(await service.resolve(KEY)).toMatchObject({ value: true, source: "env" });
  });

  it("el valor de la BD manda sobre .env y sobre el default (origen db, con quién y cuándo)", async () => {
    const { service, repo } = testSettings({ env: true });
    repo.rows.set(KEY, {
      key: KEY,
      value: false,
      updatedAt: new Date("2026-12-01T10:00:00Z"),
      updatedBy: { publicId: "u1", email: "root@example.com" },
    });

    const resolved = await service.resolve(KEY);

    expect(resolved.value).toBe(false);
    expect(resolved.source).toBe("db");
    expect(resolved.updatedBy).toEqual({ publicId: "u1", email: "root@example.com" });
    expect(resolved.updatedAt?.toISOString()).toBe("2026-12-01T10:00:00.000Z");
  });

  it("un valor guardado que ya no cumple el esquema se ignora (y se avisa): cae a .env", async () => {
    const { service, repo, logger } = testSettings({ env: true });
    repo.rows.set(KEY, { key: KEY, value: "sí", updatedAt: new Date(), updatedBy: null });

    expect(await service.resolve(KEY)).toMatchObject({ value: true, source: "env" });
    expect(logger.warnings.some((w) => w.context.setting === KEY)).toBe(true);
  });

  it("un valor de .env inválido se ignora y cae al default", async () => {
    const { service } = testSettings({ env: "true" as unknown as boolean });

    expect(await service.resolve(KEY)).toMatchObject({ value: false, source: "default" });
  });

  it("una clave desconocida es un 404 SETTING_NOT_FOUND", async () => {
    const { service } = testSettings();

    await expect(service.resolve("nope")).rejects.toMatchObject({
      kind: "not_found",
      code: "SETTING_NOT_FOUND",
    });
  });

  it("resolveAll devuelve todo el catálogo", async () => {
    const { service } = testSettings();

    expect((await service.resolveAll()).map((s) => s.definition.key)).toEqual([
      "public_registration",
      "default_registration_role",
    ]);
  });
});

describe("SettingsService: caché corta", () => {
  it("lee la BD una sola vez durante el TTL y otra vez cuando vence", async () => {
    const { service, repo, advance } = testSettings();

    await service.get(KEY);
    await service.get(KEY);
    await service.get("default_registration_role");
    expect(repo.reads).toBe(1);

    advance(4999);
    await service.get(KEY);
    expect(repo.reads).toBe(1);
    advance(2);
    await service.get(KEY);
    expect(repo.reads).toBe(2);
  });

  it("una escritura local se ve al instante, sin esperar al TTL", async () => {
    const { service, repo } = testSettings();
    expect(await service.get(KEY)).toBe(false);

    await service.set(KEY, true, null);

    expect(await service.get(KEY)).toBe(true);
    expect(repo.reads).toBe(1);
  });

  it("un cambio hecho por otra instancia se ve al vencer el TTL (y no antes)", async () => {
    const { service, repo, advance } = testSettings();
    expect(await service.get(KEY)).toBe(false);
    // Otra instancia escribe directamente en la BD compartida.
    await repo.upsert(KEY, true, null);

    expect(await service.get(KEY)).toBe(false);
    advance(5001);
    expect(await service.get(KEY)).toBe(true);
  });

  it("reset quita el valor guardado y vuelve a .env", async () => {
    const { service } = testSettings({ env: true });
    await service.set(KEY, false, null);
    expect(await service.resolve(KEY)).toMatchObject({ value: false, source: "db" });

    expect(await service.reset(KEY)).toMatchObject({ value: true, source: "env" });
  });

  it("las lecturas simultáneas comparten una sola consulta", async () => {
    const { service, repo } = testSettings();

    await Promise.all([service.get(KEY), service.get(KEY), service.get(KEY)]);

    expect(repo.reads).toBe(1);
  });
});

describe("SettingsService: la BD falla", () => {
  it("sin caché previa NO cae a .env: usa el failSafe (cerrado) y avisa con la clave", async () => {
    const { service, repo, logger } = testSettings({ env: true }); // .env abre el registro…
    repo.failing = true; // …pero la BD está caída y no hay nada en memoria

    expect(await service.get(KEY)).toBe(false);

    const warning = logger.warnings.find((w) => w.message.includes("fail-safe"));
    expect(warning?.context.setting).toBe(KEY);
  });

  it("el origen del failSafe es default y no se confunde con .env", async () => {
    const { service, repo } = testSettings({ env: true });
    repo.failing = true;

    expect(await service.resolve(KEY)).toMatchObject({ value: false, source: "default" });
  });

  it("con caché previa sirve el último valor conocido aunque venza el TTL", async () => {
    const { service, repo, advance, logger } = testSettings();
    await service.set(KEY, true, null);
    await service.get(KEY);
    repo.failing = true;

    advance(60_000);

    expect(await service.get(KEY)).toBe(true);
    expect(logger.warnings.some((w) => w.message.includes("could not read"))).toBe(true);
  });

  it("tras fallar con caché espera un TTL antes de reintentar (no martillea la BD)", async () => {
    const { service, repo, advance } = testSettings();
    await service.get(KEY);
    repo.failing = true;
    advance(6000);
    await service.get(KEY);
    const reads = repo.reads;

    await service.get(KEY);
    await service.get(KEY);
    expect(repo.reads).toBe(reads);

    repo.failing = false;
    advance(5001);
    await service.get(KEY);
    expect(repo.reads).toBe(reads + 1);
  });

  it("cuando la BD vuelve, recupera el valor real", async () => {
    const { service, repo, advance } = testSettings({ env: true });
    await repo.upsert(KEY, false, null);
    repo.failing = true;
    expect(await service.get(KEY)).toBe(false); // failSafe

    repo.failing = false;
    advance(1);
    expect(await service.get(KEY)).toBe(false);
    expect(await service.resolve(KEY)).toMatchObject({ source: "db" });
  });
});
