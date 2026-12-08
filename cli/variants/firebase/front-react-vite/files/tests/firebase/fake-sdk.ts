import type { FirebaseSdk, FirebaseUser } from "@/features/auth/adapters/firebase-sdk";

export const firebaseError = (code: string) => Object.assign(new Error(code), { code });

/**
 * El SDK de Firebase de mentira: quién tiene sesión, qué token entrega y con qué error falla. Los tokens son
 * `<uid>-1`, `<uid>-2`…: cada renovación forzada da uno nuevo, como el de verdad.
 */
export function fakeSdk(options: { signedIn?: string; signInError?: string } = {}) {
  let uid = options.signedIn ?? null;
  let version = 1;
  const listeners: ((uid: string | null) => void)[] = [];
  const state = {
    signOuts: 0,
    forcedRenewals: 0,
    /** Si se define, pedir el token falla con este código. */
    tokenError: undefined as string | undefined,
  };

  const change = (next: string | null) => {
    uid = next;
    for (const listener of listeners) listener(uid);
  };
  const user = (id: string): FirebaseUser => ({
    uid: id,
    getIdToken: (forceRefresh) => {
      if (state.tokenError) return Promise.reject(firebaseError(state.tokenError));
      if (forceRefresh) {
        state.forcedRenewals += 1;
        version += 1;
      }
      return Promise.resolve(`${id}-${version}`);
    },
  });

  const sdk: FirebaseSdk = {
    currentUser: () => Promise.resolve(uid === null ? null : user(uid)),
    signIn: (email) => {
      if (options.signInError) return Promise.reject(firebaseError(options.signInError));
      change(email);
      return Promise.resolve();
    },
    signOut: () => {
      state.signOuts += 1;
      change(null);
      return Promise.resolve();
    },
    onUserChanged: (listener) => {
      listeners.push(listener);
      listener(uid);
    },
  };
  /** Lo que pasa en otra pestaña. */
  return { sdk, state, changeElsewhere: change };
}
