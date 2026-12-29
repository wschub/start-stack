import type { Metadata } from "next";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { ThemeProvider } from "@/components/theme-provider";
import { APP_NAME } from "@/config";
import { I18nProvider } from "@/i18n/i18n-provider";
import { requestLanguage } from "@/server/language";
import "@/index.css";

export const metadata: Metadata = { title: APP_NAME };

/** Aplica el tema guardado antes de que arranque React: evita el parpadeo. */
const THEME_SCRIPT = `try{var t=localStorage.getItem("theme");if(t==="dark"||((t===null||t==="system")&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){}`;

/** Aquí no va ningún dato de la persona: Next.js no vuelve a ejecutar los layouts al navegar entre páginas. */
export default async function RootLayout({ children }: { children: ReactNode }) {
  const language = await requestLanguage();
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang={language} suppressHydrationWarning>
      <head>
        <script
          nonce={nonce}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }}
        />
      </head>
      <body>
        <ThemeProvider>
          <I18nProvider language={language}>{children}</I18nProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
