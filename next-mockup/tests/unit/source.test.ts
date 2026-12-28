import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const root = join(import.meta.dirname, "../..");
const sources = readdirSync(join(root, "src"), { recursive: true, encoding: "utf8" })
  .filter((file) => /\.tsx?$/.test(file))
  .map((file) => ({ file, text: readFileSync(join(root, "src", file), "utf8") }));

it("ninguna variable es pública: todas se leen en el servidor", () => {
  const example = readFileSync(join(root, ".env.example"), "utf8");
  expect(sources.length).toBeGreaterThan(40);
  expect(sources.filter(({ text }) => /NEXT_PUBLIC_/.test(text))).toEqual([]);
  expect(example).not.toMatch(/^NEXT_PUBLIC_/m);
  expect(example).toMatch(/^PROXY_SECRET=$/m);
});

it("todo lo de src/server se declara solo del servidor", () => {
  const server = sources.filter(({ file }) => file.startsWith("server"));
  expect(server.length).toBeGreaterThan(8);
  for (const { file, text } of server) expect(text, file).toMatch(/^import "server-only";/);
});

it("cada página protegida comprueba la sesión por sí misma", () => {
  const pages = sources.filter(({ file }) => /^app\/\(app\)\/.*page\.tsx$/.test(file));
  expect(pages.length).toBeGreaterThanOrEqual(3);
  for (const { file, text } of pages) {
    // Con su propia dirección: es a la que se vuelve después de entrar.
    const path = file.slice("app/(app)".length, -"/page.tsx".length) || "/";
    const asked = /await requireSession\((?:withQuery\()?"([^"]+)"/.exec(text)?.[1];
    expect(asked, file).toBe(path);
  }
});
