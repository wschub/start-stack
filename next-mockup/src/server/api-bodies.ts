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

export const createUserBody = z
  .object({
    email: z.string().max(320),
    firstName: z.string().max(200),
    lastName: z.string().max(200),
    roleIds: z.array(z.string().max(64)).max(50).optional(),
  })
  .strict();

export const updateUserBody = z
  .object({
    firstName: z.string().max(200).optional(),
    lastName: z.string().max(200).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: "no_changes" });

export const userStatusBody = z.object({ status: z.enum(["ACTIVE", "INACTIVE"]) }).strict();

/** Reemplaza todos los roles de la persona. */
export const userRolesBody = z.object({ roleIds: z.array(z.string().max(64)).max(100) }).strict();
