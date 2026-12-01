import { useTranslation } from "react-i18next";
import { PageHeader, PlaceholderCard } from "@/components/layout/page-header";

export function UsersPage() {
  const { t } = useTranslation();

  return (
    <>
      <PageHeader title={t("pages.users.title")} description={t("pages.users.description")} />
      <PlaceholderCard>{t("common.comingSoon")}</PlaceholderCard>
    </>
  );
}
