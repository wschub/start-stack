import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.ts";
import { Role } from "../../src/contexts/identity/domain/aggregates/role.ts";
import { requireAuth } from "../../src/contexts/identity/presentation/middlewares/require-auth.ts";
import { createPermissionGuard } from "../../src/contexts/identity/presentation/middlewares/require-permission.ts";
import { GetUserAccess } from "../../src/contexts/identity/application/queries/get-user-access.query.ts";
import { ListUserSummaries } from "../../src/contexts/identity/application/queries/list-user-summaries.query.ts";
import type { ListQuery } from "../../src/shared/pagination.ts";
import type {
  UserChange,
  UserSummaryPage,
  UserSummaryStore,
} from "../../src/contexts/identity/application/ports/user-summary-store.ts";
import { createUserSummariesRouter } from "../../src/contexts/identity/presentation/routes/user-summaries.routes.ts";
import { InMemoryUserRepository } from "../helpers/fakes.ts";
import { bearerFor, makeUser } from "../helpers/identity.ts";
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

  /** Lo último que recibió `list`, para comprobar que la ruta traduce bien la URL. */
  lastQuery: ListQuery | undefined;

  async list(query: ListQuery): Promise<UserSummaryPage> {
    this.lastQuery = query;
    const matches = this.rows.filter((row) => !query.q || row.email.includes(query.q));
    const start = (query.page - 1) * query.pageSize;
    return { items: matches.slice(start, start + query.pageSize), total: matches.length };
  }
}

async function build() {
  const users = new InMemoryUserRepository();
  const roles = new InMemoryRoleRepository(users);
  const registry = testRegistry();
  const getUserAccess = new GetUserAccess({ roles, registry });
  const store = new FixedStore();
  const router = createUserSummariesRouter({
    listUserSummaries: new ListUserSummaries({ store }),
    authenticate: requireAuth({ accessTokens: new FakeAccessTokenService(), users }),
    authorize: createPermissionGuard({ registry, getUserAccess }),
  });
  const userWith = async (email: string, permissions: string[]) => {
    const user = makeUser({ email });
    await users.add(user);
    const role = Role.create({ name: `Rol de ${email.split("@")[0]}`, permissions });
    await roles.add(role);
    await roles.setUserRoles(user.publicId, [role.publicId]);
    return bearerFor(user);
  };
  return { app: createApp({ routers: [router] }), userWith, store };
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

  it("con users:read devuelve { data, meta }, y summaries no se confunde con un :id", async () => {
    const { app, userWith } = await build();
    const reader = await userWith("lector@example.com", ["users:read"]);

    const res = await request(app)
      .get("/users/summaries?pageSize=1&q=example")
      .set("Authorization", reader);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: [
        {
          publicId: "a",
          email: "ana@example.com",
          firstName: "Ana",
          lastName: "Gómez",
          status: "ACTIVE",
        },
      ],
      meta: { page: 1, pageSize: 1, total: 2, totalPages: 2 },
    });
  });

  it("traduce sort, q y filter[status] a una consulta validada, con orden por defecto por correo", async () => {
    const { app, userWith, store } = await build();
    const reader = await userWith("lector@example.com", ["users:read"]);

    await request(app).get("/users/summaries").set("Authorization", reader);
    expect(store.lastQuery).toEqual({
      page: 1,
      pageSize: 20,
      sort: [{ field: "email", direction: "asc" }],
      q: undefined,
      filters: {},
    });

    await request(app)
      .get("/users/summaries?sort=lastName:desc&q=an&filter[status]=INACTIVE")
      .set("Authorization", reader);
    expect(store.lastQuery).toMatchObject({
      sort: [{ field: "lastName", direction: "desc" }],
      q: "an",
      filters: { status: "INACTIVE" },
    });
  });

  it.each([
    "search=ana",
    "orden=desc",
    "sort=createdAt:asc",
    "sort=publicId:asc",
    "filter[role]=Soporte",
    "filter[status]=BANEADO",
    "page=0",
  ])("rechaza con 400 lo que no está en la lista blanca: %s", async (queryString) => {
    const { app, userWith } = await build();
    const reader = await userWith("lector@example.com", ["users:read"]);

    const res = await request(app)
      .get(`/users/summaries?${queryString}`)
      .set("Authorization", reader);

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");
  });

  it("una página más allá del final es válida: 200 con data vacío y el meta correcto", async () => {
    const { app, userWith } = await build();
    const reader = await userWith("lector@example.com", ["users:read"]);

    const res = await request(app)
      .get("/users/summaries?page=9&pageSize=1")
      .set("Authorization", reader);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: [],
      meta: { page: 9, pageSize: 1, total: 2, totalPages: 2 },
    });
  });
});
