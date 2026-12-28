import Link from "next/link";
import { translator } from "@/server/language";

export default async function NotFoundPage() {
  const t = await translator();
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-semibold">{t("pages.notFound.title")}</h1>
      <p className="text-muted-foreground">{t("pages.notFound.description")}</p>
      <Link href="/" prefetch={false} className="underline">
        {t("pages.notFound.back")}
      </Link>
    </main>
  );
}
