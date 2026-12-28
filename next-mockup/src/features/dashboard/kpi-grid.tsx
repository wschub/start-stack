import "server-only";
import { type LucideIcon, ShieldCheck, UserCheck, Users, UserX } from "lucide-react";
import { Suspense } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { requestLanguage, translator } from "@/server/language";
import { apiGet } from "@/server/session";

/** El total de un listado sin traer filas: una página de 1 elemento y su `meta.total` (docs/list-contract.md). */
async function total(
  path: `/${string}`,
  filter: Record<string, string>,
): Promise<number | undefined> {
  try {
    const response = await apiGet(path, { page: "1", pageSize: "1", ...filter });
    if (!response.ok) return undefined;
    const { meta } = (await response.json()) as { meta?: { total?: unknown } };
    return typeof meta?.total === "number" ? meta.total : undefined;
  } catch {
    // Un indicador que falla no se lleva por delante la página.
    return undefined;
  }
}

async function Total({ path, filter }: { path: `/${string}`; filter: Record<string, string> }) {
  const value = await total(path, filter);
  if (value === undefined) {
    return <p className="text-destructive text-sm">{(await translator())("dashboard.error")}</p>;
  }
  return <p className="text-3xl font-bold">{value.toLocaleString(await requestLanguage())}</p>;
}

/** Cada indicador aparece solo si hay permiso para leerlo. Se piden a la vez y llegan cuando están. */
export async function KpiGrid({ permissions }: { permissions: string[] }) {
  const t = await translator();
  const kpis: {
    label: string;
    icon: LucideIcon;
    permission: string;
    path: `/${string}`;
    filter: Record<string, string>;
  }[] = [
    {
      label: t("dashboard.kpi.users"),
      icon: Users,
      permission: "users:read",
      path: "/users",
      filter: {},
    },
    {
      label: t("dashboard.kpi.active"),
      icon: UserCheck,
      permission: "users:read",
      path: "/users",
      filter: { "filter[status]": "ACTIVE" },
    },
    {
      label: t("dashboard.kpi.inactive"),
      icon: UserX,
      permission: "users:read",
      path: "/users",
      filter: { "filter[status]": "INACTIVE" },
    },
    {
      label: t("dashboard.kpi.roles"),
      icon: ShieldCheck,
      permission: "roles:read",
      path: "/roles",
      filter: {},
    },
  ];
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {kpis
        .filter(({ permission }) => permissions.includes(permission))
        .map(({ label, icon: Icon, path, filter }) => (
          <Card key={label} data-testid="kpi">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">{label}</CardTitle>
              <Icon className="text-muted-foreground size-4" />
            </CardHeader>
            <CardContent>
              <Suspense fallback={<Skeleton className="h-8 w-16" />}>
                <Total path={path} filter={filter} />
              </Suspense>
            </CardContent>
          </Card>
        ))}
    </div>
  );
}
