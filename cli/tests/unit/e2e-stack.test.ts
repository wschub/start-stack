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
