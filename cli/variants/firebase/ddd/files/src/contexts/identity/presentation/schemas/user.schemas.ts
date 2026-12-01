import { z } from "zod";
import type { ListSpec } from "../../../../shared/http/list-query.ts";

/**
 * Qué admite `GET /users`: ordenar por esos campos; filtrar por estado, rol (nombre) y fecha de alta;
 * `q` busca en correo, nombre y apellido. Todo lo demás es un 400.
 */
export const userListSpec: ListSpec = {
  sortable: ["createdAt", "updatedAt", "email", "firstName", "lastName", "status"],
  defaultSort: [{ field: "email", direction: "asc" }],
  filters: {
    status: { type: "enum", values: ["ACTIVE", "INACTIVE"] },
    role: { type: "string" },
    createdAt: { type: "date-range" },
  },
};

export const changeStatusSchema = z.object({ status: z.enum(["ACTIVE", "INACTIVE"]) }).strict();

/**
 * Perfil editable: nunca el correo (inmutable en la v1), el estado (tiene su ruta) ni credenciales. Un
 * cuerpo sin ningún campo no cambia nada y se rechaza.
 */
export const updateProfileSchema = z
  .object({
    firstName: z.string().max(200).optional(),
    lastName: z.string().max(200).optional(),
    countryDefault: z.string().max(10).nullable().optional(),
    mobilePhone: z.string().max(30).nullable().optional(),
    locale: z.string().max(10).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: "no_changes" });

/** Alta por un administrador: sin contraseña (el acceso se fija con el enlace de reseteo) y, si se piden, roles. */
export const createUserSchema = z
  .object({
    email: z.string().max(320),
    firstName: z.string().max(200),
    lastName: z.string().max(200),
    countryDefault: z.string().max(10).nullish(),
    mobilePhone: z.string().max(30).nullish(),
    locale: z.string().max(10).optional(),
    roleIds: z.array(z.string().max(64)).max(50).optional(),
  })
  .strict();
