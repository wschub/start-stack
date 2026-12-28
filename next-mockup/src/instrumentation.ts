/**
 * Al arrancar el servidor: con la configuración mal, el proceso termina. Si solo fallara aquí, Next.js seguiría en marcha,
 * diciendo que está listo y respondiendo 500 a todo.
 */
export async function register(): Promise<void> {
  const { env } = await import("@/server/env");
  try {
    env();
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Invalid configuration");
    process.exit(1);
  }
}
