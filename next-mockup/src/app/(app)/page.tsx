import { AppShell } from "@/components/layout/app-shell";
import { PageHeader, PlaceholderCard } from "@/components/layout/page-header";
import { KpiGrid } from "@/features/dashboard/kpi-grid";
import { translator } from "@/server/language";
import { requireSession } from "@/server/session";

export default async function DashboardPage() {
  const { user, permissions } = await requireSession("/");
  const t = await translator();
  return (
    <AppShell user={user}>
      {permissions.length === 0 ? (
        // Cuenta recién registrada: existe, pero nadie le ha dado un rol todavía.
        <>
          <PageHeader title={t("pages.dashboard.title")} />
          <PlaceholderCard>
            <p className="text-foreground font-medium">{t("account.noPermissions.title")}</p>
            <p>{t("account.noPermissions.description")}</p>
          </PlaceholderCard>
        </>
      ) : (
        <>
          <PageHeader
            title={t("pages.dashboard.title")}
            description={t("pages.dashboard.description")}
          />
          <KpiGrid permissions={permissions} />
        </>
      )}
    </AppShell>
  );
}
