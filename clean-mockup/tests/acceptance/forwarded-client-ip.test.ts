import express, { Router } from "express";
import pino from "pino";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/frameworks/express/app.ts";
import { httpLogger } from "../../src/frameworks/express/http-logger.ts";
import { createRateLimiter } from "../../src/frameworks/express/rate-limit.ts";

const SECRET = "secreto-de-prueba-0123456789-abcdefghijklmnop";
const LOCAL = /^(::ffff:)?127\.0\.0\.1$/;

/** Una API que dice qué IP ve y que admite dos intentos por IP. */
function build(options: { proxySecret?: string; trustProxy?: number } = {}) {
  const lines: string[] = [];
  const router = Router();
  router.get("/__test/ip", (req, res) => {
    res.json({ ip: req.ip });
  });
  router.get("/__test/error", () => {
    throw new Error("fallo inesperado");
  });
  router.get("/__test/error-con-cabeceras", (req) => {
    throw Object.assign(new Error("fallo inesperado"), { headers: req.headers });
  });
  router.post(
    "/__test/intento",
    createRateLimiter({ windowMs: 60_000, max: 2 }),
    (_req, res) => void res.status(204).end(),
  );
  const logger = pino({}, { write: (line: string) => void lines.push(line) });
  const app = createApp({ routers: [router], logger, ...options });
  const ipSeen = async (headers: Record<string, string>): Promise<string> =>
    (await request(app).get("/__test/ip").set(headers)).body.ip;
  const attempts = async (headers: (i: number) => Record<string, string>): Promise<number[]> => {
    const statuses: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      statuses.push((await request(app).post("/__test/intento").set(headers(i))).status);
    }
    return statuses;
  };
  return { app, lines, ipSeen, attempts };
}

describe("la IP que reenvía el servidor del frontend", () => {
  it("con el secreto correcto, es la de la petición", async () => {
    const { ipSeen } = build({ proxySecret: SECRET });

    for (const ip of ["203.0.113.7", "2001:db8::7"]) {
      expect(await ipSeen({ "X-Proxy-Secret": SECRET, "X-Client-IP": ip })).toBe(ip);
    }
  });

  it.each([
    ["sin secreto", {}],
    ["con otro de la misma longitud", { "X-Proxy-Secret": SECRET.replace(/.$/, "x") }],
    ["con parte del secreto", { "X-Proxy-Secret": SECRET.slice(0, -1) }],
    ["con el secreto vacío", { "X-Proxy-Secret": "" }],
  ])("%s se ignora, y la petición no se rechaza", async (_name, headers) => {
    const { app } = build({ proxySecret: SECRET });

    const res = await request(app)
      .get("/__test/ip")
      .set({ ...headers, "X-Client-IP": "203.0.113.7" } as Record<string, string>);

    expect(res.status).toBe(200);
    expect(res.body.ip).toMatch(LOCAL);
  });

  it("si la API no tiene secreto, nadie puede elegir su IP", async () => {
    const { ipSeen } = build();

    for (const secret of [SECRET, "undefined", ""]) {
      expect(await ipSeen({ "X-Proxy-Secret": secret, "X-Client-IP": "203.0.113.7" })).toMatch(
        LOCAL,
      );
    }
  });

  it("con el secreto pero sin una IP válida, se queda con la del socket", async () => {
    const { ipSeen } = build({ proxySecret: SECRET });

    for (const ip of [
      "",
      "no-es-una-ip",
      "999.1.1.1",
      "2001:db8::zz",
      "203.0.113.7, 10.0.0.1",
      "203.0.113.7:80",
    ]) {
      expect(await ipSeen({ "X-Proxy-Secret": SECRET, "X-Client-IP": ip })).toMatch(LOCAL);
    }
  });

  it("sin el secreto, TRUST_PROXY sigue mandando", async () => {
    const { ipSeen } = build({ proxySecret: SECRET, trustProxy: 1 });
    const forwarded = { "X-Forwarded-For": "198.51.100.1" };

    expect(await ipSeen({ ...forwarded, "X-Client-IP": "203.0.113.7" })).toBe("198.51.100.1");
    expect(
      await ipSeen({ ...forwarded, "X-Client-IP": "203.0.113.7", "X-Proxy-Secret": SECRET }),
    ).toBe("203.0.113.7");
  });

  it("cada persona tiene su propio límite de intentos", async () => {
    const { attempts } = build({ proxySecret: SECRET });
    const from = (ip: string) => () => ({ "X-Proxy-Secret": SECRET, "X-Client-IP": ip });

    expect(await attempts(from("203.0.113.1"))).toEqual([204, 204, 429]);
    expect(await attempts(from("203.0.113.2"))).toEqual([204, 204, 429]);
  });

  it("cambiar de IP sin el secreto no evade el límite", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { attempts } = build({ proxySecret: SECRET });

    expect(
      await attempts((i) => ({
        "X-Proxy-Secret": "adivinado",
        "X-Client-IP": `203.0.113.${i}`,
        "X-Forwarded-For": `203.0.113.${i}`,
      })),
    ).toEqual([204, 204, 429]);
  });

  describe("el secreto no queda en el log", () => {
    const headers = { "X-Proxy-Secret": SECRET, "X-Client-IP": "203.0.113.7" };

    it.each([
      ["de una petición", "/__test/ip", 200, "request completed"],
      ["de un error 500", "/__test/error", 500, "unhandled error"],
      ["de un error que lleva las cabeceras", "/__test/error-con-cabeceras", 500, "x-client-ip"],
    ])("%s, tenga o no la API un secreto", async (_name, path, status, expected) => {
      for (const options of [{ proxySecret: SECRET }, {}]) {
        const { app, lines } = build(options);

        expect((await request(app).get(path).set(headers)).status).toBe(status);
        await vi.waitFor(() => expect(lines.join("")).toMatch(/request (completed|errored)/));

        expect(lines.join("")).toContain(expected);
        expect(lines.join("")).not.toContain(SECRET);
      }
    });

    it("aunque la cabecera llegara al log, sale tapada", async () => {
      const lines: string[] = [];
      const logger = pino({}, { write: (line: string) => void lines.push(line) });
      const app = express().use(httpLogger(logger), (_req, res) => void res.status(204).end());

      await request(app).get("/").set(headers);
      await vi.waitFor(() => expect(lines.join("")).toContain("[redacted]"));

      expect(lines.join("")).not.toContain(SECRET);
    });
  });
});
