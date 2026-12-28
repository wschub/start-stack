import { defineResource } from "@/components/data-table/resource";

/** Lo que admite `GET /users` (docs/list-contract.md): orden, filtros y `q`. */
export const usersResource = defineResource({
  sortable: ["createdAt", "updatedAt", "email", "firstName", "lastName", "status"],
  filters: { status: "select", role: "select", createdAt: "date-range" },
  search: true,
});

export const USER_STATUSES = ["ACTIVE", "INACTIVE"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];
