import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { HOST, ownPort, type Service, startService } from "../e2e/stack.ts";

const LOOPBACK = new URL("../e2e/loopback.ts", import.meta.url).href;

/** Un servidor que escucha como la API: solo dice el puerto, no la interfaz. */
const start = (port: number) =>
  startService(
    [
      ...(["node", "--import", LOOPBACK, "--input-type=module", "-e"] as const),
      `import { createServer } from "node:http";
       createServer((q, s) => s.end("propia")).listen(${port}, () => console.log("escuchando"));`,
    ],
    {
      cwd: process.cwd(),
      listening: "escuchando",
      ready: async () => (await fetch(`http://${HOST}:${port}`)).ok,
    },
  );

describe("ownPort", () => {
  it("no da un puerto que el sistema pueda asignar a una conexión saliente, ni repite", async () => {
    const ports: number[] = [];
    for (let i = 0; i < 200; i += 1) ports.push(await ownPort());

    // Linux reparte desde 32768 y macOS desde 49152: entre pedirlo y usarlo, `npm install` podría quedarse con él.
    expect(Math.max(...ports)).toBeLessThan(32_768);
    expect(Math.min(...ports)).toBeGreaterThanOrEqual(20_000);
    expect(new Set(ports).size).toBe(ports.length);
  });

  it("dos peticiones a la vez no reciben el mismo", async () => {
    const ports = await Promise.all(Array.from({ length: 50 }, () => ownPort()));

    expect(new Set(ports).size).toBe(ports.length);
  });

  it.each([HOST, "0.0.0.0"])("salta uno que ya usa otro programa en %s", async (host) => {
    const next = (await ownPort()) + 1;
    const other = createServer();
    // Si ya lo tenía otro programa, da igual: tampoco debe salir.
    const listening = once(other, "listening").catch(() => undefined);
    other.listen(next, host);
    await listening;

    expect(await ownPort()).toBeGreaterThan(next);
    other.close();
  });
});

describe("los servicios de la e2e con navegador", { timeout: 20_000 }, () => {
  let service: Service | undefined;
  let intruder: Server | undefined;

  afterEach(async () => {
    await service?.stop();
    intruder?.close();
    service = intruder = undefined;
  });

  it("si otro programa tiene el puerto, falla al arrancar y no le hace ninguna petición", async () => {
    let received = 0;
    const other = createServer((_req, res) => res.end("intruso"));
    other.on("connection", () => (received += 1));
    intruder = other;
    await new Promise<void>((resolve) => other.listen(0, HOST, resolve));

    await expect(start((other.address() as AddressInfo).port)).rejects.toThrow("EADDRINUSE");
    expect(received).toBe(0);
  });

  it("con el puerto libre responde el servicio, solo en esa dirección", async () => {
    const port = await ownPort();
    service = await start(port);

    expect(await (await fetch(`http://${HOST}:${port}`)).text()).toBe("propia");
    await expect(fetch(`http://[::1]:${port}`)).rejects.toThrow();
  });
});
