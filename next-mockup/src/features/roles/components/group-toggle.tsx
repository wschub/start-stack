import { Check, Minus } from "lucide-react";
import { cn } from "@/lib/utils";

interface Props {
  state: boolean | "mixed";
  onToggle: () => void;
  disabled?: boolean;
  "aria-label": string;
}

/**
 * Casilla de tres estados para «seleccionar todo» de un grupo. El `Checkbox` de shadcn pinta el mismo
 * check en «indeterminado» y en «completo» (y `components/ui` no se edita), así que el estado mixto
 * se dibuja aquí con un guion. Misma apariencia y semántica ARIA (`role="checkbox"`, `aria-checked="mixed"`).
 */
export function GroupToggle({ state, onToggle, disabled, ...props }: Props) {
  const on = state !== false;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={state}
      disabled={disabled}
      onClick={onToggle}
      className={cn(
        "border-input dark:bg-input/30 flex size-4 shrink-0 items-center justify-center rounded-[4px] border shadow-xs outline-none transition-shadow",
        "focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50",
        on && "bg-primary text-primary-foreground border-primary dark:bg-primary",
      )}
      {...props}
    >
      {state === "mixed" ? <Minus className="size-3.5" /> : null}
      {state === true ? <Check className="size-3.5" /> : null}
    </button>
  );
}
