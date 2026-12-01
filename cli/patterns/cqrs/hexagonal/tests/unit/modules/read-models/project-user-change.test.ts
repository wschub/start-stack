import { describe, expect, it } from "vitest";
import { ProjectUserChange } from "../../../../src/modules/read-models/application/use-cases/project-user-change.use-case.ts";
import type { ListQuery } from "../../../../src/shared/pagination.ts";
import type {
  ProjectionOutcome,
  UserChange,
  UserSummaryPage,
  UserSummaryStore,
} from "../../../../src/modules/read-models/application/ports/user-summary-store.ts";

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

const payload = {
  publicId: "11111111-1111-4111-8111-111111111111",
  email: "ana@example.com",
  firstName: "Ana",
  lastName: "Gómez",
  status: "ACTIVE",
  occurredAt: "2026-11-29T10:00:00.000Z",
};

describe("ProjectUserChange", () => {
  it("traduce user.changed a un cambio de tipo upsert con su fecha y su identificador", async () => {
    const store = new RecordingStore();

    const outcome = await new ProjectUserChange({ store }).execute({
      id: "m-1",
      topic: "user.changed",
      payload,
    });

    expect(outcome).toBe("applied");
    expect(store.changes).toEqual([
      {
        kind: "upsert",
        messageId: "m-1",
        occurredAt: new Date("2026-11-29T10:00:00.000Z"),
        summary: {
          publicId: payload.publicId,
          email: "ana@example.com",
          firstName: "Ana",
          lastName: "Gómez",
          status: "ACTIVE",
        },
      },
    ]);
  });

  it("user.deleted produce un borrado", async () => {
    const store = new RecordingStore();

    await new ProjectUserChange({ store }).execute({
      id: "m-2",
      topic: "user.deleted",
      payload: { publicId: payload.publicId, occurredAt: payload.occurredAt },
    });

    expect(store.changes).toEqual([
      {
        kind: "delete",
        messageId: "m-2",
        occurredAt: new Date(payload.occurredAt),
        publicId: payload.publicId,
      },
    ]);
  });

  it("otros temas se ignoran sin tocar el almacén", async () => {
    const store = new RecordingStore();

    expect(
      await new ProjectUserChange({ store }).execute({
        id: "m-3",
        topic: "order.paid",
        payload: {},
      }),
    ).toBe("ignored");
    expect(store.changes).toEqual([]);
  });

  it("un mensaje mal formado falla sin escribir nada", async () => {
    const store = new RecordingStore();

    await expect(
      new ProjectUserChange({ store }).execute({
        id: "m-4",
        topic: "user.changed",
        payload: { ...payload, email: "" },
      }),
    ).rejects.toThrow('no valid "email"');
    expect(store.changes).toEqual([]);
  });

  it("transmite el resultado del almacén: un duplicado o un mensaje viejo se reporta tal cual", async () => {
    const store = new RecordingStore();
    store.outcome = "duplicate";

    expect(
      await new ProjectUserChange({ store }).execute({ id: "m-5", topic: "user.changed", payload }),
    ).toBe("duplicate");
  });
});
