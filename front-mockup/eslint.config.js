import js from "@eslint/js";
import { readFileSync } from "node:fs";
import { defineConfig, globalIgnores } from "eslint/config";
import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";
import tseslint from "typescript-eslint";

const lockedFiles = Object.keys(
  JSON.parse(readFileSync(`${import.meta.dirname}/shadcn.lock.json`, "utf8")).files,
);

export default defineConfig([
  // Lo copiado de shadcn/ui no se edita a mano: lo protege shadcn.lock.json (npm run ui:check).
  // Se ignoran solo los archivos que el lock lista; el código propio (p. ej. src/hooks) se lintea.
  globalIgnores(["dist", "coverage", ...lockedFiles]),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}", "tests/**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
    plugins: { "react-hooks": reactHooks, "react-refresh": reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
  prettier,
]);
