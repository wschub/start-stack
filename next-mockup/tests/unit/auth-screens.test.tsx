// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LoginForm } from "@/features/auth/components/login-form";
import { LoginPage } from "@/features/auth/components/login-page";
import { ForgotForm } from "@/features/auth/components/forgot-password-page";
import { RegisterPage } from "@/features/auth/components/register-page";
import { createI18n } from "@/i18n";
import { setBrowserI18n } from "@/i18n/browser";

const firebase = vi.hoisted(() => ({
  signIn: vi.fn(),
  signOut: vi.fn(),
  deleteApp: vi.fn(),
  initializeAuth: vi.fn(),
  create: vi.fn(),
  verify: vi.fn(),
  reset: vi.fn(),
}));

vi.mock("firebase/app", () => ({
  initializeApp: () => ({ name: "app" }),
  deleteApp: firebase.deleteApp,
}));
vi.mock("firebase/auth", () => ({
  inMemoryPersistence: "solo-memoria",
  initializeAuth: firebase.initializeAuth,
  signInWithEmailAndPassword: firebase.signIn,
  createUserWithEmailAndPassword: firebase.create,
  sendEmailVerification: firebase.verify,
  sendPasswordResetEmail: firebase.reset,
}));

const config = { apiKey: "k", authDomain: "d", projectId: "p" };
const messages: unknown[] = [];
let auth: { signOut: unknown; languageCode: string | null };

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
  auth = { signOut: firebase.signOut, languageCode: null };
  firebase.initializeAuth.mockReset().mockReturnValue(auth);
  firebase.create.mockReset().mockResolvedValue({ user: { getIdToken: async () => "id-nuevo" } });
  firebase.verify.mockReset().mockResolvedValue(undefined);
  firebase.reset.mockReset().mockResolvedValue(undefined);
  firebase.signIn.mockReset().mockResolvedValue({ user: { getIdToken: async () => "id-token" } });
});
afterEach(cleanup);

function show(ui: ReactNode) {
  const i18n = createI18n("es");
  setBrowserI18n(i18n);
  return render(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>);
}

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
    show(<LoginPage firebase={config} destination="/" registrationOpen={false} notice="expired" />);
    expect(screen.getByRole("status")).toHaveTextContent("Tu sesión ha terminado");
  });

  it("si falta la configuración de Firebase, nombra las variables", () => {
    show(
      <LoginPage
        firebase={{ missing: ["FIREBASE_WEB_API_KEY"] }}
        destination="/"
        registrationOpen
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("FIREBASE_WEB_API_KEY");
  });
});

describe("LoginPage: enlaces", () => {
  it.each([true, false])("ofrece registrarse solo si está abierto (%s)", (open) => {
    show(<LoginPage firebase={config} destination="/" registrationOpen={open} />);
    expect(screen.queryAllByRole("link", { name: "Crea una" })).toHaveLength(open ? 1 : 0);
    expect(screen.getByRole("link", { name: /Olvidaste/ })).toHaveAttribute(
      "href",
      "/forgot-password",
    );
  });
});

describe("registro", () => {
  const PASSWORD = "una-clave-larga-1";
  let calls: { url: string; headers: Record<string, string>; body: unknown }[];
  let answers: [number, unknown][];

  beforeEach(() => {
    calls = [];
    answers = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({
        url,
        headers: init.headers as Record<string, string>,
        body: JSON.parse(String(init.body)),
      });
      const [status, body] = answers.shift() ?? [201, {}];
      return Response.json(body, { status });
    });
  });

  const click = (name: string) => userEvent.click(screen.getByRole("button", { name }));
  const password = () => screen.getByLabelText<HTMLInputElement>("Contraseña");

  async function fill() {
    const result = show(<RegisterPage firebase={config} />);
    await userEvent.type(screen.getByLabelText("Nombre"), " Ana ");
    await userEvent.type(screen.getByLabelText("Apellido"), "Prueba");
    await userEvent.type(screen.getByLabelText("Correo electrónico"), "ana@example.com");
    await userEvent.type(password(), PASSWORD);
    await click("Crear cuenta");
    return result;
  }
  const unverified: [number, unknown] = [403, { code: "EMAIL_NOT_VERIFIED" }];

  it("crea la cuenta, manda el token y los datos, y no abre sesión ni guarda nada", async () => {
    await fill();

    expect(await screen.findByRole("status")).toHaveTextContent("Cuenta creada");
    expect(calls).toEqual([
      {
        url: "/api/auth/register",
        headers: {
          "X-CSRF-Protection": "1",
          Authorization: "Bearer id-nuevo",
          "Content-Type": "application/json",
        },
        // Ni el correo ni la contraseña salen hacia este servidor.
        body: { firstName: "Ana", lastName: "Prueba", locale: "es" },
      },
    ]);
    expect(firebase.initializeAuth).toHaveBeenCalledWith(expect.anything(), {
      persistence: "solo-memoria",
    });
    expect(firebase.signOut).toHaveBeenCalled();
    expect(firebase.deleteApp).toHaveBeenCalledOnce();
    expect(firebase.verify).not.toHaveBeenCalled();
    expect(messages).toEqual([]);
  });

  it("si falta verificar, envía el correo, olvida la contraseña y la vuelve a pedir", async () => {
    answers = [unverified, unverified, [201, {}]];
    const { container } = await fill();

    await screen.findByText(/Abre el enlace que enviamos a ana@example.com/);
    expect(firebase.verify).toHaveBeenCalledOnce();
    expect(auth.languageCode).toBe("es");
    expect(firebase.deleteApp).toHaveBeenCalledOnce();
    expect(password()).toHaveValue("");
    expect(container.innerHTML).not.toContain(PASSWORD);

    // Sin escribirla no se llama a nadie.
    await click("Ya lo verifiqué");
    await screen.findByText("Este campo es obligatorio.");
    expect(firebase.signIn).not.toHaveBeenCalled();

    // Aún no lo verificó: se dice, y la contraseña se borra otra vez.
    await userEvent.type(password(), PASSWORD);
    await click("Ya lo verifiqué");
    expect(await screen.findByRole("alert")).toHaveTextContent("El correo aún no está verificado");
    expect(firebase.verify).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(password()).toHaveValue(""));

    await userEvent.type(password(), PASSWORD);
    await click("Ya lo verifiqué");
    expect(await screen.findByText(/Cuenta creada/)).toBeVisible();
    expect(calls).toHaveLength(3);
    expect(calls[2]).toMatchObject({
      headers: { Authorization: "Bearer id-token" },
      body: { firstName: "Ana", lastName: "Prueba", locale: "es" },
    });
    expect(firebase.deleteApp).toHaveBeenCalledTimes(3);
  });

  it("reenvía el correo con la contraseña, y explica una equivocada", async () => {
    answers = [unverified];
    firebase.verify.mockRejectedValueOnce({ code: "auth/too-many-requests" });
    await fill();
    // El primer correo no salió: se avisa en la pantalla de verificación.
    expect(await screen.findByRole("alert")).toHaveTextContent("Demasiados intentos");

    firebase.signIn.mockRejectedValueOnce({ code: "auth/wrong-password" });
    await userEvent.type(password(), "otra");
    await click("Reenviar correo");
    await screen.findByText("Correo o contraseña incorrectos.");

    await vi.waitFor(() => expect(password()).toHaveValue(""));
    await userEvent.type(password(), PASSWORD);
    await click("Reenviar correo");
    expect(await screen.findByRole("status")).toHaveTextContent("Correo enviado de nuevo");
    expect(calls).toHaveLength(1);
    await vi.waitFor(() => expect(password()).toHaveValue(""));
  });

  it("retoma una cuenta de Firebase a medias si la contraseña es la suya", async () => {
    firebase.create.mockRejectedValue({ code: "auth/email-already-in-use" });
    await fill();

    await screen.findByText(/Cuenta creada/);
    expect(calls[0]?.headers["Authorization"]).toBe("Bearer id-token");
  });

  it.each(["auth/invalid-credential", "auth/user-disabled"])(
    "si no lo es (%s), el correo está ocupado, y no se llama a la API",
    async (code) => {
      firebase.create.mockRejectedValue({ code: "auth/email-already-in-use" });
      firebase.signIn.mockRejectedValue({ code });
      await fill();

      await screen.findByText("Ya existe una cuenta con ese correo electrónico.");
      expect(calls).toEqual([]);
      expect(firebase.deleteApp).toHaveBeenCalledOnce();
    },
  );

  it("los errores de campo de la API salen en su campo, y los demás arriba", async () => {
    answers = [
      [400, { code: "VALIDATION_ERROR", errors: [{ field: "firstName", code: "INVALID_NAME" }] }],
      [502, { code: "API_UNREACHABLE" }],
    ];
    await fill();
    await screen.findByText("El nombre o el apellido no son válidos.");

    // Lo escrito sigue ahí, y se puede repetir.
    await click("Crear cuenta");
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo conectar");
    expect(password()).toHaveValue(PASSWORD);
  });

  it("antes de arrancar React, el formulario no pone datos en la dirección", () => {
    const { container } = show(<RegisterPage firebase={config} />);
    expect(container.querySelector("form")).toHaveAttribute("method", "post");
  });
});

describe("recuperar la contraseña", () => {
  async function ask() {
    show(<ForgotForm firebase={config} />);
    await userEvent.type(screen.getByLabelText("Correo electrónico"), "ana@example.com");
    await userEvent.click(screen.getByRole("button", { name: "Enviar instrucciones" }));
  }

  it.each([undefined, "auth/user-not-found"])(
    "responde lo mismo exista o no la cuenta (%s), sin llamar a este servidor",
    async (code) => {
      const fetched = vi.fn();
      vi.stubGlobal("fetch", fetched);
      if (code) firebase.reset.mockRejectedValue({ code });
      await ask();

      expect(await screen.findByRole("status")).toHaveTextContent("Si existe una cuenta");
      expect(firebase.reset).toHaveBeenCalledWith(auth, "ana@example.com");
      expect(auth.languageCode).toBe("es");
      expect(firebase.deleteApp).toHaveBeenCalledOnce();
      expect(fetched).not.toHaveBeenCalled();
    },
  );

  it("un fallo de verdad se dice", async () => {
    firebase.reset.mockRejectedValue({ code: "auth/network-request-failed" });
    await ask();
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo conectar");
  });
});
