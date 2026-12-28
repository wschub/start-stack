import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import { vi } from "vitest";
import { Toaster } from "@/components/ui/sonner";
import { createI18n } from "@/i18n";
import { setBrowserI18n } from "@/i18n/browser";

export interface Call {
  method?: string;
  url: string;
  body: unknown;
}

/** Lo que jsdom no trae, y un `fetch` que apunta lo que se le pide. */
export function fakeBrowser(answer: () => Response | Promise<Response>): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = () => {};
      unobserve = () => {};
      disconnect = () => {};
    },
  );
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.stubGlobal("fetch", async (url: string, { method, body }: RequestInit) => {
    calls.push({ method, url, body: body === undefined ? undefined : JSON.parse(String(body)) });
    return answer();
  });
  return calls;
}

export function show(ui: ReactNode) {
  const i18n = createI18n("es");
  setBrowserI18n(i18n);
  return render(
    <I18nextProvider i18n={i18n}>
      {ui}
      <Toaster />
    </I18nextProvider>,
  );
}
