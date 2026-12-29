import { randomUUID } from "node:crypto";
import { AppError } from "../../../../shared/errors/app-error.ts";
import { DEFAULT_LOCALE, type Locale, SUPPORTED_LOCALES } from "../../../../shared/i18n/locale.ts";
import { changedProps } from "../../../../shared/changed-props.ts";

export type UserStatus = "ACTIVE" | "INACTIVE";

export interface UserProps {
  publicId: string;
  email: string;
  passwordHash: string;
  firstName: string;
  lastName: string;
  countryDefault: string | null;
  mobilePhone: string | null;
  locale: Locale;
  status: UserStatus;
  /** La contraseña actual la fijó otra persona: debe cambiarla antes de usar el resto de la API. */
  mustChangePassword: boolean;
  /** Último cambio de contraseña (null si nunca se ha cambiado): los access tokens anteriores no valen. */
  passwordChangedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewUserInput {
  email: string;
  passwordHash: string;
  firstName: string;
  lastName: string;
  countryDefault?: string | null;
  mobilePhone?: string | null;
  locale?: string;
  /** `true` cuando la contraseña inicial la eligió quien da el alta. */
  mustChangePassword?: boolean;
}

/** Lo que una persona puede cambiar de su perfil. El correo no está aquí: es inmutable en v1. */
export interface ProfileChanges {
  firstName?: string | undefined;
  lastName?: string | undefined;
  /** `null` borra el valor; `undefined` lo deja como está. */
  countryDefault?: string | null | undefined;
  mobilePhone?: string | null | undefined;
  locale?: string | undefined;
}

export interface UserFactoryOptions {
  generateId?: () => string;
  now?: () => Date;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COUNTRY = /^[A-Z]{2}$/;
const E164 = /^\+[1-9]\d{6,14}$/;
const MAX_EMAIL = 254;
const MAX_NAME = 100;

function invalid(code: string, field: string): AppError {
  return new AppError("validation", { code, details: { field } });
}

function normalizeEmail(value: string): string {
  const email = value.trim().toLowerCase();
  if (email.length > MAX_EMAIL || !EMAIL.test(email)) throw invalid("INVALID_EMAIL", "email");
  return email;
}

function normalizeName(value: string, field: string): string {
  const name = value.trim();
  if (name.length === 0 || name.length > MAX_NAME) throw invalid("INVALID_NAME", field);
  return name;
}

function normalizeCountry(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const country = value.trim().toUpperCase();
  if (!COUNTRY.test(country)) throw invalid("INVALID_COUNTRY", "countryDefault");
  return country;
}

function normalizePhone(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const phone = value.trim();
  if (!E164.test(phone)) throw invalid("INVALID_PHONE", "mobilePhone");
  return phone;
}

function normalizeLocale(value: string | undefined): Locale {
  if (value === undefined) return DEFAULT_LOCALE;
  const locale = SUPPORTED_LOCALES.find((supported) => supported === value);
  if (!locale) throw invalid("INVALID_LOCALE", "locale");
  return locale;
}

export class User {
  readonly publicId: string;
  readonly email: string;
  readonly passwordHash: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly countryDefault: string | null;
  readonly mobilePhone: string | null;
  readonly locale: Locale;
  readonly status: UserStatus;
  readonly mustChangePassword: boolean;
  readonly passwordChangedAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  /** Cómo estaba al leerlo o crearlo: con esto se sabe qué ha cambiado. */
  readonly #original: UserProps;

  private constructor(props: UserProps, original: UserProps = props) {
    this.publicId = props.publicId;
    this.email = props.email;
    this.passwordHash = props.passwordHash;
    this.firstName = props.firstName;
    this.lastName = props.lastName;
    this.countryDefault = props.countryDefault;
    this.mobilePhone = props.mobilePhone;
    this.locale = props.locale;
    this.status = props.status;
    this.mustChangePassword = props.mustChangePassword;
    this.passwordChangedAt = props.passwordChangedAt;
    this.createdAt = props.createdAt;
    this.updatedAt = props.updatedAt;
    this.#original = original;
    Object.freeze(this);
  }

  static create(input: NewUserInput, options: UserFactoryOptions = {}): User {
    const generateId = options.generateId ?? randomUUID;
    const now = (options.now ?? (() => new Date()))();
    return new User({
      publicId: generateId(),
      email: normalizeEmail(input.email),
      passwordHash: input.passwordHash,
      firstName: normalizeName(input.firstName, "firstName"),
      lastName: normalizeName(input.lastName, "lastName"),
      countryDefault: normalizeCountry(input.countryDefault),
      mobilePhone: normalizePhone(input.mobilePhone),
      locale: normalizeLocale(input.locale),
      status: "ACTIVE",
      mustChangePassword: input.mustChangePassword ?? false,
      passwordChangedAt: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  static restore(props: UserProps): User {
    return new User(props);
  }

  isActive(): boolean {
    return this.status === "ACTIVE";
  }

  deactivate(now: () => Date = () => new Date()): User {
    return new User({ ...this.toProps(), status: "INACTIVE", updatedAt: now() }, this.#original);
  }

  activate(now: () => Date = () => new Date()): User {
    return new User({ ...this.toProps(), status: "ACTIVE", updatedAt: now() }, this.#original);
  }

  /** Cambia solo los campos indicados, con las mismas reglas que al crear. No toca el correo ni el estado. */
  updateProfile(changes: ProfileChanges, now: () => Date = () => new Date()): User {
    const current = this.toProps();
    return new User(
      {
        ...current,
        firstName:
          changes.firstName === undefined
            ? current.firstName
            : normalizeName(changes.firstName, "firstName"),
        lastName:
          changes.lastName === undefined
            ? current.lastName
            : normalizeName(changes.lastName, "lastName"),
        countryDefault:
          changes.countryDefault === undefined
            ? current.countryDefault
            : normalizeCountry(changes.countryDefault),
        mobilePhone:
          changes.mobilePhone === undefined
            ? current.mobilePhone
            : normalizePhone(changes.mobilePhone),
        locale: changes.locale === undefined ? current.locale : normalizeLocale(changes.locale),
        updatedAt: now(),
      },
      this.#original,
    );
  }

  /**
   * Nueva contraseña elegida por la propia persona: ya no tiene que cambiarla y se anota cuándo, para que
   * los access tokens emitidos antes dejen de valer.
   */
  changePassword(passwordHash: string, now: () => Date = () => new Date()): User {
    const at = now();
    return new User(
      {
        ...this.toProps(),
        passwordHash,
        mustChangePassword: false,
        passwordChangedAt: at,
        updatedAt: at,
      },
      this.#original,
    );
  }

  /** Lo que ha cambiado desde que se leyó. El repositorio guarda solo esto. */
  changes(): Partial<UserProps> {
    return changedProps(this.#original, this.toProps());
  }

  toProps(): UserProps {
    return {
      publicId: this.publicId,
      email: this.email,
      passwordHash: this.passwordHash,
      firstName: this.firstName,
      lastName: this.lastName,
      countryDefault: this.countryDefault,
      mobilePhone: this.mobilePhone,
      locale: this.locale,
      status: this.status,
      mustChangePassword: this.mustChangePassword,
      passwordChangedAt: this.passwordChangedAt,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}
