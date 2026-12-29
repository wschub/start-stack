import type { ListQuery } from "../../src/shared/pagination.ts";
import { Role, roleNameKey } from "../../src/contexts/identity/domain/aggregates/role.ts";
import type { RoleRepository } from "../../src/contexts/identity/domain/repositories/role.repository.ts";
import { AUTH_PERMISSIONS } from "../../src/contexts/identity/application/auth-permissions.ts";
import { SETTINGS_PERMISSIONS } from "../../src/contexts/settings/application/settings-permissions.ts";
import { USERS_PERMISSIONS } from "../../src/contexts/identity/application/users-permissions.ts";
import { AppError } from "../../src/shared/errors/app-error.ts";
import { PermissionRegistry } from "../../src/shared/permissions/permission.ts";
import type { InMemoryUserRepository } from "./fakes.ts";

export const SUPER_ADMIN_ID = "00000000-0000-4000-8000-000000000001";

export function testRegistry(): PermissionRegistry {
  return new PermissionRegistry([
    ...AUTH_PERMISSIONS,
    ...USERS_PERMISSIONS,
    ...SETTINGS_PERMISSIONS,
  ]);
}

/** Igual que la base real tras las migraciones: nace con el rol de sistema SUPER_ADMIN. */
export class InMemoryRoleRepository implements RoleRepository {
  private readonly items = new Map<string, Role>();
  private readonly userRoles = new Map<string, string[]>();
  private readonly users: InMemoryUserRepository | undefined;

  constructor(users?: InMemoryUserRepository) {
    this.users = users;
    if (users) {
      users.roleNamesOf = (userPublicId) =>
        (this.userRoles.get(userPublicId) ?? []).flatMap((id) => this.items.get(id)?.name ?? []);
    }
    const epoch = new Date("2026-01-01T00:00:00Z");
    this.items.set(
      SUPER_ADMIN_ID,
      Role.restore({
        publicId: SUPER_ADMIN_ID,
        name: "SUPER_ADMIN",
        description: null,
        isSystem: true,
        permissions: [],
        createdAt: epoch,
        updatedAt: epoch,
      }),
    );
  }

  private assertNameFree(role: Role): void {
    const taken = [...this.items.values()].some(
      (item) =>
        item.publicId !== role.publicId && roleNameKey(item.name) === roleNameKey(role.name),
    );
    if (taken) throw new AppError("conflict", { code: "ROLE_NAME_TAKEN" });
  }

  async add(role: Role): Promise<void> {
    this.assertNameFree(role);
    this.items.set(role.publicId, role);
  }

  async update(role: Role): Promise<void> {
    if (!this.items.has(role.publicId)) throw new AppError("not_found", { code: "ROLE_NOT_FOUND" });
    this.assertNameFree(role);
    this.items.set(role.publicId, role);
  }

  async remove(publicId: string): Promise<void> {
    this.items.delete(publicId);
    for (const [user, roles] of this.userRoles) {
      this.userRoles.set(
        user,
        roles.filter((id) => id !== publicId),
      );
    }
  }

  async findByPublicId(publicId: string): Promise<Role | null> {
    return this.items.get(publicId) ?? null;
  }

  async findByName(name: string): Promise<Role | null> {
    const key = roleNameKey(name);
    return [...this.items.values()].find((item) => roleNameKey(item.name) === key) ?? null;
  }

  async list(): Promise<Role[]> {
    return [...this.items.values()].sort(
      (a, b) => Number(b.isSystem) - Number(a.isSystem) || a.name.localeCompare(b.name),
    );
  }

  async search(query: ListQuery): Promise<{ items: Role[]; total: number }> {
    const needle = query.q?.toLowerCase();
    const system = query.filters.isSystem;
    const matches = [...this.items.values()]
      .filter(
        (role) =>
          (!needle ||
            role.name.toLowerCase().includes(needle) ||
            (role.description ?? "").toLowerCase().includes(needle)) &&
          (system === undefined || role.isSystem === system),
      )
      .sort((a, b) => {
        for (const { field, direction } of query.sort) {
          const key = field as "name" | "createdAt" | "updatedAt" | "isSystem";
          const left = a[key];
          const right = b[key];
          const order =
            typeof left === "boolean"
              ? Number(left) - Number(right)
              : left instanceof Date && right instanceof Date
                ? left.getTime() - right.getTime()
                : String(left).localeCompare(String(right));
          if (order !== 0) return direction === "asc" ? order : -order;
        }
        return a.publicId.localeCompare(b.publicId);
      });
    const start = (query.page - 1) * query.pageSize;
    return { items: matches.slice(start, start + query.pageSize), total: matches.length };
  }

  async findByUser(userPublicId: string): Promise<Role[]> {
    const ids = this.userRoles.get(userPublicId) ?? [];
    return (await this.list()).filter((role) => ids.includes(role.publicId));
  }

  async setUserRoles(userPublicId: string, rolePublicIds: readonly string[]): Promise<void> {
    const loses =
      !rolePublicIds.includes(SUPER_ADMIN_ID) &&
      this.userRoles.get(userPublicId)?.includes(SUPER_ADMIN_ID) &&
      (await this.isActive(userPublicId));
    if (loses && (await this.countActiveSuperAdmins()) <= 1) {
      throw new AppError("conflict", { code: "LAST_SUPER_ADMIN" });
    }
    this.userRoles.set(userPublicId, [...rolePublicIds]);
  }

  async findUserIdsByRole(rolePublicId: string): Promise<string[]> {
    return [...this.userRoles]
      .filter(([, ids]) => ids.includes(rolePublicId))
      .map(([user]) => user);
  }

  async countUsers(rolePublicIds: readonly string[]): Promise<Map<string, number>> {
    const counts = new Map(rolePublicIds.map((id) => [id, 0]));
    for (const roles of this.userRoles.values()) {
      for (const id of roles) if (counts.has(id)) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
  }

  private async isActive(userPublicId: string): Promise<boolean> {
    if (!this.users) return true;
    return (await this.users.findByPublicId(userPublicId))?.isActive() ?? false;
  }

  private async countActiveSuperAdmins(): Promise<number> {
    let count = 0;
    for (const [userPublicId, roles] of this.userRoles) {
      if (roles.includes(SUPER_ADMIN_ID) && (await this.isActive(userPublicId))) count += 1;
    }
    return count;
  }
}
