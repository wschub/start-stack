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
/** Perfil propio editable: nunca el correo, el estado ni las credenciales. Sin campos, no hay nada que cambiar. */
export const updateMeSchema = z
  .object({
    firstName: z.string().max(200).optional(),
    lastName: z.string().max(200).optional(),
    countryDefault: z.string().max(10).nullable().optional(),
    mobilePhone: z.string().max(30).nullable().optional(),
    locale: z.string().max(10).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: "no_changes" });
