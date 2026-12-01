import { z } from "zod";

/** Los esquemas son estrictos: un campo desconocido se rechaza en vez de ignorarse. */
export const registerSchema = z
  .object({
    email: z.string().max(320),
    password: z.string().max(1024),
    firstName: z.string().max(200),
    lastName: z.string().max(200),
    countryDefault: z.string().max(10).nullish(),
    mobilePhone: z.string().max(30).nullish(),
    locale: z.string().max(10).optional(),
  })
  .strict();

export const loginSchema = z
  .object({
    email: z.string().max(320),
    password: z.string().max(1024),
  })
  .strict();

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

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().max(1024),
    newPassword: z.string().max(1024),
  })
  .strict();
