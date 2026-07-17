import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { compareReconcileRows, type ReconcileRow, type ReconcileBet } from "./reconcile";
import { serializeOdds, parseLockedOdds, hydrateLockedOdds, type OddsResult } from "./pool";

/** Builds the ReconcileBet lib functions expect from a raw Prisma bet row + outcomes. */
function toReconcileBet(
  bet: {
    id: string;
    status: string;
    creatorId: string;
    opensAt: Date;
    closesAt: Date;
    reconcileBy: Date;
    lockedAt: Date | null;
    disputeWindowEndsAt: Date | null;
    rakeBps: number;
  },
  outcomes: { id: string; label: string }[],
): ReconcileBet {
  return { ...bet, outcomes } as unknown as ReconcileBet;
}

describe("compareReconcileRows", () => {
  it("sorts outstanding first — SENT, then PENDING, then CONFIRMED, VOID last", () => {
    const rows: ReconcileRow[] = [
      { status: "CONFIRMED", placedAt: "2026-07-18T09:00:00.000Z" },
      { status: "VOID", placedAt: "2026-07-18T08:00:00.000Z" },
      { status: "SENT", placedAt: "2026-07-18T10:00:00.000Z" },
      { status: "PENDING", placedAt: "2026-07-18T07:00:00.000Z" },
    ];
    const sorted = [...rows].sort(compareReconcileRows);
    expect(sorted.map((r) => r.status)).toEqual(["SENT", "PENDING", "CONFIRMED", "VOID"]);
  });

  it("breaks ties within the same status by oldest placedAt first", () => {
    const rows: ReconcileRow[] = [
      { status: "PENDING", placedAt: "2026-07-18T09:00:00.000Z" },
      { status: "PENDING", placedAt: "2026-07-18T07:00:00.000Z" },
      { status: "PENDING", placedAt: "2026-07-18T08:00:00.000Z" },
    ];
    const sorted = [...rows].sort(compareReconcileRows);
    expect(sorted.map((r) => r.placedAt)).toEqual([
      "2026-07-18T07:00:00.000Z",
      "2026-07-18T08:00:00.000Z",
      "2026-07-18T09:00:00.000Z",
    ]);
  });
});

describe("lockedOdds serialize/parse/hydrate round-trip", () => {
  const odds: OddsResult = {
    poolPaise: 1300000n,
    rakePaise: 0n,
    distributablePaise: 1300000n,
    outcomes: [
      { outcomeId: "out-a", poolPaise: 800000n, bettorCount: 2, odds: "1.63" },
      { outcomeId: "out-b", poolPaise: 500000n, bettorCount: 1, odds: "2.60" },
    ],
  };

  it("serializes bigint paise to decimal strings", () => {
    const serialized = serializeOdds(odds);
    expect(serialized.poolPaise).toBe("1300000");
    expect(serialized.distributablePaise).toBe("1300000");
    expect(serialized.outcomes[0].poolPaise).toBe("800000");
  });

  it("round-trips through JSON and back to bigint via hydrateLockedOdds", () => {
    const serialized = serializeOdds(odds);
    const roundTripped = JSON.parse(JSON.stringify(serialized));
    const parsed = parseLockedOdds(roundTripped);
    const hydrated = hydrateLockedOdds(parsed);
    expect(hydrated).toEqual(odds);
  });

  it("parseLockedOdds rejects a non-object payload", () => {
    expect(() => parseLockedOdds(null)).toThrow();
    expect(() => parseLockedOdds("nope")).toThrow();
  });
});

/**
 * Integration tests against the real local Postgres, same convention as
 * lib/contributions.test.ts — skip themselves when DATABASE_URL isn't set. Exercises
 * the B6 acceptance criterion: 4 bettors, one never pays and voids at lock, odds shift
 * accordingly, a partial top-up survives at its confirmed amount, and lock authorization
 * follows the creator-before/anyone-after-reconcileBy rule.
 */
const hasDb = !!process.env.DATABASE_URL;
const describeIfDb = hasDb ? describe : describe.skip;

describeIfDb("reconcile + lock, against a real database", () => {
  let prisma: typeof import("./db").prisma;
  const createdRoomIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdBetIds: string[] = [];

  beforeAll(async () => {
    ({ prisma } = await import("./db"));
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.dispute.deleteMany({ where: { betId: { in: createdBetIds } } });
    await prisma.auditLog.deleteMany({ where: { betId: { in: createdBetIds } } });
    await prisma.payout.deleteMany({ where: { betId: { in: createdBetIds } } });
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

  async function makeRoomWithBet(creatorId: string, opts: { closesAt: Date; reconcileBy: Date }) {
    const room = await prisma.room.create({
      data: { name: "B6 Test Room", slug: `b6-test-${Date.now()}-${Math.random().toString(36).slice(2)}`, createdById: creatorId },
    });
    createdRoomIds.push(room.id);
    await prisma.roomMember.create({ data: { roomId: room.id, userId: creatorId, role: "ADMIN" } });

    const bet = await prisma.bet.create({
      data: {
        roomId: room.id,
        creatorId,
        title: "B6 test bet",
        resolutionCriteria: "Doesn't matter for this test.",
        status: "CLOSED",
        opensAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
        closesAt: opts.closesAt,
        reconcileBy: opts.reconcileBy,
      },
    });
    createdBetIds.push(bet.id);

    const outcomeA = await prisma.outcome.create({ data: { betId: bet.id, label: "A", sortOrder: 0 } });
    const outcomeB = await prisma.outcome.create({ data: { betId: bet.id, label: "B", sortOrder: 1 } });

    return { room, bet, outcomeA, outcomeB };
  }

  async function confirmedContribution(userId: string, betId: string, outcomeId: string, amountPaise: bigint) {
    const position = await prisma.position.upsert({
      where: { betId_userId_outcomeId: { betId, userId, outcomeId } },
      create: { betId, userId, outcomeId },
      update: {},
    });
    return prisma.contribution.create({
      data: { positionId: position.id, amountPaise, status: "CONFIRMED", confirmedAt: new Date() },
    });
  }

  async function pendingContribution(userId: string, betId: string, outcomeId: string, amountPaise: bigint) {
    const position = await prisma.position.upsert({
      where: { betId_userId_outcomeId: { betId, userId, outcomeId } },
      create: { betId, userId, outcomeId },
      update: {},
    });
    return prisma.contribution.create({ data: { positionId: position.id, amountPaise } });
  }

  it("4 bettors, one never pays and is voided at lock, odds shift accordingly, a partial top-up survives at its confirmed amount", async () => {
    const { lockBet, buildReconcileView } = await import("./reconcile");
    const { computeOdds, INDICATIVE_STATUSES, FINAL_STATUSES } = await import("./pool");

    const dave = await makeUser(`dave-b6-${Date.now()}@example.test`);
    const bettor1 = await makeUser(`b1-b6-${Date.now()}@example.test`);
    const bettor2 = await makeUser(`b2-b6-${Date.now()}@example.test`);
    const bettor3 = await makeUser(`b3-b6-${Date.now()}@example.test`);
    const bettor4 = await makeUser(`b4-b6-${Date.now()}@example.test`);

    const closesAt = new Date(Date.now() - 60 * 60 * 1000);
    const reconcileBy = new Date(Date.now() + 60 * 60 * 1000); // still in the future: lock needs the creator
    const { room, bet, outcomeA, outcomeB } = await makeRoomWithBet(dave.id, { closesAt, reconcileBy });
    for (const u of [bettor1, bettor2, bettor3, bettor4]) {
      await prisma.roomMember.create({ data: { roomId: room.id, userId: u.id, role: "MEMBER" } });
    }

    await confirmedContribution(bettor1.id, bet.id, outcomeA.id, 500000n);
    // A top-up on the same position: confirmed money survives, the top-up (unconfirmed) voids.
    await pendingContribution(bettor1.id, bet.id, outcomeA.id, 200000n);
    await confirmedContribution(bettor2.id, bet.id, outcomeB.id, 500000n);
    await confirmedContribution(bettor3.id, bet.id, outcomeA.id, 300000n);
    // Bettor4 never pays — this row must void at lock.
    await pendingContribution(bettor4.id, bet.id, outcomeB.id, 200000n);

    const reconcileBet = toReconcileBet(bet, [
      { id: outcomeA.id, label: "A" },
      { id: outcomeB.id, label: "B" },
    ]);

    // Reconcile view, pre-lock: bettor1's top-up is flagged, totals reflect outstanding money.
    const view = await buildReconcileView(reconcileBet, new Date());
    expect(view.totals.outstandingBettorCount).toBe(2); // bettor1 (top-up) + bettor4
    const bettor1Rows = view.rows.filter((r) => r.user.id === bettor1.id);
    expect(bettor1Rows).toHaveLength(2);
    expect(bettor1Rows.find((r) => r.amountPaise === "200000")?.isTopUp).toBe(true);
    expect(bettor1Rows.find((r) => r.amountPaise === "500000")?.isTopUp).toBe(false);

    const { toPoolContributions, getBetPositions } = await import("./contributions");
    const positionsBefore = await getBetPositions(bet.id);
    const poolContribsBefore = toPoolContributions(positionsBefore);
    const oddsBefore = computeOdds(poolContribsBefore, [{ id: outcomeA.id }, { id: outcomeB.id }], {
      rakeBps: 0,
      includeStatuses: INDICATIVE_STATUSES,
    });
    const oddsAfterExpected = computeOdds(poolContribsBefore, [{ id: outcomeA.id }, { id: outcomeB.id }], {
      rakeBps: 0,
      includeStatuses: FINAL_STATUSES,
    });

    const oddsBeforeA = oddsBefore.outcomes.find((o) => o.outcomeId === outcomeA.id)?.odds;
    const oddsAfterAExpected = oddsAfterExpected.outcomes.find((o) => o.outcomeId === outcomeA.id)?.odds;
    expect(oddsBeforeA).not.toBe(oddsAfterAExpected);

    const { lockSummary } = await lockBet(reconcileBet, { userId: dave.id, roomRole: "ADMIN" }, new Date());

    expect(lockSummary.voidedContributions).toHaveLength(2); // bettor1's top-up + bettor4's stake
    expect(lockSummary.voidedContributions.some((v) => v.amountPaise === "200000" && v.user.id === bettor1.id)).toBe(true);
    expect(lockSummary.voidedContributions.some((v) => v.amountPaise === "200000" && v.user.id === bettor4.id)).toBe(true);
    expect(lockSummary.oddsBefore.find((o) => o.outcomeId === outcomeA.id)?.odds).toBe(oddsBeforeA);
    expect(lockSummary.oddsAfter.find((o) => o.outcomeId === outcomeA.id)?.odds).toBe(oddsAfterAExpected);
    expect(lockSummary.oddsBefore.find((o) => o.outcomeId === outcomeA.id)?.odds).not.toBe(
      lockSummary.oddsAfter.find((o) => o.outcomeId === outcomeA.id)?.odds,
    );

    const lockedBet = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });
    expect(lockedBet.status).toBe("LOCKED");
    expect(lockedBet.lockedAt).not.toBeNull();
    expect(lockedBet.lockedOdds).not.toBeNull();
    const stored = parseLockedOdds(lockedBet.lockedOdds);
    expect(stored.distributablePaise).toBe(oddsAfterExpected.distributablePaise.toString());

    // Bettor4's position survives at zero confirmed; bettor1's survives at 500000 (top-up voided).
    const bettor4Contribs = await prisma.contribution.findMany({
      where: { position: { betId: bet.id, userId: bettor4.id } },
    });
    expect(bettor4Contribs.every((c) => c.status === "VOID")).toBe(true);

    const bettor1Contribs = await prisma.contribution.findMany({
      where: { position: { betId: bet.id, userId: bettor1.id } },
      orderBy: { placedAt: "asc" },
    });
    expect(bettor1Contribs[0].status).toBe("CONFIRMED");
    expect(bettor1Contribs[0].amountPaise).toBe(500000n);
    expect(bettor1Contribs[1].status).toBe("VOID");

    const auditRows = await prisma.auditLog.findMany({ where: { betId: bet.id } });
    expect(auditRows.some((r) => r.action === "BET_LOCKED")).toBe(true);
  });

  it("a single confirmed bettor at lock -> bet VOIDs and refunds at face value", async () => {
    const { lockBet } = await import("./reconcile");

    const dave = await makeUser(`dave-b6-single-${Date.now()}@example.test`);
    const onlyBettor = await makeUser(`only-b6-${Date.now()}@example.test`);

    const closesAt = new Date(Date.now() - 60 * 60 * 1000);
    const reconcileBy = new Date(Date.now() + 60 * 60 * 1000);
    const { room, bet, outcomeA } = await makeRoomWithBet(dave.id, { closesAt, reconcileBy });
    await prisma.roomMember.create({ data: { roomId: room.id, userId: onlyBettor.id, role: "MEMBER" } });

    await confirmedContribution(onlyBettor.id, bet.id, outcomeA.id, 400000n);

    const reconcileBet = toReconcileBet(bet, [{ id: outcomeA.id, label: "A" }]);

    await lockBet(reconcileBet, { userId: dave.id, roomRole: "ADMIN" }, new Date());

    const voided = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });
    expect(voided.status).toBe("VOID");
    expect(voided.voidReason).toBe("SINGLE_BETTOR");
    expect(voided.lockedAt).toBeNull();

    const refunds = await prisma.payout.findMany({ where: { betId: bet.id } });
    expect(refunds).toHaveLength(1);
    expect(refunds[0].userId).toBe(onlyBettor.id);
    expect(refunds[0].amountPaise).toBe(400000n);
    expect(refunds[0].kind).toBe("REFUND");
  });

  it("locking before reconcileBy is creator-only; after reconcileBy, anyone's request carries it out", async () => {
    const { lockBet } = await import("./reconcile");

    const dave = await makeUser(`dave-b6-auth-${Date.now()}@example.test`);
    const stranger = await makeUser(`stranger-b6-auth-${Date.now()}@example.test`);
    const bettor = await makeUser(`bettor-b6-auth-${Date.now()}@example.test`);

    const closesAt = new Date(Date.now() - 60 * 60 * 1000);
    const reconcileBy = new Date(Date.now() - 1000); // already passed
    const { room, bet, outcomeA } = await makeRoomWithBet(dave.id, { closesAt, reconcileBy });
    await prisma.roomMember.create({ data: { roomId: room.id, userId: stranger.id, role: "MEMBER" } });
    await prisma.roomMember.create({ data: { roomId: room.id, userId: bettor.id, role: "MEMBER" } });
    await confirmedContribution(bettor.id, bet.id, outcomeA.id, 100000n);

    const reconcileBet = toReconcileBet(bet, [{ id: outcomeA.id, label: "A" }]);

    // reconcileBy has already passed, so even a non-creator's request may carry the lock out.
    const { lockSummary } = await lockBet(reconcileBet, { userId: stranger.id, roomRole: "MEMBER" }, new Date());
    expect(lockSummary).toBeTruthy();

    const locked = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });
    expect(locked.status).toBe("VOID"); // single confirmed bettor
  });

  it("before reconcileBy, a non-creator's lock attempt is refused", async () => {
    const { lockBet } = await import("./reconcile");

    const dave = await makeUser(`dave-b6-auth2-${Date.now()}@example.test`);
    const stranger = await makeUser(`stranger-b6-auth2-${Date.now()}@example.test`);

    const closesAt = new Date(Date.now() - 60 * 60 * 1000);
    const reconcileBy = new Date(Date.now() + 60 * 60 * 1000); // still in the future
    const { room, bet, outcomeA } = await makeRoomWithBet(dave.id, { closesAt, reconcileBy });
    await prisma.roomMember.create({ data: { roomId: room.id, userId: stranger.id, role: "MEMBER" } });

    const reconcileBet = toReconcileBet(bet, [{ id: outcomeA.id, label: "A" }]);

    await expect(lockBet(reconcileBet, { userId: stranger.id, roomRole: "MEMBER" }, new Date())).rejects.toMatchObject({
      code: "NOT_CREATOR",
    });
  });

  it("confirming, then re-confirming a contribution, is IMMUTABLE; a creator-only guard applies", async () => {
    const { confirmContribution } = await import("./reconcile");

    const dave = await makeUser(`dave-b6-confirm-${Date.now()}@example.test`);
    const bettor = await makeUser(`bettor-b6-confirm-${Date.now()}@example.test`);

    const closesAt = new Date(Date.now() - 60 * 60 * 1000);
    const reconcileBy = new Date(Date.now() + 60 * 60 * 1000);
    const { room, bet, outcomeA } = await makeRoomWithBet(dave.id, { closesAt, reconcileBy });
    await prisma.roomMember.create({ data: { roomId: room.id, userId: bettor.id, role: "MEMBER" } });

    const contribution = await pendingContribution(bettor.id, bet.id, outcomeA.id, 100000n);

    await expect(confirmContribution(contribution.id, bettor.id, new Date())).rejects.toMatchObject({
      code: "NOT_CREATOR",
    });

    const { contribution: confirmed } = await confirmContribution(contribution.id, dave.id, new Date());
    expect(confirmed.status).toBe("CONFIRMED");

    await expect(confirmContribution(contribution.id, dave.id, new Date())).rejects.toMatchObject({
      code: "IMMUTABLE",
    });
  });
});
