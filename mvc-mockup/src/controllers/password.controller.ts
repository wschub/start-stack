import type { RequestHandler } from "express";
import { parseBody } from "../lib/http/validate.ts";
import type { PasswordService } from "../services/password.service.ts";
import { forgotPasswordSchema, resetPasswordSchema } from "../schemas/password.schemas.ts";

export interface PasswordControllerDeps {
  password: PasswordService;
}

export function createPasswordController(deps: PasswordControllerDeps) {
  /** Siempre 202 y sin cuerpo: la respuesta no revela si el correo está registrado. */
  const forgot: RequestHandler = async (req, res) => {
    await deps.password.requestReset(parseBody(forgotPasswordSchema, req.body));
    res.status(202).end();
  };

  const reset: RequestHandler = async (req, res) => {
    const body = parseBody(resetPasswordSchema, req.body);
    await deps.password.resetPassword(
      "token" in body
        ? { method: "link", token: body.token, password: body.password }
        : { method: "code", email: body.email, code: body.code, password: body.password },
    );
    res.status(204).end();
  };

  return { forgot, reset };
}
