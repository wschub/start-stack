import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { type ApiProcess, startApi } from "../helpers/server-process.ts";

function listen(server: Server, port: number, host: string): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, resolve);
  });
}

describe("startApi no habla con otros programas", { timeout: 30_000 }, () => {
  let api: ApiProcess | undefined;
  const servers: Server[] = [];

  afterEach(async () => {
    await api?.stop();
    api = undefined;
    for (const server of servers.splice(0)) {
      server.closeAllConnections();
      server.close();
    }
  });

  it("con otro programa en ese puerto, en 127.0.0.1 y en ::1, responde la API y él no recibe nada", async () => {
    let received = 0;
    const intruder = () => {
      const server = createServer((_req, res) => {
        received += 1;
        res.writeHead(403).end("intruso");
      });
      server.on("connection", () => (received += 1));
      servers.push(server);
      return server;
    };
    const first = intruder();
    await listen(first, 0, "127.0.0.1");
    const { port } = first.address() as AddressInfo;
    await listen(intruder(), port, "::1").catch((error: NodeJS.ErrnoException) => {
      // Una máquina sin IPv6 no tiene ::1 que ocupar.
      if (error.code !== "EADDRNOTAVAIL" && error.code !== "EAFNOSUPPORT") throw error;
    });

    api = await startApi({ PORT: String(port) }, "tests/helpers/own-answer.ts");
    const response = await fetch(await api.url());

    expect(await response.text()).toBe("propia");
    expect(received).toBe(0);
  });

  it("mientras la API está en marcha, nadie más puede ocupar su dirección", async () => {
    api = await startApi({ PORT: "1" }, "tests/helpers/own-answer.ts");
    const { hostname, port } = new URL(await api.url());
    const late = createServer();

    await expect(listen(late, Number(port), hostname)).rejects.toMatchObject({
      code: "EADDRINUSE",
    });
  });
});
