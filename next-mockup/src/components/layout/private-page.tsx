import "server-only";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { MeResponse } from "@/lib/api/types";
import { translator } from "@/server/language";
import { AppShell } from "./app-shell";

/** Una página con sesión. De la persona solo llega al navegador lo que pinta el menú. */
export function PrivatePage({ me, children }: { me: MeResponse; children: ReactNode }) {
  const { firstName, lastName, email } = me.user;
  return (
    <AppShell user={{ firstName, lastName, email }} permissions={me.permissions}>
      {children}
    </AppShell>
  );
}

/** Lo que ve quien no tiene permiso para una página. */
export async function Forbidden() {
  const t = await translator();
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
      <p className="text-muted-foreground text-5xl font-semibold">403</p>
      <h1 className="text-2xl font-semibold tracking-tight">{t("pages.forbidden.title")}</h1>
      <p className="text-muted-foreground text-sm">{t("pages.forbidden.description")}</p>
      <Button asChild className="mt-2">
        <Link href="/" prefetch={false}>
          {t("pages.forbidden.back")}
        </Link>
      </Button>
    </div>
  );
}
