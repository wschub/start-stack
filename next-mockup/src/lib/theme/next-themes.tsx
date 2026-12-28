"use client";

/**
 * Tema claro/oscuro/sistema, con la misma API que usa el frontend de React. Aquí además se pinta en el servidor, que no sabe
 * el tema: allí vale el de por defecto, y el script del layout pone la clase `dark` antes de que arranque React.
 */
import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useSyncExternalStore,
} from "react";

export type Theme = "light" | "dark" | "system";

interface ThemeContextValue {
  theme: Theme;
  setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextValue>({ theme: "system", setTheme: () => {} });

const QUERY = "(prefers-color-scheme: dark)";
/** Aviso propio: `storage` solo llega a las demás pestañas. */
const CHANGED = "theme-changed";

function read(key: string, fallback: Theme): Theme {
  try {
    const value = localStorage.getItem(key);
    return value === "light" || value === "dark" || value === "system" ? value : fallback;
  } catch {
    return fallback;
  }
}

function subscribe(listener: () => void): () => void {
  window.addEventListener("storage", listener);
  window.addEventListener(CHANGED, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(CHANGED, listener);
  };
}

export interface ThemeProviderProps {
  children: ReactNode;
  defaultTheme?: Theme;
  storageKey?: string;
  /** Se aceptan por compatibilidad con el paquete `next-themes`; aquí no cambian nada. */
  enableSystem?: boolean;
  attribute?: string;
  disableTransitionOnChange?: boolean;
}

export function ThemeProvider({
  children,
  defaultTheme = "system",
  storageKey = "theme",
}: ThemeProviderProps) {
  const theme = useSyncExternalStore(
    subscribe,
    () => read(storageKey, defaultTheme),
    () => defaultTheme,
  );

  useEffect(() => {
    const media = window.matchMedia(QUERY);
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && media.matches);
      document.documentElement.classList.toggle("dark", dark);
      document.documentElement.style.colorScheme = dark ? "dark" : "light";
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);

  const setTheme = useCallback(
    (next: Theme) => {
      try {
        localStorage.setItem(storageKey, next);
      } catch {
        // Sin almacenamiento no hay dónde recordarlo.
      }
      window.dispatchEvent(new Event(CHANGED));
    },
    [storageKey],
  );

  return <ThemeContext value={{ theme, setTheme }}>{children}</ThemeContext>;
}

export const useTheme = (): ThemeContextValue => use(ThemeContext);
