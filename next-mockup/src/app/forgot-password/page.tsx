import { redirect } from "next/navigation";
import { ForgotPasswordPage } from "@/features/auth/components/forgot-password-page";
import { firebaseWebConfig } from "@/server/env";
import { readSessionIfPossible } from "@/server/session";

export default async function Page() {
  if ((await readSessionIfPossible()).status === "open") redirect("/");
  return <ForgotPasswordPage firebase={firebaseWebConfig()} />;
}
