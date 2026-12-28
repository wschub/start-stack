import { redirect } from "next/navigation";
import { LoginPage } from "@/features/auth/components/login-page";
import { registrationOpen } from "@/server/auth-config";
import { firebaseWebConfig } from "@/server/env";
import { safeRedirect } from "@/server/safe-redirect";
import { readSessionIfPossible } from "@/server/session";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const destination = safeRedirect((await searchParams).from);
  const [session, open] = await Promise.all([readSessionIfPossible(), registrationOpen()]);
  if (session.status === "open") redirect(destination);
  return (
    <LoginPage
      firebase={firebaseWebConfig()}
      destination={destination}
      registrationOpen={open}
      notice={session.status === "rejected" ? session.why : undefined}
    />
  );
}
