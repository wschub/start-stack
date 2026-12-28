import { type AddressInfo, Server } from "node:net";

/**
 * Se carga en el proceso de la API antes que `src/main.ts` (ver `startApi`), solo en las pruebas. La API escucha en
 * 127.0.0.1, en un puerto que asigna el sistema en ese momento, y comunica su dirección al proceso que la arrancó.
 *
 * Elegir antes un puerto libre no basta: otro programa puede tomarlo entretanto, y en macOS se puede escuchar en
 * todas las interfaces aunque 127.0.0.1 ya sea de otro en ese puerto; las peticiones le llegarían a él.
 */
const listen = Server.prototype.listen as (this: Server, ...args: unknown[]) => Server;

Server.prototype.listen = function (this: Server, ...args: unknown[]) {
  if (typeof args[0] !== "number") return listen.apply(this, args);
  this.once("listening", () => {
    process.send?.({ url: `http://127.0.0.1:${(this.address() as AddressInfo).port}` });
  });
  return listen.call(this, { host: "127.0.0.1", port: 0 }, args.at(-1));
};
