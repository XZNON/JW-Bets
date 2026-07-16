import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { parseAmountPaise, parseOutcomeId, guardToError } from "./contributions";
import { ApiError } from "./errors";
import type { Guard } from "./lifecycle";

describe("parseAmountPaise", () => {
  it("accepts a positive integer string of paise", () => {
    expect(parseAmountPaise("500000")).toBe(500000n);
  });

  it("rejects a non-string", () => {
    expect(() => parseAmountPaise(500000)).toThrow(ApiError);
  });

  it("rejects a decimal string — paise is already the smallest unit", () => {
    expect(() => parseAmountPaise("5000.50")).toThrow(ApiError);
  });

  it("rejects a negative string", () => {
    expect(() => parseAmountPaise("-500000")).toThrow(ApiError);
  });

  it("rejects zero", () => {
    try {
      parseAmountPaise("0");
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ApiError);
      expect((e as ApiError).code).toBe("VALIDATION_FAILED");
    }
  });

  it("rejects junk", () => {
    expect(() => parseAmountPaise("₹500")).toThrow(ApiError);
    expect(() => parseAmountPaise("")).toThrow(ApiError);
  });
});

describe("parseOutcomeId", () => {
  it("accepts a non-empty string", () => {
    expect(parseOutcomeId("clx0out00001")).toBe("clx0out00001");
  });

  it("rejects a missing outcomeId", () => {
    expect(() => parseOutcomeId(undefined)).toThrow(ApiError);
    expect(() => parseOutcomeId("")).toThrow(ApiError);
  });
});

describe("guardToError", () => {
  const closesAt = new Date("2026-07-20T18:30:00.000Z");
  const now = new Date("2026-07-20T18:30:04.120Z");

  it("attaches closesAt/serverTime details for BET_CLOSED, per docs/API.md", () => {
    const guard: Guard = { allowed: false, code: "BET_CLOSED", reason: "This bet is closed." };
    const err = guardToError(guard, { closesAt }, now);
    expect(err.code).toBe("BET_CLOSED");
    expect(err.details).toEqual({ closesAt: closesAt.toISOString(), serverTime: now.toISOString() });
  });

  it("leaves other denials bare", () => {
    const guard: Guard = { allowed: false, code: "FORBIDDEN" as never, reason: "Nope." };
    const err = guardToError(guard, { closesAt }, now);
    expect(err.code).toBe("FORBIDDEN");
    expect(err.details).toBeUndefined();
  });
});

/**
 * Integration test against the real local Postgres, same convention as
 * lib/bets.test.ts — skips itself when DATABASE_URL isn't set. Exercises the B5
 * acceptance criteria directly: two users bet on different outcomes and
 * indicative odds move, provisional stays true, a late contribution is
 * rejected, and a top-up creates a second row summing into one position.
 */
const hasDb = !!process.env.DATABASE_URL;
const describeIfDb = hasDb ? describe : describe.skip;

describeIfDb("contributions, against a real database", () => {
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
    await prisma.contribution.deleteMany({ where: { position: { betId: { in: createdBetIds } } } });
    await prisma.position.deleteMany({ where: { betId: { in: createdBetIds } } });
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

  it("two bettors on different outcomes move indicative odds; a late contribution is rejected; a top-up merges into one position", async () => {
    const { placeContribution, buildOddsPreview, getBetPositions, toPoolContributions } = await import(
      "./contributions"
    );
    const { canPlaceContribution } = await import("./lifecycle");
    const { computeOdds, INDICATIVE_STATUSES } = await import("./pool");

    const dave = await makeUser(`dave-b5-${Date.now()}@example.test`);
    const priya = await makeUser(`priya-b5-${Date.now()}@example.test`);

    const room = await prisma.room.create({
      data: { name: "B5 Integration Test Room", slug: `b5-test-${Date.now()}`, createdById: dave.id },
    });
    createdRoomIds.push(room.id);
    await prisma.roomMember.create({ data: { roomId: room.id, userId: dave.id, role: "ADMIN" } });
    await prisma.roomMember.create({ data: { roomId: room.id, userId: priya.id, role: "MEMBER" } });

    const opensAt = new Date(Date.now() - 60 * 1000);
    const closesAt = new Date(Date.now() + 2000); // closes in 2s, so we can also test the late rejection
    const reconcileBy = new Date(closesAt.getTime() + 60 * 60 * 1000);

    const bet = await prisma.bet.create({
      data: {
        roomId: room.id,
        creatorId: dave.id,
        title: "Arsenal vs Chelsea",
        resolutionCriteria: "Full-time result.",
        status: "OPEN",
        opensAt,
        closesAt,
        reconcileBy,
      },
    });
    createdBetIds.push(bet.id);

    const arsenal = await prisma.outcome.create({ data: { betId: bet.id, label: "Arsenal", sortOrder: 0 } });
    const chelsea = await prisma.outcome.create({ data: { betId: bet.id, label: "Chelsea", sortOrder: 1 } });

    const betRow = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id }, include: { outcomes: true } });

    // Dave bets 5,000 on Arsenal, Priya bets 5,000 on Chelsea — even odds to start.
    const daveResult = await placeContribution(betRow as never, dave.id, arsenal.id, 500000n, new Date());
    const priyaResult = await placeContribution(betRow as never, priya.id, chelsea.id, 500000n, new Date());

    let positions = await getBetPositions(bet.id);
    let odds = computeOdds(toPoolContributions(positions), betRow.outcomes, {
      rakeBps: 0,
      includeStatuses: INDICATIVE_STATUSES,
    });
    expect(odds.outcomes.find((o) => o.outcomeId === arsenal.id)?.odds).toBe("2.00");
    expect(odds.outcomes.find((o) => o.outcomeId === chelsea.id)?.odds).toBe("2.00");

    // Priya tops up 15,000 more on Chelsea — a SECOND row, same position, merged total.
    await placeContribution(betRow as never, priya.id, chelsea.id, 1500000n, new Date());
    positions = await getBetPositions(bet.id);
    const priyaPosition = positions.find((p) => p.userId === priya.id && p.outcomeId === chelsea.id)!;
    expect(priyaPosition.contributions).toHaveLength(2);
    const total = priyaPosition.contributions.reduce((sum, c) => sum + c.amountPaise, 0n);
    expect(total).toBe(2000000n);

    // Odds moved: Chelsea now has more money in the pool than Arsenal.
    odds = computeOdds(toPoolContributions(positions), betRow.outcomes, {
      rakeBps: 0,
      includeStatuses: INDICATIVE_STATUSES,
    });
    const arsenalOdds = Number(odds.outcomes.find((o) => o.outcomeId === arsenal.id)?.odds);
    const chelseaOdds = Number(odds.outcomes.find((o) => o.outcomeId === chelsea.id)?.odds);
    expect(arsenalOdds).toBeGreaterThan(chelseaOdds);

    // Preview is provisional and matches computeOdds' read of the same pool.
    const preview = await buildOddsPreview(betRow as never, dave.id, arsenal.id, 100000n, new Date());
    expect(preview.provisional).toBe(true);

    const auditRows = await prisma.auditLog.findMany({ where: { betId: bet.id } });
    expect(auditRows.filter((r) => r.action === "CONTRIBUTION_PLACED")).toHaveLength(3);
    expect(daveResult.contributionId).toBeTruthy();
    expect(priyaResult.contributionId).toBeTruthy();

    // Wait for closesAt to pass, then a contribution one second after must be rejected.
    await new Promise((resolve) => setTimeout(resolve, 2100));
    const afterClose = new Date();
    expect(canPlaceContribution(betRow as never, afterClose).allowed).toBe(false);

    await expect(
      placeContribution(betRow as never, dave.id, arsenal.id, 100000n, afterClose),
    ).rejects.toMatchObject({ code: "BET_CLOSED" });
  }, 10000);
});
