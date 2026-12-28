import { redirect } from "next/navigation";
import { RegisterPage } from "@/features/auth/components/register-page";
import { registrationOpen } from "@/server/auth-config";
import { firebaseWebConfig } from "@/server/env";
import { readSessionIfPossible } from "@/server/session";

export default async function Page() {
  const [session, open] = await Promise.all([readSessionIfPossible(), registrationOpen()]);
  if (session.status === "open") redirect("/");
  if (!open) redirect("/login");
  return <RegisterPage firebase={firebaseWebConfig()} />;
}
