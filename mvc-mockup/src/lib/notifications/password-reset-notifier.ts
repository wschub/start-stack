import type { Locale } from "../i18n/locale.ts";

export interface PasswordResetMessage {
  email: string;
  firstName: string;
  locale: Locale;
  /** "link": enlace largo; "code": código corto que el usuario escribe. */
  method: "link" | "code";
  /** Token del enlace o código, en claro. Solo debe llegar al dueño de la cuenta. */
  secret: string;
  expiresAt: Date;
}

/** Hace llegar al usuario el enlace o el código de recuperación (correo, SMS…). */
export interface PasswordResetNotifier {
  notify(message: PasswordResetMessage): Promise<void>;
}
