import { z } from "zod";
import { useApi } from "@/app/hooks";
import {
  DataTable,
  useResourceSheet,
  type RowActions,
  type BulkActions,
} from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import type { Product } from "../msw/products";
import { productColumns, productsResource } from "./products-columns";

const schema = z.object({
  name: z.string().min(1, "El nombre es obligatorio"),
  price: z.coerce.number().positive("El precio debe ser positivo"),
});
type Values = z.infer<typeof schema>;

export interface ProductsPageProps {
  bulk?: BulkActions<Product>;
  rowActions?: RowActions<Product>;
  onSaved?: () => void;
}

/** Una página completa como la que se escribirá para usuarios: tabla + un solo Sheet. */
export function ProductsPage({ bulk, rowActions, onSaved }: ProductsPageProps) {
  const api = useApi();
  const sheet = useResourceSheet<Product, Values>({
    name: "producto",
    schema: schema as never,
    defaultValues: (row) => ({ name: row?.name ?? "", price: row?.price ?? 1 }),
    fields: (form) => (
      <>
        <FormField
          control={form.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Nombre</FormLabel>
              <FormControl>
                <Input {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name="price"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Precio</FormLabel>
              <FormControl>
                <Input type="number" {...field} value={String(field.value)} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      </>
    ),
    onSubmit: async (values, { mode, row }) => {
      if (mode === "create") await api.request("/products", { method: "POST", body: values });
      else await api.request(`/products/${row?.id}`, { method: "PATCH", body: values });
      onSaved?.();
    },
  });

  return (
    <>
      <DataTable<Product>
        tableId="products"
        resource={productsResource}
        path="/products"
        queryKey={(params) => ["products", "list", params]}
        columns={productColumns}
        getRowId={(row) => row.id}
        rowActions={
          rowActions ?? ((row) => [{ label: "Editar", onSelect: () => sheet.openEdit(row) }])
        }
        bulkActions={bulk}
        toolbarExtra={<Button onClick={sheet.openCreate}>Nuevo producto</Button>}
      />
      {sheet.element}
    </>
  );
}
