import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";

export function NotFoundPage() {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
      <p className="text-muted-foreground text-5xl font-semibold">404</p>
      <h1 className="text-2xl font-semibold tracking-tight">{t("pages.notFound.title")}</h1>
      <p className="text-muted-foreground text-sm">{t("pages.notFound.description")}</p>
      <Button asChild className="mt-2">
        <Link to="/">{t("pages.notFound.back")}</Link>
      </Button>
    </div>
  );
}
