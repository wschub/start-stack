import { defineResource } from "@/components/data-table/resource";

/** Lo que admite `GET /roles` (docs/list-contract.md): orden, `isSystem` y `q` (nombre y descripción). */
export const rolesResource = defineResource({
  sortable: ["name", "createdAt", "updatedAt", "isSystem"],
  filters: { isSystem: "boolean" },
  search: true,
});
