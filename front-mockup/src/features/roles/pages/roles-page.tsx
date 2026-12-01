import { useTranslation } from "react-i18next";
import { PageHeader, PlaceholderCard } from "@/components/layout/page-header";

export function RolesPage() {
  const { t } = useTranslation();

  return (
    <>
      <PageHeader title={t("pages.roles.title")} description={t("pages.roles.description")} />
      <PlaceholderCard>{t("common.comingSoon")}</PlaceholderCard>
    </>
  );
}
