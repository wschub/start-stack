import { Server } from "node:net";
import { HOST } from "./stack.ts";

/** Se carga en el proceso de la API antes que ella: `listen(puerto)` pasa a ser `listen({ host: HOST, port })`. */
const listen = Server.prototype.listen as (this: Server, ...args: unknown[]) => Server;

Server.prototype.listen = function (this: Server, port: unknown, ...rest: unknown[]) {
  if (typeof port !== "number") return listen.call(this, port, ...rest);
  return listen.call(this, { host: HOST, port }, rest.at(-1));
};
