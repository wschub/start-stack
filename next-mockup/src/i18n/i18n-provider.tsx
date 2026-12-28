"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { I18nextProvider } from "react-i18next";
import { setBrowserI18n } from "@/i18n/browser";
import { createI18n, LANGUAGE_COOKIE, type Language } from "@/i18n";

const ONE_YEAR = 60 * 60 * 24 * 365;

export function I18nProvider({ language, children }: { language: Language; children: ReactNode }) {
  const [instance] = useState(() => createI18n(language));
  const router = useRouter();

  useEffect(() => setBrowserI18n(instance), [instance]);

  useEffect(() => {
    const onChange = (next: string) => {
      document.cookie = `${LANGUAGE_COOKIE}=${next}; path=/; max-age=${ONE_YEAR}; samesite=lax`;
      document.documentElement.lang = next;
      // Lo que pintó el servidor se vuelve a pedir, ya en el idioma nuevo.
      router.refresh();
    };
    instance.on("languageChanged", onChange);
    return () => instance.off("languageChanged", onChange);
  }, [instance, router]);

  return <I18nextProvider i18n={instance}>{children}</I18nextProvider>;
}
