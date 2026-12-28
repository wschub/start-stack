import { redirect } from "next/navigation";
import { LoginPage } from "@/features/auth/components/login-page";
import { firebaseWebConfig } from "@/server/env";
import { safeRedirect } from "@/server/safe-redirect";
import { readSession, type Session } from "@/server/session";

/** La cookie puede haber caducado: solo la API lo sabe. Si no contesta, se puede entrar igualmente. */
const currentSession = (): Promise<Session> => readSession().catch(() => ({ status: "none" }));

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const destination = safeRedirect((await searchParams).from);
  const session = await currentSession();
  if (session.status === "open") redirect(destination);
  return (
    <LoginPage
      firebase={firebaseWebConfig()}
      destination={destination}
      notice={session.status === "rejected" ? session.why : undefined}
    />
  );
}
