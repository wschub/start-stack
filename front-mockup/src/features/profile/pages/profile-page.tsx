import { useTranslation } from "react-i18next";
import { useAuthConfig } from "@/app/auth-config";
import { useSession } from "@/app/hooks";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ChangePasswordForm } from "../components/change-password-form";
import { ProfileForm } from "../components/profile-form";

/** Perfil de solo lectura: los datos de `GET /auth/me`. */
export function ProfilePage() {
  const { t, i18n } = useTranslation();
  const { user, roles, permissions } = useSession((state) => state);
  const { config } = useAuthConfig();
  if (!user) return null;

  const rows: [string, string][] = [
    [t("profile.email"), user.email],
    [t("profile.status"), user.status],
    [t("profile.country"), user.countryDefault ?? "—"],
    [t("profile.phone"), user.mobilePhone ?? "—"],
    [
      t("profile.createdAt"),
      new Date(user.createdAt).toLocaleDateString(i18n.resolvedLanguage, { dateStyle: "long" }),
    ],
  ];

  return (
    <>
      <PageHeader title={t("pages.profile.title")} description={t("pages.profile.description")} />
      <div className="grid max-w-3xl gap-4">
        <ProfileForm />
        {config.passwordChange ? <ChangePasswordForm /> : null}
        <Card>
          <CardContent className="pt-6">
            <dl className="grid gap-3 sm:grid-cols-[10rem_1fr]">
              {rows.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground text-sm">{label}</dt>
                  <dd className="text-sm font-medium">{value}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("profile.roles")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {roles.length === 0 ? <span className="text-muted-foreground text-sm">—</span> : null}
            {roles.map((role) => (
              <Badge key={role}>{role}</Badge>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("profile.permissions")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {permissions.length === 0 ? (
              <span className="text-muted-foreground text-sm">—</span>
            ) : null}
            {permissions.map((permission) => (
              <Badge key={permission} variant="secondary">
                {permission}
              </Badge>
            ))}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
