import type { ProjectOptions } from "./options.ts";
import { PATTERNS } from "./patterns/registry.ts";
import { choiceLabel, stepById } from "./registry.ts";

/** Lo que se va a generar, en una línea por elección. Se enseña antes de escribir nada. */
export function projectSummary(options: ProjectOptions): string {
  const label = (step: "architecture" | "auth" | "frontend") => {
    const choice = stepById(step).choices.find(({ value }) => value === options[step]);
    return choice ? choiceLabel(choice, options.auth) : options[step];
  };
  const rows: [string, string][] = [
    ["Project", options.name],
    ["Architecture", label("architecture")],
    ["Authentication", label("auth")],
    ["Frontend", label("frontend")],
  ];
  if (options.patterns.length > 0) {
    rows.push(["Patterns", options.patterns.map((id) => PATTERNS[id].label).join(", ")]);
  }
  return rows.map(([name, value]) => `${name.padEnd(16)}${value}`).join("\n");
}
