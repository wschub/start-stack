import { Checkbox } from "@/components/ui/checkbox";
import type { RoleOption } from "@/server/lists";

interface Props {
  roles: readonly RoleOption[];
  /** Nombres: es lo que trae cada fila, y no depende de que la lista de roles se haya podido leer. */
  value: string[];
  onChange: (names: string[]) => void;
}

export function RoleCheckboxes({ roles, value, onChange }: Props) {
  return (
    <div className="flex flex-col gap-2">
      {roles.map(({ publicId, name }) => (
        <label key={publicId} className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={value.includes(name)}
            onCheckedChange={(checked) =>
              onChange(
                checked === true ? [...value, name] : value.filter((other) => other !== name),
              )
            }
          />
          {name}
        </label>
      ))}
    </div>
  );
}
