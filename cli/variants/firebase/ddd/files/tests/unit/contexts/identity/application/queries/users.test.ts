import { beforeEach, describe, expect, it } from "vitest";
import { GetUser } from "../../../../../../src/contexts/identity/application/queries/get-user.query.ts";
import { ListUsers } from "../../../../../../src/contexts/identity/application/queries/list-users.query.ts";
import type { ListQuery } from "../../../../../../src/shared/pagination.ts";
import { User } from "../../../../../../src/contexts/identity/domain/aggregates/user.ts";
import { AppError } from "../../../../../../src/shared/errors/app-error.ts";
import { InMemoryUserRepository } from "../../../../../helpers/fakes.ts";

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return `${error.kind}:${error.code}`;
    throw error;
  }
  return "sin error";
}

let users: InMemoryUserRepository;

const add = async (email: string, firstName = "Ana", lastName = "Gómez") => {
  const user = User.create({
    email,
    firebaseUid: `uid-${email}`,
    authProvider: "password",
    firstName,
    lastName,
  });
  await users.add(user);
  return user;
};

beforeEach(() => {
  users = new InMemoryUserRepository();
});

describe("ListUsers", () => {
  const query = (overrides: Partial<ListQuery> = {}): ListQuery => ({
    page: 1,
    pageSize: 20,
    sort: [{ field: "email", direction: "asc" }],
    q: undefined,
    filters: {},
    ...overrides,
  });
  const emails = (page: { data: { email: string }[] }) => page.data.map((user) => user.email);

  beforeEach(async () => {
    await add("carla@example.com", "Carla", "Ruiz");
    await add("ana@example.com", "Ana", "Gómez");
    await add("beto@example.com", "Beto", "Anaya");
  });

  it("devuelve el sobre { data, meta } con la primera página, sin datos privados", async () => {
    const page = await new ListUsers({ users }).execute(query());

    expect(page.meta).toEqual({ page: 1, pageSize: 20, total: 3, totalPages: 1 });
    expect(emails(page)).toEqual(["ana@example.com", "beto@example.com", "carla@example.com"]);
    expect(JSON.stringify(page)).not.toMatch(/uid-|firebaseUid|passwordHash/);
  });

  it("cada elemento lleva sus roles (nombres)", async () => {
    const page = await new ListUsers({ users }).execute(query());

    expect(page.data.every((user) => Array.isArray(user.roles))).toBe(true);
    expect(JSON.stringify(page)).not.toMatch(/uid-|firebaseUid|passwordHash/);
  });

  it("pagina y conserva el total", async () => {
    const page = await new ListUsers({ users }).execute(query({ page: 2, pageSize: 2 }));

    expect(emails(page)).toEqual(["carla@example.com"]);
    expect(page.meta).toEqual({ page: 2, pageSize: 2, total: 3, totalPages: 2 });
  });

  it("una página más allá del final es válida: data vacío y meta correcto", async () => {
    const page = await new ListUsers({ users }).execute(query({ page: 9, pageSize: 2 }));

    expect(page.data).toEqual([]);
    expect(page.meta).toEqual({ page: 9, pageSize: 2, total: 3, totalPages: 2 });
  });

  it("busca con q en correo, nombre y apellido sin distinguir mayúsculas", async () => {
    const page = await new ListUsers({ users }).execute(query({ q: "ANA" }));

    expect(emails(page)).toEqual(["ana@example.com", "beto@example.com"]);
    expect(page.meta.total).toBe(2);
  });

  it("ordena por el criterio pedido", async () => {
    const page = await new ListUsers({ users }).execute(
      query({ sort: [{ field: "firstName", direction: "desc" }] }),
    );

    expect(emails(page)).toEqual(["carla@example.com", "beto@example.com", "ana@example.com"]);
  });

  it("filtra por estado", async () => {
    const [ana] = (await users.list(query({ q: "ana@" }))).items;
    if (ana) await users.update(ana.user.deactivate());

    const inactive = await new ListUsers({ users }).execute(
      query({ filters: { status: "INACTIVE" } }),
    );

    expect(emails(inactive)).toEqual(["ana@example.com"]);
  });
});

describe("GetUser", () => {
  it("devuelve los datos públicos o USER_NOT_FOUND", async () => {
    const ana = await add("ana@example.com");
    const getUser = new GetUser({ users });

    expect(await getUser.execute(ana.publicId)).toMatchObject({ email: "ana@example.com" });
    expect(await codeOf(getUser.execute("no-existe"))).toBe("not_found:USER_NOT_FOUND");
  });
});
