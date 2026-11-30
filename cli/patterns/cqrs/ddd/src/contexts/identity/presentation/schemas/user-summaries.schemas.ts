import { z } from "zod";

/** Lo que `GET /users/summaries` acepta en la consulta. Igual que `GET /users`. */
export const listUserSummariesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100_000).optional(),
    pageSize: z.coerce.number().int().min(1).max(100).optional(),
    search: z.string().max(100).optional(),
  })
  .strict();
