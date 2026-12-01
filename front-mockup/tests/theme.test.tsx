import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "@/components/theme-provider";
import { useTheme } from "@/lib/theme/next-themes";

function Probe() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  return (
    <>
      <span data-testid="state">{`${theme}/${resolvedTheme}`}</span>
      <button onClick={() => setTheme("dark")}>oscuro</button>
      <button onClick={() => setTheme("light")}>claro</button>
    </>
  );
}

const original = window.matchMedia;
function systemPrefersDark(dark: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: dark,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}
afterEach(() => {
  window.matchMedia = original;
});

describe("tema (src/lib/theme)", () => {
  it("sin preferencia guardada sigue al sistema", () => {
    systemPrefersDark(true);
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("state")).toHaveTextContent("system/dark");
    expect(document.documentElement).toHaveClass("dark");
  });

  it("lo elegido se guarda, se aplica y gana al sistema", async () => {
    systemPrefersDark(true);
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );

    await userEvent.click(screen.getByRole("button", { name: "claro" }));

    await waitFor(() => expect(document.documentElement).not.toHaveClass("dark"));
    expect(localStorage.getItem("theme")).toBe("light");
  });

  it("al abrir lee lo guardado", () => {
    systemPrefersDark(false);
    localStorage.setItem("theme", "dark");
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("state")).toHaveTextContent("dark/dark");
  });

  it("no provoca el aviso de React por pintar un <script> (el motivo de no usar next-themes)", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );

    expect(error.mock.calls.flat().join(" ")).not.toMatch(/script tag/i);
    error.mockRestore();
  });
});
