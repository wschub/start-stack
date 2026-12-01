import { ShieldCheck, UserCheck, UserX, Users } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useCan, useSession } from "@/app/hooks";
import { PageHeader, PlaceholderCard } from "@/components/layout/page-header";
import { KpiCard } from "../components/kpi-card";
import { useTotal } from "../hooks/use-total";

/** Los KPIs salen de `meta.total` de los listados: cada uno aparece solo si hay permiso para leerlo. */
export function DashboardPage() {
  const { t } = useTranslation();
  const can = useCan();
  const readUsers = can("users:read");
  const readRoles = can("roles:read");
  const hasNoPermissions = useSession((state) => state.permissions.length === 0);

  const users = useTotal("/users", undefined, readUsers);
  const active = useTotal("/users", { status: "ACTIVE" }, readUsers);
  const inactive = useTotal("/users", { status: "INACTIVE" }, readUsers);
  const roles = useTotal("/roles", undefined, readRoles);

  const kpi = (label: string, icon: typeof Users, query: typeof users) => (
    <KpiCard
      key={label}
      label={label}
      icon={icon}
      value={query.data}
      loading={query.isPending}
      failed={query.isError}
    />
  );

  if (hasNoPermissions) {
    // Cuenta recién registrada: existe, pero nadie le ha dado un rol todavía.
    return (
      <>
        <PageHeader title={t("pages.dashboard.title")} />
        <PlaceholderCard>
          <p className="text-foreground font-medium">{t("account.noPermissions.title")}</p>
          <p>{t("account.noPermissions.description")}</p>
        </PlaceholderCard>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={t("pages.dashboard.title")}
        description={t("pages.dashboard.description")}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {readUsers ? kpi(t("dashboard.kpi.users"), Users, users) : null}
        {readUsers ? kpi(t("dashboard.kpi.active"), UserCheck, active) : null}
        {readUsers ? kpi(t("dashboard.kpi.inactive"), UserX, inactive) : null}
        {readRoles ? kpi(t("dashboard.kpi.roles"), ShieldCheck, roles) : null}
      </div>
    </>
  );
}
