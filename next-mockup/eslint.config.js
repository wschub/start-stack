import js from "@eslint/js";
import next from "@next/eslint-plugin-next";
import { defineConfig, globalIgnores } from "eslint/config";
import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig([
  // Lo copiado de shadcn/ui no se edita a mano.
  globalIgnores([
    ".next",
    "coverage",
    "next-env.d.ts",
    "src/components/ui",
    "src/hooks/use-mobile.ts",
  ]),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}", "tests/**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { "react-hooks": reactHooks, "@next/next": next },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...next.configs.recommended.rules,
      ...next.configs["core-web-vitals"].rules,
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
  {
    files: ["scripts/**"],
    languageOptions: { globals: globals.node },
  },
  {
    // Seguridad: lo que no debe volver a colarse.
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "ExpressionStatement[directive='use server']",
          message:
            "Sin Server Actions: comparan Origin con Host. Usa una ruta de src/server/api-routes.ts.",
        },
        {
          selector: "ExpressionStatement[directive=/^use cache/]",
          message: "Nada de lo que ve una persona se guarda en una caché compartida.",
        },
        {
          selector: "MemberExpression[object.name='process'][property.name='env']",
          message: "Las variables se leen y validan en src/server/env.ts.",
        },
      ],
      "no-restricted-imports": ["error", { paths: ["next/cache"] }],
    },
  },
  {
    files: ["src/server/**", "src/app/**", "src/proxy.ts"],
    ignores: ["src/server/api.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        { name: "fetch", message: "La API se llama solo desde src/server/api.ts, sin caché." },
      ],
    },
  },
  { files: ["src/server/env.ts"], rules: { "no-restricted-syntax": "off" } },
  prettier,
]);
