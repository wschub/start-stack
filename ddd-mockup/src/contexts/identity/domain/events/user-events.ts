import type { DomainEvent } from "../../../../shared/domain/domain-event.ts";
import type { Locale } from "../../../../shared/i18n/locale.ts";

/**
 * Los eventos de usuario llevan el estado completo que necesita quien los consume (el modelo de lectura,
 * por ejemplo), así que nadie tiene que volver a leer el agregado para saber qué cambió.
 */
export interface UserRegistered extends DomainEvent {
  readonly name: "user.registered";
  readonly userId: string;
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly status: "ACTIVE" | "INACTIVE";
  readonly locale: Locale;
}

export interface UserPasswordChanged extends DomainEvent {
  readonly name: "user.password_changed";
  readonly userId: string;
}

export interface UserStatusChanged extends DomainEvent {
  readonly name: "user.status_changed";
  readonly userId: string;
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly status: "ACTIVE" | "INACTIVE";
}

/** Cambió el perfil (nombre, apellido, país, teléfono o idioma). Lleva el estado completo, como los demás. */
export interface UserProfileUpdated extends DomainEvent {
  readonly name: "user.profile_updated";
  readonly userId: string;
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly status: "ACTIVE" | "INACTIVE";
}
