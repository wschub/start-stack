import { z } from "zod";

const profileFields = {
  firstName: z.string().max(200),
  lastName: z.string().max(200),
  countryDefault: z.string().max(10).nullish(),
  mobilePhone: z.string().max(30).nullish(),
  locale: z.string().max(10).optional(),
};

/**
 * Los esquemas son estrictos: un campo desconocido se rechaza en vez de ignorarse. El correo, el uid y
 * el proveedor salen del token, nunca del cuerpo.
 */
export const registerSchema = z.object(profileFields).strict();

/** Alta por un administrador: sin contraseña, el acceso se fija con el enlace de reset. */
export const createUserSchema = z
  .object({
    email: z.string().max(320),
    ...profileFields,
    roleIds: z.array(z.string().max(64)).max(50).optional(),
  })
  .strict();
