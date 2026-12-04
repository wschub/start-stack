import { describe, expect, it } from "vitest";
import { CancelError } from "../../src/errors.ts";
import { collectOptions, type Flags } from "../../src/wizard.ts";
import { fakePattern, FakeUi, registryOf, ScriptedPrompter } from "./helpers.ts";

const noFlags: Flags = { choices: {}, yes: false };

function environment(
  answers: (string | boolean | string[])[],
  docker = true,
  patterns?: ReturnType<typeof registryOf>,
) {
  const prompter = new ScriptedPrompter(answers);
  const ui = new FakeUi();
  return {
    prompter,
    ui,
    env: { prompter, ui, isDockerAvailable: async () => docker, patterns },
  };
}

/** Respuestas del recorrido completo con los valores por defecto, salvo lo que se cambie. */
const walkthrough = (
  name: string,
  architecture = "hexagonal",
  rest: boolean[] = [true, true, true, true],
) => [name, "monolith", architecture, "node", "jwt", "none", "npm", [], ...rest];

describe("collectOptions", () => {
  it("recorre todas las preguntas, en orden, y devuelve las opciones", async () => {
    const { env, prompter } = environment(walkthrough("shop-api", "ddd"));

    const options = await collectOptions(noFlags, env);

    expect(options).toEqual({
      name: "shop-api",
      type: "monolith",
      architecture: "ddd",
      language: "node",
      auth: "jwt",
      frontend: "none",
      packageManager: "npm",
      docker: true,
      git: true,
      install: true,
      database: true,
      patterns: [],
    });
    expect(prompter.asked).toEqual([
      "Project name",
      "Project type",
      "Architecture",
      "Language",
      "Authentication",
      "Frontend",
      "Package manager",
      "Patterns (space to select, enter to continue)",
      "Include a Dockerfile and a container for the API?",
      "Initialise a git repository?",
      "Install dependencies now?",
      "Start the database and create the super administrator now?",
    ]);
    expect(prompter.remaining).toBe(0);
  });

  it("pone la explicación de cada arquitectura debajo de su título, conservando la pista", async () => {
    const { env, prompter } = environment(walkthrough("shop-api"));
    await collectOptions(noFlags, env);

    const options = prompter.selectOptions.Architecture ?? [];
    const supported = options.filter((option) => option.description !== undefined);
    expect(supported.map((option) => option.value)).toEqual(["hexagonal", "ddd", "clean", "mvc"]);
    for (const option of supported) {
      expect(option.hint).toBeTruthy();
      expect(option.description).toContain("Monolith:");
      expect(option.description).toContain("Microservices:");
    }
  });

  it("muestra las opciones que aún no existen, marcadas, para que se vea el mapa del proyecto", async () => {
    const { env, prompter } = environment(walkthrough("shop-api"));

    await collectOptions(noFlags, env);

    const labels = prompter.selectOptions.Architecture?.map((option) => option.label);
    expect(labels).toEqual([
      "Hexagonal",
      "Domain-Driven Design",
      "Clean Architecture",
      "Simple layers (MVC)",
      "Custom (coming soon)",
    ]);
    expect(prompter.selectOptions["Project type"]?.map((option) => option.label)).toContain(
      "Microservices (coming soon)",
    );
  });

  it("si se elige una opción no soportada avisa y vuelve a preguntar", async () => {
    const answers = [
      "shop-api",
      "microservices",
      "monolith",
      "hexagonal",
      "node",
      "jwt",
      "none",
      "npm",
      [],
      true,
      true,
      true,
      true,
    ];
    const { env, ui } = environment(answers);

    const options = await collectOptions(noFlags, env);

    expect(options.type).toBe("monolith");
    expect(ui.has('"microservices" is not supported yet')).toBe(true);
  });

  it("recuerda al usuario lo que el proyecto ya incluye siempre", async () => {
    const { env, ui } = environment(walkthrough("shop-api"));

    await collectOptions(noFlags, env);

    expect(ui.has("Patterns")).toBe(false);
    expect(ui.has("TDD with Vitest")).toBe(true);
  });

  it("no pregunta lo que ya vino en la terminal", async () => {
    const { env, prompter } = environment([
      "monolith",
      "node",
      "jwt",
      "none",
      "npm",
      [],
      true,
      true,
      true,
    ]);
    const flags: Flags = {
      name: "shop-api",
      choices: { architecture: "clean" },
      docker: false,
      yes: false,
    };

    const options = await collectOptions(flags, env);

    expect(options).toMatchObject({ name: "shop-api", architecture: "clean", docker: false });
    expect(prompter.asked).not.toContain("Architecture");
    expect(prompter.asked).not.toContain("Project name");
  });

  it("con --yes usa los valores por defecto y no pregunta nada", async () => {
    const { env, prompter } = environment([]);

    const options = await collectOptions({ name: "shop-api", choices: {}, yes: true }, env);

    expect(options).toMatchObject({
      architecture: "hexagonal",
      docker: true,
      git: true,
      install: true,
      database: true,
    });
    expect(prompter.asked).toEqual([]);
  });

  it("con --yes exige el nombre", async () => {
    const { env } = environment([]);

    await expect(collectOptions({ choices: {}, yes: true }, env)).rejects.toThrow(
      "The project name is required",
    );
  });

  it("rechaza un nombre inválido o una opción no soportada dada en la terminal", async () => {
    const { env } = environment([]);

    await expect(collectOptions({ name: "Shop API", choices: {}, yes: true }, env)).rejects.toThrow(
      'Invalid project name "Shop API"',
    );
    await expect(
      collectOptions({ name: "shop-api", choices: { type: "microservices" }, yes: true }, env),
    ).rejects.toThrow('type "microservices" is not supported yet.');
    await expect(
      collectOptions({ name: "shop-api", choices: { architecture: "onion" }, yes: true }, env),
    ).rejects.toThrow('Unknown architecture "onion"');
  });

  it("--frontend react-vite con jwt es válido y se recoge en las opciones", async () => {
    const { env } = environment([]);

    const options = await collectOptions(
      { name: "shop-api", choices: { frontend: "react-vite" }, yes: true },
      env,
    );

    expect(options).toMatchObject({ auth: "jwt", frontend: "react-vite" });
  });

  describe("autenticación firebase", () => {
    const onlyHexagonal = (architecture: string) => architecture === "hexagonal";

    it("la ofrece en el paso Authentication, sin 'coming soon', cuando la arquitectura tiene la capa", async () => {
      const answers = [
        "shop-api",
        "monolith",
        "hexagonal",
        "node",
        "firebase",
        "none",
        "npm",
        [],
        true,
        true,
        true,
        true,
      ];
      const { env, prompter } = environment(answers);

      const options = await collectOptions(noFlags, { ...env, hasFirebaseLayer: onlyHexagonal });

      expect(options.auth).toBe("firebase");
      const labels = prompter.selectOptions.Authentication?.map((option) => option.label) ?? [];
      expect(labels).toContain("Firebase");
      expect(
        labels.some((label) => label.startsWith("Firebase") && label.includes("coming soon")),
      ).toBe(false);
    });

    it("la marca como 'coming soon' y vuelve a preguntar si la arquitectura elegida no la tiene", async () => {
      const answers = [
        "shop-api",
        "monolith",
        "ddd",
        "node",
        "firebase",
        "jwt",
        "none",
        "npm",
        [],
        true,
        true,
        true,
        true,
      ];
      const { env, prompter, ui } = environment(answers);

      const options = await collectOptions(noFlags, { ...env, hasFirebaseLayer: onlyHexagonal });

      expect(options.auth).toBe("jwt");
      expect(prompter.selectOptions.Authentication?.map((option) => option.label)).toContain(
        "Firebase (coming soon)",
      );
      expect(ui.has(`not available for "ddd" yet`)).toBe(true);
    });

    it("con --auth firebase en una arquitectura sin la capa falla con un mensaje claro", async () => {
      const { env } = environment([]);

      await expect(
        collectOptions(
          { name: "shop-api", choices: { architecture: "ddd", auth: "firebase" }, yes: true },
          { ...env, hasFirebaseLayer: onlyHexagonal },
        ),
      ).rejects.toThrow('Firebase authentication is not available for "ddd" yet');
    });

    it("con --auth firebase y --yes en una arquitectura con la capa no pregunta nada", async () => {
      const { env } = environment([]);

      const options = await collectOptions(
        { name: "shop-api", choices: { auth: "firebase" }, yes: true },
        { ...env, hasFirebaseLayer: onlyHexagonal },
      );

      expect(options).toMatchObject({ architecture: "hexagonal", auth: "firebase" });
    });

    it("-y sin --auth sigue usando jwt", async () => {
      const { env } = environment([]);

      const options = await collectOptions(
        { name: "shop-api", choices: {}, yes: true },
        { ...env, hasFirebaseLayer: onlyHexagonal },
      );

      expect(options.auth).toBe("jwt");
    });

    it("con --auth firebase y --frontend react-vite falla con un mensaje claro y dice cómo seguir", async () => {
      const { env } = environment([]);

      await expect(
        collectOptions(
          { name: "shop-api", choices: { auth: "firebase", frontend: "react-vite" }, yes: true },
          { ...env, hasFirebaseLayer: onlyHexagonal },
        ),
      ).rejects.toThrow(
        "Frontend not available with Firebase authentication yet (JWT only); it arrives in an upcoming version: use --auth jwt, or leave out --frontend.",
      );
    });

    it("en el asistente, con firebase elegido, React + Vite avisa y vuelve a preguntar", async () => {
      const answers = [
        "shop-api",
        "monolith",
        "hexagonal",
        "node",
        "firebase",
        "react-vite",
        "none",
        "npm",
        [],
        true,
        true,
        true,
        true,
      ];
      const { env, prompter, ui } = environment(answers);

      const options = await collectOptions(noFlags, { ...env, hasFirebaseLayer: onlyHexagonal });

      expect(options).toMatchObject({ auth: "firebase", frontend: "none" });
      expect(ui.has("not available with Firebase authentication yet")).toBe(true);
      expect(prompter.selectOptions.Frontend?.map((option) => option.label)).toContain(
        "React + Vite (coming soon)",
      );
    });

    const NOTICE =
      "Frontend not available with Firebase authentication yet (JWT only); it arrives in an upcoming version";
    const interactive = (auth: string, ...frontend: string[]) => [
      "shop-api",
      "monolith",
      "hexagonal",
      "node",
      auth,
      ...frontend,
      "npm",
      [],
      true,
      true,
      true,
      true,
    ];

    it("en el asistente avisa antes de preguntar por el frontend, sin esconder las opciones", async () => {
      const { env, prompter, ui } = environment(interactive("firebase", "none"));
      let shownBeforeQuestion = false;
      const select = prompter.select.bind(prompter);
      prompter.select = async (question) => {
        if (question.message === "Frontend") shownBeforeQuestion = ui.has(`info:${NOTICE}.`);
        return select(question);
      };

      await collectOptions(noFlags, { ...env, hasFirebaseLayer: onlyHexagonal });

      expect(shownBeforeQuestion).toBe(true);
      expect(prompter.selectOptions.Frontend?.map((option) => option.label)).toEqual([
        "None (API only)",
        "Next.js (coming soon)",
        "React + Vite (coming soon)",
        "Angular (coming soon)",
      ]);
    });

    it("al elegir React + Vite repite el aviso, sin hablar de banderas", async () => {
      const { env, ui } = environment(interactive("firebase", "react-vite", "none"));

      await collectOptions(noFlags, { ...env, hasFirebaseLayer: onlyHexagonal });

      expect(ui.lines).toContain(`warn:${NOTICE}. Pick one of the other options.`);
    });

    it.each(["jwt", "firebase"])(
      "con %s, elegir Next.js dice que llega próximamente y no culpa a Firebase",
      async (auth) => {
        const { env, ui } = environment(interactive(auth, "next", "none"));

        await collectOptions(noFlags, { ...env, hasFirebaseLayer: onlyHexagonal });

        expect(ui.lines).toContain(
          'warn:Frontend: "next" is not supported yet (coming soon). Pick one of the other options.',
        );
        expect(
          ui.lines.filter((line) => line.startsWith("warn:") && line.includes(NOTICE)),
        ).toEqual([]);
      },
    );

    it("con jwt no muestra el aviso de Firebase", async () => {
      const { env, ui } = environment(interactive("jwt", "none"));

      await collectOptions(noFlags, env);

      expect(ui.has(NOTICE)).toBe(false);
    });

    it("con -y no hay pregunta de frontend ni aviso", async () => {
      const { env, ui } = environment([]);

      await collectOptions(
        { name: "shop-api", choices: { auth: "firebase" }, yes: true },
        { ...env, hasFirebaseLayer: onlyHexagonal },
      );

      expect(ui.has(NOTICE)).toBe(false);
    });

    it("sigue rechazando 'none' como no soportado", async () => {
      const { env } = environment([]);

      await expect(
        collectOptions({ name: "shop-api", choices: { auth: "none" }, yes: true }, env),
      ).rejects.toThrow('auth "none" is not supported yet.');
    });
  });

  it("sin Docker o sin instalar no ofrece preparar la base de datos", async () => {
    const withoutDocker = environment(
      walkthrough("shop-api", "hexagonal", [true, true, true]),
      false,
    );
    const withoutInstall = environment(walkthrough("shop-api", "hexagonal", [true, true, false]));

    expect((await collectOptions(noFlags, withoutDocker.env)).database).toBe(false);
    expect((await collectOptions(noFlags, withoutInstall.env)).database).toBe(false);
    expect(withoutDocker.prompter.asked.at(-1)).toBe("Install dependencies now?");
  });

  it("--database sin Docker es un error que explica qué falta", async () => {
    const { env } = environment([], false);

    await expect(
      collectOptions({ name: "shop-api", choices: {}, database: true, yes: true }, env),
    ).rejects.toThrow("--database needs the dependencies installed and Docker running");
  });

  it("--no-database se respeta aunque haya Docker", async () => {
    const { env } = environment([]);

    const options = await collectOptions(
      { name: "shop-api", choices: {}, database: false, yes: true },
      env,
    );

    expect(options.database).toBe(false);
  });

  it("si el usuario cancela, el error se propaga", async () => {
    const prompter = new ScriptedPrompter([]);
    prompter.text = async () => {
      throw new CancelError();
    };

    await expect(
      collectOptions(noFlags, { prompter, ui: new FakeUi(), isDockerAvailable: async () => true }),
    ).rejects.toBeInstanceOf(CancelError);
  });
  it("ofrece los patrones con su explicación y devuelve los elegidos", async () => {
    const { env, prompter, ui } = environment([
      "shop-api",
      "monolith",
      "hexagonal",
      "node",
      "jwt",
      "none",
      "npm",
      ["outbox"],
      true,
      true,
      true,
      true,
    ]);

    const options = await collectOptions(noFlags, env);

    expect(options.patterns).toEqual(["outbox"]);
    const offered = prompter.selectOptions["Patterns (space to select, enter to continue)"];
    expect(offered?.map((option) => option.value)).toEqual(["outbox", "cqrs"]);
    expect(offered?.[0]?.hint).toMatch(/transacción/);
    expect(ui.has("Coming soon: Cloud Tasks, Kafka, Saga")).toBe(true);
  });

  it("--pattern se valida y evita la pregunta; con --yes no hay patrones", async () => {
    const given = await collectOptions(
      { name: "shop", choices: {}, yes: true, patterns: ["outbox"] },
      environment([]).env,
    );
    const none = await collectOptions(
      { name: "shop", choices: {}, yes: true },
      environment([]).env,
    );

    expect(given.patterns).toEqual(["outbox"]);
    expect(none.patterns).toEqual([]);
    await expect(
      collectOptions(
        { name: "shop", choices: {}, yes: true, patterns: ["saga"] },
        environment([]).env,
      ),
    ).rejects.toThrow('Unknown pattern "saga"');
    await expect(
      collectOptions(
        { name: "shop", choices: {}, yes: true, patterns: ["outbox", "outbox"] },
        environment([]).env,
      ),
    ).rejects.toThrow("more than once");
  });

  describe("reglas de patrones", () => {
    const registry = registryOf(
      fakePattern("a", { advisories: { hexagonal: "suele ser excesivo" } }),
      fakePattern("b", { conflicts: ["a"] }),
      fakePattern("c", { requires: ["a"] }),
    );
    const given = (patterns: string[]) => ({
      name: "shop",
      choices: {},
      yes: true,
      patterns,
    });

    it("--pattern añade solo el patrón que otro necesita, y lo dice", async () => {
      const { env, ui } = environment([], true, registry);

      const options = await collectOptions(given(["c"]), env);

      expect(options.patterns).toEqual(["a", "c"]);
      expect(ui.has('"a" was added')).toBe(true);
    });

    it("un conflicto en la terminal se rechaza sin preguntar nada más", async () => {
      const { env } = environment([], true, registry);

      await expect(collectOptions(given(["a", "b"]), env)).rejects.toThrow(
        'The patterns "b" and "a" cannot be combined.',
      );
    });

    it("un aviso se muestra, pero no bloquea", async () => {
      const { env, ui } = environment([], true, registry);

      const options = await collectOptions(given(["a"]), env);

      expect(options.patterns).toEqual(["a"]);
      expect(ui.has("a: suele ser excesivo")).toBe(true);
    });

    it("en el asistente, la opción que no encaja aparece desactivada con su motivo", async () => {
      const onlyDdd = registryOf(
        fakePattern("d", { supports: { architectures: ["ddd"], types: ["monolith"] } }),
        fakePattern("e"),
      );
      const { env, prompter } = environment(walkthrough("shop"), true, onlyDdd);

      await collectOptions(noFlags, env);

      const offered = prompter.selectOptions["Patterns (space to select, enter to continue)"];
      expect(offered?.find((option) => option.value === "d")).toMatchObject({
        disabled: true,
        hint: "not available with Hexagonal",
      });
      expect(offered?.find((option) => option.value === "e")?.disabled).toBe(false);
    });

    it("en el asistente, una combinación en conflicto avisa y vuelve a preguntar", async () => {
      const answers = [
        "shop",
        "monolith",
        "hexagonal",
        "node",
        "jwt",
        "none",
        "npm",
        ["a", "b"],
        ["b"],
        true,
        true,
        true,
        true,
      ];
      const { env, ui } = environment(answers, true, registry);

      const options = await collectOptions(noFlags, env);

      expect(options.patterns).toEqual(["b"]);
      expect(ui.has('The patterns "b" and "a" cannot be combined.')).toBe(true);
    });
  });
});
