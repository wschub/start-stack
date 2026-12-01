import { describe, expect, it } from "vitest";
import { ProjectUserSummary } from "../../../../../../src/contexts/identity/application/event-handlers/project-user-summary.ts";
import type { ListQuery } from "../../../../../../src/shared/pagination.ts";
import type {
  ProjectionOutcome,
  UserChange,
  UserSummaryPage,
  UserSummaryStore,
} from "../../../../../../src/contexts/identity/application/ports/user-summary-store.ts";

/** Almacén en memoria que anota lo que recibe y responde con un resultado fijo. */
class RecordingStore implements UserSummaryStore {
  readonly changes: UserChange[] = [];
  outcome: ProjectionOutcome = "applied";

  async apply(change: UserChange): Promise<ProjectionOutcome> {
    this.changes.push(change);
    return this.outcome;
  }

  async list(_query: ListQuery): Promise<UserSummaryPage> {
    return { items: [], total: 0 };
  }
}

const ANA = "11111111-1111-4111-8111-111111111111";
const at = "2026-11-29T10:00:00.000Z";

describe("ProjectUserSummary", () => {
  it("user.status_changed proyecta el estado completo del evento, con su fecha", async () => {
    const store = new RecordingStore();

    const outcome = await new ProjectUserSummary({ store }).execute({
      id: "m-1",
      topic: "user.status_changed",
      payload: {
        name: "user.status_changed",
        occurredAt: at,
        userId: ANA,
        email: "ana@example.com",
        firstName: "Ana",
        lastName: "Gómez",
        status: "INACTIVE",
      },
    });

    expect(outcome).toBe("applied");
    expect(store.changes).toEqual([
      {
        kind: "upsert",
        messageId: "m-1",
        occurredAt: new Date(at),
        summary: {
          publicId: ANA,
          email: "ana@example.com",
          firstName: "Ana",
          lastName: "Gómez",
          status: "INACTIVE",
        },
      },
    ]);
  });

  it("user.profile_updated proyecta el nombre nuevo, y el mismo mensaje dos veces es un duplicado", async () => {
    const store = new RecordingStore();
    const projector = new ProjectUserSummary({ store });
    const message = {
      id: "m-5",
      topic: "user.profile_updated",
      payload: {
        name: "user.profile_updated",
        occurredAt: at,
        userId: ANA,
        email: "ana@example.com",
        firstName: "Anita",
        lastName: "Gómez Ruiz",
        status: "ACTIVE",
      },
    };

    expect(await projector.execute(message)).toBe("applied");
    store.outcome = "duplicate";
    expect(await projector.execute(message)).toBe("duplicate");

    expect(store.changes[0]).toMatchObject({
      kind: "upsert",
      messageId: "m-5",
      summary: { publicId: ANA, firstName: "Anita", lastName: "Gómez Ruiz" },
    });
  });

  it("user.registered también alimenta el modelo; user.password_changed no", async () => {
    const store = new RecordingStore();
    const projector = new ProjectUserSummary({ store });

    await projector.execute({
      id: "m-2",
      topic: "user.registered",
      payload: {
        name: "user.registered",
        occurredAt: at,
        userId: ANA,
        email: "ana@example.com",
        firstName: "Ana",
        lastName: "Gómez",
        status: "ACTIVE",
        locale: "es",
      },
    });
    expect(
      await projector.execute({
        id: "m-3",
        topic: "user.password_changed",
        payload: { userId: ANA, occurredAt: at },
      }),
    ).toBe("ignored");
    expect(store.changes).toHaveLength(1);
  });

  it("un evento sin datos completos falla sin escribir nada", async () => {
    const store = new RecordingStore();

    await expect(
      new ProjectUserSummary({ store }).execute({
        id: "m-4",
        topic: "user.registered",
        payload: { occurredAt: at, userId: ANA, email: "ana@example.com", firstName: "Ana" },
      }),
    ).rejects.toThrow('no valid "lastName"');
    expect(store.changes).toEqual([]);
  });
});
