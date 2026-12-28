// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LoginForm } from "@/features/auth/components/login-form";
import { LoginPage } from "@/features/auth/components/login-page";
import { createI18n } from "@/i18n";

const firebase = vi.hoisted(() => ({
  signIn: vi.fn(),
  signOut: vi.fn(),
  deleteApp: vi.fn(),
  initializeAuth: vi.fn(),
}));

vi.mock("firebase/app", () => ({
  initializeApp: () => ({ name: "app" }),
  deleteApp: firebase.deleteApp,
}));
vi.mock("firebase/auth", () => ({
  inMemoryPersistence: "solo-memoria",
  initializeAuth: firebase.initializeAuth,
  signInWithEmailAndPassword: firebase.signIn,
}));

const config = { apiKey: "k", authDomain: "d", projectId: "p" };
const messages: unknown[] = [];

beforeEach(() => {
  messages.length = 0;
  vi.stubGlobal(
    "BroadcastChannel",
    class {
      postMessage = (message: unknown) => messages.push(message);
      addEventListener = () => {};
      close = () => {};
    },
  );
  firebase.signOut.mockResolvedValue(undefined);
  firebase.deleteApp.mockReset().mockResolvedValue(undefined);
  firebase.initializeAuth.mockReset().mockReturnValue({ signOut: firebase.signOut });
  firebase.signIn.mockReset().mockResolvedValue({ user: { getIdToken: async () => "id-token" } });
});
afterEach(cleanup);

const show = (ui: ReactNode) =>
  render(<I18nextProvider i18n={createI18n("es")}>{ui}</I18nextProvider>);

async function submit() {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Correo electrónico"), "ana@example.com");
  await user.type(screen.getByLabelText("Contraseña"), "una-clave-larga");
  await user.click(screen.getByRole("button", { name: "Entrar" }));
}

describe("entrar", () => {
  it("cambia el ID token por la cookie y olvida la sesión de Firebase", async () => {
    const calls: [string, RequestInit][] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return Response.json({}, { status: 201 });
    });
    const onSuccess = vi.fn();
    show(<LoginForm firebase={config} onSuccess={onSuccess} />);
    await submit();

    await vi.waitFor(() => expect(onSuccess).toHaveBeenCalledOnce());
    expect(firebase.initializeAuth).toHaveBeenCalledWith(expect.anything(), {
      persistence: "solo-memoria",
    });
    expect(calls).toEqual([
      [
        "/api/auth/session",
        {
          method: "POST",
          cache: "no-store",
          headers: { "X-CSRF-Protection": "1", Authorization: "Bearer id-token" },
        },
      ],
    ]);
    expect(firebase.deleteApp).toHaveBeenCalledOnce();
    expect(messages).toEqual(["changed"]);
  });

  it.each([
    [403, "ACCOUNT_INACTIVE", /cuenta está inactiva/],
    [401, "USER_NOT_REGISTERED", /todavía no está registrada/],
    [429, "TOO_MANY_REQUESTS", /Demasiados intentos/],
    [502, "API_UNREACHABLE", /No se pudo conectar/],
  ])(
    "si la API responde %i %s, lo explica y también olvida Firebase",
    async (status, code, text) => {
      vi.stubGlobal("fetch", async () => Response.json({ code }, { status }));
      const onSuccess = vi.fn();
      show(<LoginForm firebase={config} onSuccess={onSuccess} />);
      await submit();

      expect(await screen.findByRole("alert")).toHaveTextContent(text);
      expect(onSuccess).not.toHaveBeenCalled();
      expect(firebase.deleteApp).toHaveBeenCalledOnce();
      expect(messages).toEqual([]);
    },
  );

  it("una contraseña equivocada no llega a la API", async () => {
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    firebase.signIn.mockRejectedValue({ code: "auth/invalid-credential" });
    show(<LoginForm firebase={config} onSuccess={vi.fn()} />);
    await submit();

    expect(await screen.findByRole("alert")).toHaveTextContent("Correo o contraseña incorrectos");
    expect(fetched).not.toHaveBeenCalled();
  });

  it("sin JavaScript, el formulario no pondría la contraseña en la dirección", () => {
    const { container } = show(<LoginForm firebase={config} onSuccess={vi.fn()} />);
    expect(container.querySelector("form")).toHaveAttribute("method", "post");
  });
});

describe("LoginPage", () => {
  it("dice por qué ya no vale la sesión", () => {
    show(<LoginPage firebase={config} destination="/" notice="expired" />);
    expect(screen.getByRole("status")).toHaveTextContent("Tu sesión ha terminado");
  });

  it("si falta la configuración de Firebase, nombra las variables", () => {
    show(<LoginPage firebase={{ missing: ["FIREBASE_WEB_API_KEY"] }} destination="/" />);
    expect(screen.getByRole("alert")).toHaveTextContent("FIREBASE_WEB_API_KEY");
  });
});
