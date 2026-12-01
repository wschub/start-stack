import type { LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

interface KpiCardProps {
  label: string;
  icon: LucideIcon;
  value: number | undefined;
  loading: boolean;
  failed: boolean;
}

export function KpiCard({ label, icon: Icon, value, loading, failed }: KpiCardProps) {
  const { t, i18n } = useTranslation();

  return (
    <Card data-testid="kpi">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium">{label}</CardTitle>
        <Icon className="text-muted-foreground size-4" />
      </CardHeader>
      <CardContent>
        {loading ? (
          <Skeleton className="h-8 w-16" />
        ) : failed ? (
          <p className="text-destructive text-sm">{t("dashboard.error")}</p>
        ) : (
          <p className="text-3xl font-bold">{(value ?? 0).toLocaleString(i18n.resolvedLanguage)}</p>
        )}
      </CardContent>
    </Card>
  );
}
