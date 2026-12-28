import { createServer } from "node:http";

/** Servidor mínimo para probar `startApi` sin la configuración de la API: escucha en PORT, como ella. */
createServer((_req, res) => res.end("propia")).listen(Number(process.env["PORT"]));
