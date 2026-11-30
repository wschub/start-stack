import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.ts";
import { Role } from "../../src/contexts/identity/domain/aggregates/role.ts";
import { requireAuth } from "../../src/contexts/identity/presentation/middlewares/require-auth.ts";
import { createPermissionGuard } from "../../src/contexts/identity/presentation/middlewares/require-permission.ts";
import { GetUserAccess } from "../../src/contexts/identity/application/queries/get-user-access.query.ts";
import { User } from "../../src/contexts/identity/domain/aggregates/user.ts";
import { ListUserSummaries } from "../../src/contexts/identity/application/queries/list-user-summaries.query.ts";
import type {
  UserChange,
  UserSummaryPage,
  UserSummaryPageQuery,
  UserSummaryStore,
} from "../../src/contexts/identity/application/ports/user-summary-store.ts";
import { createUserSummariesRouter } from "../../src/contexts/identity/presentation/routes/user-summaries.routes.ts";
import { InMemoryUserRepository } from "../helpers/fakes.ts";
import { InMemoryRoleRepository, testRegistry } from "../helpers/role-fakes.ts";
import { FakeAccessTokenService } from "../helpers/session-fakes.ts";

/** Almacén de prueba con dos usuarios, que filtra por texto y pagina como el de producción. */
class FixedStore implements UserSummaryStore {
  readonly rows = [
    {
      publicId: "a",
      email: "ana@example.com",
      firstName: "Ana",
      lastName: "Gómez",
      status: "ACTIVE",
    },
    {
      publicId: "b",
      email: "luis@example.com",
      firstName: "Luis",
      lastName: "Pérez",
      status: "INACTIVE",
    },
  ];

  async apply(_change: UserChange) {
    return "applied" as const;
  }

  async list(query: UserSummaryPageQuery): Promise<UserSummaryPage> {
    const matches = this.rows.filter((row) => !query.search || row.email.includes(query.search));
    const start = (query.page - 1) * query.pageSize;
    return { items: matches.slice(start, start + query.pageSize), total: matches.length };
  }
}

async function build() {
  const users = new InMemoryUserRepository();
  const roles = new InMemoryRoleRepository(users);
  const registry = testRegistry();
  const getUserAccess = new GetUserAccess({ roles, registry });
  const router = createUserSummariesRouter({
    listUserSummaries: new ListUserSummaries({ store: new FixedStore() }),
    authenticate: requireAuth({ accessTokens: new FakeAccessTokenService(), users }),
    authorize: createPermissionGuard({ registry, getUserAccess }),
  });
  const userWith = async (email: string, permissions: string[]) => {
    const user = User.create({ email, passwordHash: "x", firstName: "Ana", lastName: "Gómez" });
    await users.add(user);
    const role = Role.create({ name: `Rol de ${email.split("@")[0]}`, permissions });
    await roles.add(role);
    await roles.setUserRoles(user.publicId, [role.publicId]);
    return `Bearer access:${user.publicId}`;
  };
  return { app: createApp({ routers: [router] }), userWith };
}

describe("GET /users/summaries", () => {
  it("responde 401 sin token y 403 sin el permiso users:read", async () => {
    const { app, userWith } = await build();
    const reader = await userWith("sin-permiso@example.com", ["roles:read"]);

    expect((await request(app).get("/users/summaries")).status).toBe(401);
    expect((await request(app).get("/users/summaries").set("Authorization", reader)).status).toBe(
      403,
    );
  });

  it("con users:read devuelve la página, y summaries no se confunde con un :id", async () => {
    const { app, userWith } = await build();
    const reader = await userWith("lector@example.com", ["users:read"]);

    const res = await request(app)
      .get("/users/summaries?pageSize=1&search=example")
      .set("Authorization", reader);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      items: [
        {
          publicId: "a",
          email: "ana@example.com",
          firstName: "Ana",
          lastName: "Gómez",
          status: "ACTIVE",
        },
      ],
      page: 1,
      pageSize: 1,
      total: 2,
    });
  });

  it("rechaza parámetros desconocidos con 400", async () => {
    const { app, userWith } = await build();
    const reader = await userWith("lector@example.com", ["users:read"]);

    expect(
      (await request(app).get("/users/summaries?orden=desc").set("Authorization", reader)).status,
    ).toBe(400);
  });
});
