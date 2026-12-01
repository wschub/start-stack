import type { ComponentProps } from "react";
import { ThemeProvider as NextThemesProvider } from "@/lib/theme/next-themes";

/** Tema claro/oscuro/sistema: pone la clase `dark` en <html> y recuerda la elección en localStorage. */
export function ThemeProvider({ children, ...props }: ComponentProps<typeof NextThemesProvider>) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      storageKey="theme"
      {...props}
    >
      {children}
    </NextThemesProvider>
  );
}
