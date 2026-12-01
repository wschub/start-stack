import type { ReactNode } from "react";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { APP_NAME } from "@/config";

/** El marco de las pantallas públicas (entrar, registrarse, recuperar): centrado, con idioma y tema. */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex min-h-svh w-full items-center justify-center p-6 md:p-10">
      <div className="absolute top-4 right-4 flex gap-1">
        <LanguageSwitcher />
        <ThemeToggle />
      </div>
      <div className="flex w-full max-w-sm flex-col gap-6">
        <p className="text-center text-lg font-semibold">{APP_NAME}</p>
        {children}
      </div>
    </div>
  );
}
