import { PageHeader } from "@/components/layout/page-header";
import { PrivatePage } from "@/components/layout/private-page";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ProfileForm } from "@/features/profile/profile-form";
import { requestLanguage, translator } from "@/server/language";
import { requireSession } from "@/server/session";

function BadgeCard({ title, values }: { title: string; values: string[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        {values.length === 0 ? <span className="text-muted-foreground text-sm">—</span> : null}
        {values.map((value) => (
          <Badge key={value} variant="secondary">
            {value}
          </Badge>
        ))}
      </CardContent>
    </Card>
  );
}

/** Los datos de `GET /auth/me`. Cada persona edita solo los suyos: basta con tener sesión. */
export default async function ProfilePage() {
  const me = await requireSession("/profile");
  const { user, roles, permissions } = me;
  const t = await translator();
  const since = new Date(user.createdAt).toLocaleDateString(await requestLanguage(), {
    dateStyle: "long",
    timeZone: "UTC",
  });
  const rows: [string, string][] = [
    [t("profile.email"), user.email],
    [t("profile.status"), user.status],
    [t("profile.country"), user.countryDefault ?? "—"],
    [t("profile.phone"), user.mobilePhone ?? "—"],
    [t("profile.createdAt"), since],
  ];
  return (
    <PrivatePage me={me}>
      <PageHeader title={t("pages.profile.title")} description={t("pages.profile.description")} />
      <div className="grid max-w-3xl gap-4">
        <ProfileForm
          email={user.email}
          profile={{ firstName: user.firstName, lastName: user.lastName, locale: user.locale }}
        />
        <Card>
          <CardContent>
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
        <BadgeCard title={t("profile.roles")} values={roles} />
        <BadgeCard title={t("profile.permissions")} values={permissions} />
      </div>
    </PrivatePage>
  );
}
