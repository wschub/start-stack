import "server-only";
import type { z } from "zod";

/** Qué cuerpo admite una ruta. Sin esto, el cuerpo ni se lee. */
export interface BodySpec {
  schema: z.ZodType;
  /** En bytes, contados al leer: `Content-Length` lo escribe quien llama. */
  maxBytes: number;
}

export interface FieldIssue {
  field: string;
  code: string;
}

export type BodyResult =
  | { ok: true; json: string }
  | { ok: false; status: 400 | 408 | 413 | 415; code: string; errors?: FieldIssue[] };

const READ_TIMEOUT_MS = 10_000;
const JSON_TYPE = /^application\/json(?:\s*;\s*charset="?utf-8"?)?$/i;

type Bytes = { bytes: Uint8Array } | { failure: "too_large" | "timeout" };

async function readBytes(body: ReadableStream<Uint8Array> | null, max: number): Promise<Bytes> {
  if (!body) return { bytes: new Uint8Array() };
  const reader = body.getReader();
  let timedOut = false;
  // Cancelar hace que la lectura pendiente termine.
  const timer = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => undefined);
  }, READ_TIMEOUT_MS);
  try {
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (timedOut) return { failure: "timeout" };
      if (done) return { bytes: Buffer.concat(chunks) };
      size += value.byteLength;
      if (size > max) {
        void reader.cancel().catch(() => undefined);
        return { failure: "too_large" };
      }
      chunks.push(value);
    }
  } finally {
    clearTimeout(timer);
  }
}

/** Los mismos códigos que la API (`errors: [{ field, code }]`). Nombran el campo, nunca el valor recibido. */
function toFieldIssues({ issues }: z.ZodError): FieldIssue[] {
  return issues.flatMap((issue) => {
    const path = issue.path.map(String);
    if (issue.code === "unrecognized_keys") {
      return issue.keys.map((key) => ({
        field: [...path, key].join("."),
        code: "unrecognized_key",
      }));
    }
    return [{ field: path.join(".") || "body", code: issue.code }];
  });
}

/**
 * Lee y valida el cuerpo antes de molestar a la API. Lo que se reenvía es el objeto ya validado y vuelto a escribir, nunca
 * los bytes recibidos.
 */
export async function readBody(
  request: Request,
  { schema, maxBytes }: BodySpec,
): Promise<BodyResult> {
  const type = request.headers.get("content-type")?.trim() ?? "";
  // Comprimido, el límite de tamaño no diría nada.
  if (!JSON_TYPE.test(type) || request.headers.has("content-encoding")) {
    return { ok: false, status: 415, code: "UNSUPPORTED_MEDIA_TYPE" };
  }
  const tooLarge = { ok: false, status: 413, code: "PAYLOAD_TOO_LARGE" } as const;
  if (Number(request.headers.get("content-length")) > maxBytes) return tooLarge;

  const invalid = { ok: false, status: 400, code: "INVALID_JSON" } as const;
  let value: unknown;
  try {
    const read = await readBytes(request.body, maxBytes);
    if ("failure" in read) {
      return read.failure === "too_large"
        ? tooLarge
        : { ok: false, status: 408, code: "REQUEST_TIMEOUT" };
    }
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(read.bytes));
  } catch {
    // El error original podría citar un trozo del cuerpo.
    return invalid;
  }
  const result = schema.safeParse(value);
  if (result.success) return { ok: true, json: JSON.stringify(result.data) };
  return {
    ok: false,
    status: 400,
    code: "VALIDATION_ERROR",
    errors: toFieldIssues(result.error),
  };
}
