/**
 * Tema claro/oscuro/sistema, con la misma API (la parte que se usa) que el paquete `next-themes`.
 *
 * `next-themes` pinta un `<script>` dentro de un componente de React, y React 19 lo avisa en la consola
 * («Encountered a script tag while rendering React component»). Por eso el paquete no se usa: este
 * archivo lo sustituye (alias `next-themes` en vite.config.ts y tsconfig.json), de modo que el
 * `sonner.tsx` copiado de shadcn/ui, que lo importa, sigue sin editarse. Para evitar el parpadeo al
 * cargar, `index.html` aplica la clase `dark` con un script propio antes de que arranque React.
 */
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type Theme = "light" | "dark" | "system";

interface ThemeContextValue {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  /** El tema que se está aplicando de verdad (si el elegido es «system», el del sistema). */
  resolvedTheme: "light" | "dark";
  systemTheme: "light" | "dark";
  themes: Theme[];
}

const FALLBACK: ThemeContextValue = {
  theme: "system",
  setTheme: () => {},
  resolvedTheme: "light",
  systemTheme: "light",
  themes: ["light", "dark", "system"],
};

const ThemeContext = createContext<ThemeContextValue>(FALLBACK);

const QUERY = "(prefers-color-scheme: dark)";

function readStored(key: string, fallback: Theme): Theme {
  try {
    const value = localStorage.getItem(key);
    return value === "light" || value === "dark" || value === "system" ? value : fallback;
  } catch {
    return fallback;
  }
}

function systemPreference(): "light" | "dark" {
  return window.matchMedia(QUERY).matches ? "dark" : "light";
}

export interface ThemeProviderProps {
  children: ReactNode;
  defaultTheme?: Theme;
  storageKey?: string;
  enableSystem?: boolean;
  /** Se acepta por compatibilidad con next-themes; aquí el tema es siempre la clase `dark`. */
  attribute?: string;
  disableTransitionOnChange?: boolean;
}

export function ThemeProvider({
  children,
  defaultTheme = "system",
  storageKey = "theme",
  enableSystem = true,
}: ThemeProviderProps) {
  const [theme, setThemeState] = useState<Theme>(() => readStored(storageKey, defaultTheme));
  const [systemTheme, setSystemTheme] = useState<"light" | "dark">(systemPreference);

  useEffect(() => {
    const media = window.matchMedia(QUERY);
    const onChange = () => setSystemTheme(media.matches ? "dark" : "light");
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  // Otra pestaña cambió el tema.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === storageKey) setThemeState(readStored(storageKey, defaultTheme));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [storageKey, defaultTheme]);

  const resolvedTheme =
    theme === "system" && enableSystem ? systemTheme : theme === "dark" ? "dark" : "light";

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", resolvedTheme === "dark");
    root.style.colorScheme = resolvedTheme;
  }, [resolvedTheme]);

  const setTheme = useCallback(
    (next: Theme) => {
      setThemeState(next);
      try {
        localStorage.setItem(storageKey, next);
      } catch {
        // Sin almacenamiento: el tema dura lo que dure la página.
      }
    },
    [storageKey],
  );

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      setTheme,
      resolvedTheme,
      systemTheme,
      themes: enableSystem ? ["light", "dark", "system"] : ["light", "dark"],
    }),
    [theme, setTheme, resolvedTheme, systemTheme, enableSystem],
  );

  return <ThemeContext value={value}>{children}</ThemeContext>;
}

// Mismo archivo para el proveedor y el hook: es la API del paquete que sustituye.
// eslint-disable-next-line react-refresh/only-export-components
export function useTheme(): ThemeContextValue {
  return use(ThemeContext);
}
