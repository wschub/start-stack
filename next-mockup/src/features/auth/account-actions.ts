import {
  type Auth,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  type User,
} from "firebase/auth";
import { ApiError } from "@/lib/api/errors";
import { mutate } from "@/lib/api/mutate";
import { toAuthError } from "./firebase-errors";
import { type Credentials, type FirebaseWebConfig, withFirebase } from "./firebase-sign-in";

export interface Profile {
  firstName: string;
  lastName: string;
  /** También el idioma de los correos de Firebase. */
  locale: string;
}

/** `failure`: por qué no salió el correo de verificación, si no salió. */
export type Registration = { status: "registered" } | { status: "unverified"; failure?: unknown };

const codeOf = (error: unknown) => (error instanceof ApiError ? error.code : undefined);

/** Crea el usuario en la API. El correo y la cuenta salen del ID token, no del cuerpo. */
async function registerInApi(user: User, profile: Profile): Promise<void> {
  await mutate("POST", "/api/auth/register", { idToken: await user.getIdToken(), body: profile });
}

/** Crea la cuenta de Firebase o, si ya existe y la contraseña es la suya, entra para retomar el registro. */
async function openAccount(auth: Auth, { email, password }: Credentials): Promise<User> {
  try {
    return (await createUserWithEmailAndPassword(auth, email, password)).user;
  } catch (cause) {
    const error = toAuthError(cause);
    if (codeOf(error) !== "EMAIL_ALREADY_EXISTS") throw error;
    try {
      return (await signInWithEmailAndPassword(auth, email, password)).user;
    } catch (second) {
      // No es su contraseña, o la cuenta está inhabilitada: para quien se registra, ese correo está ocupado.
      const reason = toAuthError(second);
      throw ["INVALID_CREDENTIALS", "ACCOUNT_INACTIVE"].includes(codeOf(reason) ?? "")
        ? error
        : reason;
    }
  }
}

/** La cuenta en Firebase y el usuario en la API. Si la API falla, repetirlo con la misma contraseña lo retoma. */
export const startRegistration = (
  config: FirebaseWebConfig,
  credentials: Credentials,
  profile: Profile,
): Promise<Registration> =>
  withFirebase(config, async (auth) => {
    auth.languageCode = profile.locale;
    const user = await openAccount(auth, credentials);
    try {
      await registerInApi(user, profile);
      return { status: "registered" };
    } catch (error) {
      if (codeOf(error) !== "EMAIL_NOT_VERIFIED") throw error;
    }
    try {
      await sendEmailVerification(user);
      return { status: "unverified" };
    } catch (error) {
      return { status: "unverified", failure: toAuthError(error) };
    }
  });

/** Tras verificar el correo. Vuelve a entrar: durante la espera no se guardó ninguna credencial. */
export const finishRegistration = (
  config: FirebaseWebConfig,
  { email, password }: Credentials,
  profile: Profile,
): Promise<void> =>
  withFirebase(config, async (auth) => {
    const { user } = await signInWithEmailAndPassword(auth, email, password);
    await registerInApi(user, profile);
  });

export const resendVerification = (
  config: FirebaseWebConfig,
  { email, password }: Credentials,
  language: string,
): Promise<void> =>
  withFirebase(config, async (auth) => {
    auth.languageCode = language;
    const { user } = await signInWithEmailAndPassword(auth, email, password);
    await sendEmailVerification(user);
  });

/** Firebase envía el correo y aloja la página para elegir la contraseña. Este servidor no interviene. */
export async function requestPasswordReset(
  config: FirebaseWebConfig,
  email: string,
  language: string,
): Promise<void> {
  try {
    await withFirebase(config, async (auth) => {
      auth.languageCode = language;
      await sendPasswordResetEmail(auth, email);
    });
  } catch (error) {
    // Sin la protección contra enumeración, Firebase delata que no hay cuenta: aquí se responde igual.
    if (codeOf(error) !== "INVALID_CREDENTIALS") throw error;
  }
}
