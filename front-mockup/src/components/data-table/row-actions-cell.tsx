import type { CellContext } from "@tanstack/react-table";
import { MoreHorizontal } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/**
 * El menú de acciones de una fila. Es un componente de módulo (identidad estable) que lee las acciones de
 * `table.options.meta`: si fuese una función creada dentro de la definición de la columna, cada render de la
 * página la cambiaría, React remontaría la celda y un menú abierto desaparecería.
 */
export function RowActionsCell<Row>({ row, table }: CellContext<Row, unknown>) {
  const { t } = useTranslation();
  const items = table.options.meta?.rowActions?.(row.original) ?? [];
  if (items.length === 0) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-8" aria-label={t("table.rowActions")}>
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {items.map((item) => {
          const entry = (
            <DropdownMenuItem
              key={item.label}
              disabled={item.disabled}
              variant={item.destructive ? "destructive" : "default"}
              onSelect={item.onSelect}
            >
              {item.label}
            </DropdownMenuItem>
          );
          // Un elemento deshabilitado no recibe el ratón: el tooltip va en un contenedor.
          return item.disabled && item.hint ? (
            <span key={item.label} title={item.hint} className="block cursor-not-allowed">
              {entry}
            </span>
          ) : (
            entry
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
