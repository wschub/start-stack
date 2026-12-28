import { defineResource } from "@/components/data-table";

/** La tabla de ajustes se ordena en el cliente (son pocos): por nombre, grupo y fecha de cambio. */
export const settingsResource = defineResource({
  sortable: ["label", "group", "updatedAt"],
  filters: {},
  search: false,
});

/** El ajuste cuyo cambio a «true» pide confirmación: cualquiera podrá crear una cuenta. */
export const PUBLIC_REGISTRATION_KEY = "public_registration";
