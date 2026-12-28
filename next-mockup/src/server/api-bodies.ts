import "server-only";
import { z } from "zod";

/**
 * Los cuerpos que admite `/api`, con los campos que usa esta web y las mismas reglas que la API. Son estrictos: un campo que no
 * esté aquí se rechaza. Si tu API admite uno más, añádelo también aquí.
 */
export const registerBody = z
  .object({
    firstName: z.string().max(200),
    lastName: z.string().max(200),
    locale: z.string().max(10).optional(),
  })
  .strict();
