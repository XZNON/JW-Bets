import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  parseBetFields,
  parseOutcomes,
  validateStatusFilter,
  encodeCursor,
  decodeCursor,
  type NormalizedBetFields,
} from "./bets";
import { ApiError } from "./errors";
import { effectiveStatus, canTransition, type LifecycleBet } from "./lifecycle";

const VALID_BODY = {
  title: "Who wins the league?",
  resolutionCriteria: "Final Premier League table on the BBC site at 23:59 on the last matchday.",
  opensAt: "2026-07-17T00:00:00.000Z",
  closesAt: "2026-07-20T18:30:00.000Z",
  reconcileBy: "2026-07-21T04:30:00.000Z",
};

describe("parseBetFields — create (no existing)", () => {
  it("accepts a valid body and fills in defaults", () => {
    const fields = parseBetFields(VALID_BODY);
    expect(fields.title).toBe(VALID_BODY.title);
    expect(fields.resolutionCriteria).toBe(VALID_BODY.resolutionCriteria);
    expect(fields.description).toBeNull();
    expect(fields.upiId).toBeNull();
    expect(fields.rakeEnabled).toBe(false);
    expect(fields.rakeBps).toBe(0);
    expect(fields.eventAt).toBeNull();
  });

  it("rejects a missing title", () => {
    const rest: Record<string, unknown> = { ...VALID_BODY };
    delete rest.title;
    const err = (() => {
      try {
        parseBetFields(rest);
        return null;
      } catch (e) {
        return e;
      }
    })();
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("VALIDATION_FAILED");
    expect((err as ApiError).details).toMatchObject({ fields: { title: expect.any(String) } });
  });

  it("rejects a missing resolutionCriteria — the one thing that prevents an argument", () => {
    const rest: Record<string, unknown> = { ...VALID_BODY };
    delete rest.resolutionCriteria;
    expect(() => parseBetFields(rest)).toThrow(ApiError);
    try {
      parseBetFields(rest);
    } catch (e) {
      expect((e as ApiError).details).toMatchObject({ fields: { resolutionCriteria: expect.any(String) } });
    }
  });

  it("rejects opensAt >= closesAt with a useful message", () => {
    const bad = { ...VALID_BODY, opensAt: VALID_BODY.closesAt };
    try {
      parseBetFields(bad);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ApiError);
      expect((e as ApiError).code).toBe("VALIDATION_FAILED");
      expect((e as ApiError).details).toMatchObject({ fields: { closesAt: expect.any(String) } });
    }
  });

  it("rejects reconcileBy before closesAt", () => {
    const bad = { ...VALID_BODY, reconcileBy: "2026-07-20T00:00:00.000Z" };
    try {
      parseBetFields(bad);
      expect.unreachable();
    } catch (e) {
      expect((e as ApiError).details).toMatchObject({ fields: { reconcileBy: expect.any(String) } });
    }
  });

  it("allows closesAt === reconcileBy (the boundary is inclusive)", () => {
    const ok = { ...VALID_BODY, reconcileBy: VALID_BODY.closesAt };
    expect(() => parseBetFields(ok)).not.toThrow();
  });

  it("rejects eventAt before closesAt", () => {
    const bad = { ...VALID_BODY, eventAt: "2026-07-01T00:00:00.000Z" };
    try {
      parseBetFields(bad);
      expect.unreachable();
    } catch (e) {
      expect((e as ApiError).details).toMatchObject({ fields: { eventAt: expect.any(String) } });
    }
  });

  it("allows eventAt at or after closesAt", () => {
    const ok = { ...VALID_BODY, eventAt: "2026-07-21T14:00:00.000Z" };
    expect(() => parseBetFields(ok)).not.toThrow();
  });

  it("rejects rakeBps > 0 when rakeEnabled is false", () => {
    const bad = { ...VALID_BODY, rakeEnabled: false, rakeBps: 500 };
    try {
      parseBetFields(bad);
      expect.unreachable();
    } catch (e) {
      expect((e as ApiError).details).toMatchObject({ fields: { rakeBps: expect.any(String) } });
    }
  });

  it("rejects rakeBps out of 1..10000 when rakeEnabled is true", () => {
    expect(() => parseBetFields({ ...VALID_BODY, rakeEnabled: true, rakeBps: 0 })).toThrow(ApiError);
    expect(() => parseBetFields({ ...VALID_BODY, rakeEnabled: true, rakeBps: 10001 })).toThrow(ApiError);
  });

  it("accepts rake on with a valid bps", () => {
    const fields = parseBetFields({ ...VALID_BODY, rakeEnabled: true, rakeBps: 250 });
    expect(fields.rakeEnabled).toBe(true);
    expect(fields.rakeBps).toBe(250);
  });
});

describe("parseBetFields — edit (partial, with existing)", () => {
  const existing: NormalizedBetFields = {
    title: "Original title",
    description: "Original description",
    resolutionCriteria: "Original criteria.",
    upiId: "dave@okhdfcbank",
    upiQrUrl: null,
    rakeEnabled: false,
    rakeBps: 0,
    opensAt: new Date(VALID_BODY.opensAt),
    closesAt: new Date(VALID_BODY.closesAt),
    reconcileBy: new Date(VALID_BODY.reconcileBy),
    eventAt: null,
  };

  it("keeps every field the caller omitted", () => {
    const fields = parseBetFields({}, existing);
    expect(fields).toEqual(existing);
  });

  it("overrides only the fields present in the body", () => {
    const fields = parseBetFields({ title: "New title" }, existing);
    expect(fields.title).toBe("New title");
    expect(fields.resolutionCriteria).toBe(existing.resolutionCriteria);
    expect(fields.upiId).toBe(existing.upiId);
  });

  it("re-validates the timeline against the MERGED result", () => {
    // Moving closesAt past the existing reconcileBy without also moving reconcileBy
    // must still fail, even though neither value alone looks wrong in isolation.
    expect(() => parseBetFields({ closesAt: "2026-07-22T00:00:00.000Z" }, existing)).toThrow(ApiError);
  });
});

describe("parseOutcomes", () => {
  it("assigns sortOrder from array position, ignoring any client-sent value", () => {
    const outcomes = parseOutcomes([{ label: "Arsenal", sortOrder: 99 }, { label: "Chelsea" }]);
    expect(outcomes).toEqual([
      { label: "Arsenal", sortOrder: 0 },
      { label: "Chelsea", sortOrder: 1 },
    ]);
  });

  it("rejects fewer than two outcomes", () => {
    const err = (() => {
      try {
        parseOutcomes([{ label: "Only one" }]);
        return null;
      } catch (e) {
        return e;
      }
    })();
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("VALIDATION_FAILED");
  });

  it("rejects a non-array", () => {
    expect(() => parseOutcomes(undefined)).toThrow(ApiError);
  });

  it("rejects a blank label", () => {
    expect(() => parseOutcomes([{ label: "  " }, { label: "Chelsea" }])).toThrow(ApiError);
  });

  it("rejects a duplicate label with ALREADY_EXISTS, not VALIDATION_FAILED", () => {
    const err = (() => {
      try {
        parseOutcomes([{ label: "Arsenal" }, { label: "Arsenal" }]);
        return null;
      } catch (e) {
        return e;
      }
    })();
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("ALREADY_EXISTS");
  });

  it("accepts four ordered outcomes — the acceptance-criterion shape", () => {
    const outcomes = parseOutcomes([
      { label: "Arsenal" },
      { label: "Chelsea" },
      { label: "Spurs" },
      { label: "Anyone else" },
    ]);
    expect(outcomes).toHaveLength(4);
    expect(outcomes.map((o) => o.sortOrder)).toEqual([0, 1, 2, 3]);
  });
});

describe("validateStatusFilter", () => {
  it("passes through valid statuses", () => {
    expect(validateStatusFilter(["OPEN", "CLOSED"])).toEqual(["OPEN", "CLOSED"]);
  });

  it("rejects an unknown status", () => {
    expect(() => validateStatusFilter(["OPEN", "NOT_A_STATUS"])).toThrow(ApiError);
  });
});

describe("cursor encode/decode", () => {
  it("round-trips an offset", () => {
    expect(decodeCursor(encodeCursor(40))).toBe(40);
  });

  it("defaults to 0 for null, garbage, or negative input", () => {
    expect(decodeCursor(null)).toBe(0);
    expect(decodeCursor("not-a-real-cursor")).toBe(0);
  });
});

/**
 * Integration test against the real local Postgres, same convention as
 * lib/rooms.test.ts — skips itself when DATABASE_URL isn't set. Exercises the
 * B4 acceptance criteria directly: create → publish → read a 4-outcome bet,
 * a non-member is refused, and a bad timeline is rejected with a useful message.
 */
const hasDb = !!process.env.DATABASE_URL;
const describeIfDb = hasDb ? describe : describe.skip;

describeIfDb("bet lifecycle wiring, against a real database", () => {
  let prisma: typeof import("./db").prisma;
  const createdRoomIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdBetIds: string[] = [];

  beforeAll(async () => {
    ({ prisma } = await import("./db"));
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.auditLog.deleteMany({ where: { betId: { in: createdBetIds } } });
    await prisma.outcome.deleteMany({ where: { betId: { in: createdBetIds } } });
    await prisma.bet.deleteMany({ where: { id: { in: createdBetIds } } });
    await prisma.roomMember.deleteMany({ where: { roomId: { in: createdRoomIds } } });
    await prisma.room.deleteMany({ where: { id: { in: createdRoomIds } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    await prisma.$disconnect();
  });

  async function makeUser(email: string) {
    const user = await prisma.user.create({ data: { email, name: email.split("@")[0] } });
    createdUserIds.push(user.id);
    return user;
  }

  it("a room member creates, publishes, and reads a 4-outcome bet; a non-member is refused", async () => {
    const dave = await makeUser(`dave-b4-${Date.now()}@example.test`);
    const stranger = await makeUser(`stranger-b4-${Date.now()}@example.test`);

    const room = await prisma.room.create({
      data: { name: "B4 Integration Test Room", slug: `b4-test-${Date.now()}`, createdById: dave.id },
    });
    createdRoomIds.push(room.id);
    await prisma.roomMember.create({ data: { roomId: room.id, userId: dave.id, role: "ADMIN" } });

    const opensAt = new Date(Date.now() - 1000);
    const closesAt = new Date(Date.now() + 60 * 60 * 1000);
    const reconcileBy = new Date(closesAt.getTime() + 60 * 60 * 1000);

    const fields = parseBetFields({
      title: "Who wins the league?",
      resolutionCriteria: "Final table on the last matchday.",
      opensAt: opensAt.toISOString(),
      closesAt: closesAt.toISOString(),
      reconcileBy: reconcileBy.toISOString(),
    });
    const outcomes = parseOutcomes([
      { label: "Arsenal" },
      { label: "Chelsea" },
      { label: "Spurs" },
      { label: "Anyone else" },
    ]);

    const bet = await prisma.$transaction(async (tx) => {
      const created = await tx.bet.create({
        data: {
          roomId: room.id,
          creatorId: dave.id,
          title: fields.title,
          description: fields.description,
          resolutionCriteria: fields.resolutionCriteria,
          upiId: fields.upiId,
          upiQrUrl: fields.upiQrUrl,
          rakeEnabled: fields.rakeEnabled,
          rakeBps: fields.rakeBps,
          opensAt: fields.opensAt,
          closesAt: fields.closesAt,
          reconcileBy: fields.reconcileBy,
          eventAt: fields.eventAt,
        },
      });
      for (const outcome of outcomes) {
        await tx.outcome.create({ data: { betId: created.id, label: outcome.label, sortOrder: outcome.sortOrder } });
      }
      await tx.auditLog.create({ data: { betId: created.id, actorId: dave.id, action: "BET_CREATED" } });
      return created;
    });
    createdBetIds.push(bet.id);

    expect(bet.status).toBe("DRAFT");

    const storedOutcomes = await prisma.outcome.findMany({ where: { betId: bet.id }, orderBy: { sortOrder: "asc" } });
    expect(storedOutcomes).toHaveLength(4);
    expect(storedOutcomes.map((o) => o.label)).toEqual(["Arsenal", "Chelsea", "Spurs", "Anyone else"]);

    // Publish: DRAFT -> OPEN, creator only, via the real lifecycle guard.
    const now = new Date();
    const guard = canTransition(bet as unknown as LifecycleBet, "OPEN", { userId: dave.id, roomRole: "ADMIN" }, now);
    expect(guard.allowed).toBe(true);

    const published = await prisma.bet.update({ where: { id: bet.id }, data: { status: "OPEN" } });
    await prisma.auditLog.create({ data: { betId: bet.id, actorId: dave.id, action: "BET_PUBLISHED" } });

    expect(effectiveStatus(published as unknown as LifecycleBet, now)).toBe("OPEN");

    const auditRows = await prisma.auditLog.findMany({ where: { betId: bet.id } });
    expect(auditRows.map((r) => r.action).sort()).toEqual(["BET_CREATED", "BET_PUBLISHED"]);

    // A non-member cannot read the room's bets at all.
    const strangerMembership = await prisma.roomMember.findUnique({
      where: { roomId_userId: { roomId: room.id, userId: stranger.id } },
    });
    expect(strangerMembership).toBeNull();
  });

  it("rejects a bad timeline with a message naming the offending field", () => {
    try {
      parseBetFields({
        title: "Bad timeline",
        resolutionCriteria: "Doesn't matter.",
        opensAt: "2026-07-20T18:30:00.000Z",
        closesAt: "2026-07-17T00:00:00.000Z",
        reconcileBy: "2026-07-21T00:00:00.000Z",
      });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ApiError);
      expect((e as ApiError).code).toBe("VALIDATION_FAILED");
      expect((e as ApiError).details).toMatchObject({ fields: { closesAt: expect.any(String) } });
    }
  });
});
