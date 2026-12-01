import { useTranslation } from "react-i18next";
import { PageHeader, PlaceholderCard } from "@/components/layout/page-header";

export function DashboardPage() {
  const { t } = useTranslation();

  return (
    <>
      <PageHeader
        title={t("pages.dashboard.title")}
        description={t("pages.dashboard.description")}
      />
      <PlaceholderCard>{t("common.comingSoon")}</PlaceholderCard>
    </>
  );
}
