import { randomUUID } from "node:crypto";
import { AppError } from "../../../../shared/errors/app-error.ts";
import { DEFAULT_LOCALE, type Locale, SUPPORTED_LOCALES } from "../../../../shared/i18n/locale.ts";
import { changedProps } from "../../../../shared/changed-props.ts";

export type UserStatus = "ACTIVE" | "INACTIVE";

export interface UserProps {
  publicId: string;
  email: string;
  /** Identidad en Firebase: es quien autentica; aquí solo se guarda su uid. */
  firebaseUid: string;
  /** sign_in_provider del token: password, google.com, ... */
  authProvider: string;
  firstName: string;
  lastName: string;
  countryDefault: string | null;
  mobilePhone: string | null;
  locale: Locale;
  status: UserStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewUserInput {
  email: string;
  /** Identidad en Firebase: es quien autentica; aquí solo se guarda su uid. */
  firebaseUid: string;
  /** sign_in_provider del token: password, google.com, ... */
  authProvider: string;
  firstName: string;
  lastName: string;
  countryDefault?: string | null;
  mobilePhone?: string | null;
  locale?: string;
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
// Firebase limita el uid a 128 caracteres.
const MAX_FIREBASE_UID = 128;
const MAX_PROVIDER = 64;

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

function normalizeIdentity(value: string, field: string, max: number): string {
  const identity = value.trim();
  if (identity.length === 0 || identity.length > max) throw invalid("INVALID_IDENTITY", field);
  return identity;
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
  readonly firebaseUid: string;
  readonly authProvider: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly countryDefault: string | null;
  readonly mobilePhone: string | null;
  readonly locale: Locale;
  readonly status: UserStatus;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  /** Cómo estaba al leerlo o crearlo: con esto se sabe qué ha cambiado. */
  readonly #original: UserProps;

  private constructor(props: UserProps, original: UserProps = props) {
    this.publicId = props.publicId;
    this.email = props.email;
    this.firebaseUid = props.firebaseUid;
    this.authProvider = props.authProvider;
    this.firstName = props.firstName;
    this.lastName = props.lastName;
    this.countryDefault = props.countryDefault;
    this.mobilePhone = props.mobilePhone;
    this.locale = props.locale;
    this.status = props.status;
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
      firebaseUid: normalizeIdentity(input.firebaseUid, "firebaseUid", MAX_FIREBASE_UID),
      authProvider: normalizeIdentity(input.authProvider, "authProvider", MAX_PROVIDER),
      firstName: normalizeName(input.firstName, "firstName"),
      lastName: normalizeName(input.lastName, "lastName"),
      countryDefault: normalizeCountry(input.countryDefault),
      mobilePhone: normalizePhone(input.mobilePhone),
      locale: normalizeLocale(input.locale),
      status: "ACTIVE",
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

  /** Lo que ha cambiado desde que se leyó. El repositorio guarda solo esto. */
  changes(): Partial<UserProps> {
    return changedProps(this.#original, this.toProps());
  }

  toProps(): UserProps {
    return {
      publicId: this.publicId,
      email: this.email,
      firebaseUid: this.firebaseUid,
      authProvider: this.authProvider,
      firstName: this.firstName,
      lastName: this.lastName,
      countryDefault: this.countryDefault,
      mobilePhone: this.mobilePhone,
      locale: this.locale,
      status: this.status,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}
