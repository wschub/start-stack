import { z } from "zod";

/** `{ value }`: el valor se valida contra el esquema del ajuste (cada uno tiene el suyo), no aquí. */
export const updateSettingSchema = z
  .object({ value: z.unknown() })
  .strict()
  .refine((body) => Object.hasOwn(body, "value"), { message: "value_required" });
