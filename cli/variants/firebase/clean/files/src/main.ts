import type { Server } from "node:http";
import { composeApp } from "./composition.ts";
import { type Env, EnvError, loadEnv, productionWarnings } from "./config/env.ts";
import { startServer } from "./frameworks/express/start-server.ts";
// start-stack:imports

function readEnv(): Env {
  try {
    return loadEnv();
  } catch (error) {
    if (error instanceof EnvError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
}

const env = readEnv();
const composed = composeApp(env);
const { app, logger, shutdown } = composed;
for (const { variable, message } of productionWarnings(env)) {
  logger.warn({ variable }, `${variable} ${message}`);
}

try {
  await composed.checkIdentityCredentials();
} catch (error) {
  console.error(error instanceof Error ? error.message : "the Firebase credentials are not usable");
  await shutdown();
  process.exit(1);
}

let server: Server;
try {
  server = await startServer(app, env.PORT);
} catch (error) {
  logger.fatal({ err: error }, "could not start the server");
  process.exit(1);
}
logger.info({ port: env.PORT }, "API listening");

// start-stack:workers

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    // start-stack:stop
    server.close(() => {
      void shutdown().finally(() => process.exit(0));
    });
  });
}
