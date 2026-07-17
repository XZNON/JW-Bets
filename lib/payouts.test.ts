import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { DISPUTE_WINDOW_MS, resolveBet, generatePayouts, type ResolveBet, type GeneratePayoutsBet } from "./payouts";
import { ApiError } from "./errors";

describe("DISPUTE_WINDOW_MS", () => {
  it("is exactly 24 hours", () => {
    expect(DISPUTE_WINDOW_MS).toBe(24 * 60 * 60 * 1000);
  });
});

/**
 * These guard-denial paths all throw before the function ever touches the database —
 * every precondition check runs synchronously ahead of the first `await prisma...` —
 * so they're testable without DATABASE_URL, same spirit as contributions.test.ts's
 * `guardToError` tests.
 */
describe("resolveBet — guard denials (no database touched)", () => {
  const baseBet = {
    creatorId: "dave",
    opensAt: new Date("2026-07-17T00:00:00.000Z"),
    closesAt: new Date("2026-07-18T00:00:00.000Z"),
    reconcileBy: new Date("2026-07-18T06:00:00.000Z"),
    id: "bet-1",
    outcomes: [{ id: "out-a" }, { id: "out-b" }],
  };

  it("rejects resolving a bet that isn't LOCKED", async () => {
    const bet: ResolveBet = { ...baseBet, status: "OPEN", lockedAt: null, disputeWindowEndsAt: null };
    await expect(resolveBet(bet, "out-a", { userId: "dave", roomRole: "ADMIN" }, new Date())).rejects.toMatchObject({
      code: "INVALID_TRANSITION",
    });
  });

  it("rejects a non-creator resolving", async () => {
    const bet: ResolveBet = { ...baseBet, status: "LOCKED", lockedAt: new Date(), disputeWindowEndsAt: null };
    await expect(
      resolveBet(bet, "out-a", { userId: "someone-else", roomRole: "MEMBER" }, new Date()),
    ).rejects.toMatchObject({ code: "NOT_CREATOR" });
  });

  it("blocks a creator resolving past a dispute freeze — BET_DISPUTED outranks NOT_CREATOR", async () => {
    const bet: ResolveBet = {
      ...baseBet,
      status: "DISPUTED",
      lockedAt: new Date(),
      disputeWindowEndsAt: new Date(Date.now() + 1000),
    };
    await expect(resolveBet(bet, "out-a", { userId: "dave", roomRole: "ADMIN" }, new Date())).rejects.toMatchObject({
      code: "BET_DISPUTED",
    });
  });

  it("rejects an outcome that isn't on the bet, after the guard passes", async () => {
    const bet: ResolveBet = { ...baseBet, status: "LOCKED", lockedAt: new Date(), disputeWindowEndsAt: null };
    await expect(
      resolveBet(bet, "not-a-real-outcome", { userId: "dave", roomRole: "ADMIN" }, new Date()),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("generatePayouts — precondition denials (no database touched)", () => {
  const baseBet = {
    creatorId: "dave",
    opensAt: new Date("2026-07-17T00:00:00.000Z"),
    closesAt: new Date("2026-07-18T00:00:00.000Z"),
    reconcileBy: new Date("2026-07-18T06:00:00.000Z"),
    id: "bet-1",
    rakeBps: 0,
    winningOutcomeId: "out-a",
    lockedOdds: null,
    lockedAt: new Date("2026-07-18T06:00:00.000Z"),
  };

  it("rejects a non-creator", async () => {
    const bet: GeneratePayoutsBet = {
      ...baseBet,
      status: "RESOLVED",
      disputeWindowEndsAt: new Date(Date.now() - 1000),
    };
    await expect(generatePayouts(bet, "not-the-creator", new Date())).rejects.toMatchObject({
      code: "NOT_CREATOR",
    });
  });

  it("rejects a bet that isn't RESOLVED", async () => {
    const bet: GeneratePayoutsBet = { ...baseBet, status: "LOCKED", disputeWindowEndsAt: null };
    await expect(generatePayouts(bet, "dave", new Date())).rejects.toMatchObject({
      code: "INVALID_TRANSITION",
    });
  });

  it("rejects generating payouts before the dispute window closes, with details.disputeWindowEndsAt", async () => {
    const disputeWindowEndsAt = new Date(Date.now() + 60 * 60 * 1000);
    const bet: GeneratePayoutsBet = { ...baseBet, status: "RESOLVED", disputeWindowEndsAt };
    try {
      await generatePayouts(bet, "dave", new Date());
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ApiError);
      expect((e as ApiError).code).toBe("INVALID_TRANSITION");
      expect((e as ApiError).details).toEqual({ disputeWindowEndsAt: disputeWindowEndsAt.toISOString() });
    }
  });
});

/**
 * Integration tests against the real local Postgres — skip themselves when
 * DATABASE_URL isn't set. Picks up where lib/reconcile.test.ts's acceptance path
 * leaves off: a locked, multi-bettor pool resolves and pays out, summing EXACTLY to
 * the distributable pool; nobody backing the winner voids and refunds at face value
 * with no rake taken; the creator can't confirm someone else's payout; and once every
 * payout confirms, the bet settles.
 */
const hasDb = !!process.env.DATABASE_URL;
const describeIfDb = hasDb ? describe : describe.skip;

describeIfDb("resolve + payouts, against a real database", () => {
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

  async function makeLockedBet(
    creatorId: string,
    opts: { rakeEnabled: boolean; rakeBps: number },
  ) {
    const room = await prisma.room.create({
      data: { name: "B6 Payouts Test Room", slug: `b6-payouts-${Date.now()}-${Math.random().toString(36).slice(2)}`, createdById: creatorId },
    });
    createdRoomIds.push(room.id);
    await prisma.roomMember.create({ data: { roomId: room.id, userId: creatorId, role: "ADMIN" } });

    const bet = await prisma.bet.create({
      data: {
        roomId: room.id,
        creatorId,
        title: "B6 payouts test bet",
        resolutionCriteria: "Doesn't matter for this test.",
        status: "CLOSED",
        opensAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
        closesAt: new Date(Date.now() - 60 * 60 * 1000),
        reconcileBy: new Date(Date.now() - 30 * 60 * 1000),
        rakeEnabled: opts.rakeEnabled,
        rakeBps: opts.rakeBps,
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

  it("locks, resolves, and pays out a 3-bettor pool with rake, summing exactly to the distributable pool", async () => {
    const { lockBet } = await import("./reconcile");

    const dave = await makeUser(`dave-payouts-${Date.now()}@example.test`);
    const bettor1 = await makeUser(`b1-payouts-${Date.now()}@example.test`);
    const bettor2 = await makeUser(`b2-payouts-${Date.now()}@example.test`);
    const bettor3 = await makeUser(`b3-payouts-${Date.now()}@example.test`);

    const { room, bet, outcomeA, outcomeB } = await makeLockedBet(dave.id, { rakeEnabled: true, rakeBps: 500 });
    for (const u of [bettor1, bettor2, bettor3]) {
      await prisma.roomMember.create({ data: { roomId: room.id, userId: u.id, role: "MEMBER" } });
    }

    await confirmedContribution(bettor1.id, bet.id, outcomeA.id, 500000n);
    await confirmedContribution(bettor2.id, bet.id, outcomeA.id, 300000n);
    await confirmedContribution(bettor3.id, bet.id, outcomeB.id, 700000n);

    const reconcileBet = {
      id: bet.id,
      status: bet.status,
      creatorId: bet.creatorId,
      opensAt: bet.opensAt,
      closesAt: bet.closesAt,
      reconcileBy: bet.reconcileBy,
      lockedAt: bet.lockedAt,
      disputeWindowEndsAt: bet.disputeWindowEndsAt,
      rakeBps: bet.rakeBps,
      outcomes: [
        { id: outcomeA.id, label: "A" },
        { id: outcomeB.id, label: "B" },
      ],
    } as never;
    await lockBet(reconcileBet, { userId: dave.id, roomRole: "ADMIN" }, new Date());

    const locked = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });
    expect(locked.status).toBe("LOCKED");

    const resolveBetArg = {
      id: bet.id,
      status: locked.status,
      creatorId: locked.creatorId,
      opensAt: locked.opensAt,
      closesAt: locked.closesAt,
      reconcileBy: locked.reconcileBy,
      lockedAt: locked.lockedAt,
      disputeWindowEndsAt: locked.disputeWindowEndsAt,
      outcomes: [{ id: outcomeA.id }, { id: outcomeB.id }],
    } as never;
    await resolveBet(resolveBetArg, outcomeA.id, { userId: dave.id, roomRole: "ADMIN" }, new Date());

    // Simulate the 24h dispute window having elapsed.
    await prisma.bet.update({ where: { id: bet.id }, data: { disputeWindowEndsAt: new Date(Date.now() - 1000) } });
    const resolved = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });

    const payoutsBetArg = {
      id: bet.id,
      status: resolved.status,
      creatorId: resolved.creatorId,
      opensAt: resolved.opensAt,
      closesAt: resolved.closesAt,
      reconcileBy: resolved.reconcileBy,
      lockedAt: resolved.lockedAt,
      disputeWindowEndsAt: resolved.disputeWindowEndsAt,
      rakeBps: resolved.rakeBps,
      winningOutcomeId: resolved.winningOutcomeId,
      lockedOdds: resolved.lockedOdds,
    } as never;

    const result = await generatePayouts(payoutsBetArg, dave.id, new Date());

    // pool = 1,500,000; rake @5% = 75,000; distributable = 1,425,000.
    expect(result.distributablePaise).toBe(1425000n);
    expect(result.sumPayoutsPaise).toBe(1425000n);
    expect(result.payouts.every((p) => p.kind === "WIN")).toBe(true);
    const byUser = new Map(result.payouts.map((p) => [p.userId, p.amountPaise]));
    expect(byUser.get(bettor1.id)).toBe(890625n);
    expect(byUser.get(bettor2.id)).toBe(534375n);
    expect(byUser.has(bettor3.id)).toBe(false); // bettor3 backed the losing outcome

    // Creator cannot confirm someone else's payout.
    const bettor1Payout = result.payouts.find((p) => p.userId === bettor1.id)!;
    await expect(
      (await import("./payouts")).confirmPayout(bettor1Payout.id, dave.id, new Date()),
    ).rejects.toMatchObject({ code: "NOT_WINNER" });

    // Creator marks each sent; each payee confirms; the bet settles once every payout is confirmed.
    const { markPayoutSent, confirmPayout } = await import("./payouts");
    for (const payout of result.payouts) {
      await markPayoutSent(payout.id, dave.id, new Date());
    }
    for (const payout of result.payouts) {
      await confirmPayout(payout.id, payout.userId, new Date());
    }

    const settled = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });
    expect(settled.status).toBe("SETTLED");
  });

  it("nobody backed the winner -> VOID, refunds at face value, no rake taken", async () => {
    const { lockBet } = await import("./reconcile");

    const dave = await makeUser(`dave-novoter-${Date.now()}@example.test`);
    const bettor1 = await makeUser(`b1-novoter-${Date.now()}@example.test`);
    const bettor2 = await makeUser(`b2-novoter-${Date.now()}@example.test`);

    const { room, bet, outcomeA, outcomeB } = await makeLockedBet(dave.id, { rakeEnabled: true, rakeBps: 1000 });
    for (const u of [bettor1, bettor2]) {
      await prisma.roomMember.create({ data: { roomId: room.id, userId: u.id, role: "MEMBER" } });
    }

    // Everyone backs A; B wins.
    await confirmedContribution(bettor1.id, bet.id, outcomeA.id, 500000n);
    await confirmedContribution(bettor2.id, bet.id, outcomeA.id, 300000n);

    const reconcileBet = {
      id: bet.id,
      status: bet.status,
      creatorId: bet.creatorId,
      opensAt: bet.opensAt,
      closesAt: bet.closesAt,
      reconcileBy: bet.reconcileBy,
      lockedAt: bet.lockedAt,
      disputeWindowEndsAt: bet.disputeWindowEndsAt,
      rakeBps: bet.rakeBps,
      outcomes: [
        { id: outcomeA.id, label: "A" },
        { id: outcomeB.id, label: "B" },
      ],
    } as never;
    await lockBet(reconcileBet, { userId: dave.id, roomRole: "ADMIN" }, new Date());
    const locked = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });

    const resolveBetArg = {
      id: bet.id,
      status: locked.status,
      creatorId: locked.creatorId,
      opensAt: locked.opensAt,
      closesAt: locked.closesAt,
      reconcileBy: locked.reconcileBy,
      lockedAt: locked.lockedAt,
      disputeWindowEndsAt: locked.disputeWindowEndsAt,
      outcomes: [{ id: outcomeA.id }, { id: outcomeB.id }],
    } as never;
    // Nobody backed B — the winner.
    await resolveBet(resolveBetArg, outcomeB.id, { userId: dave.id, roomRole: "ADMIN" }, new Date());
    await prisma.bet.update({ where: { id: bet.id }, data: { disputeWindowEndsAt: new Date(Date.now() - 1000) } });
    const resolved = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });

    const payoutsBetArg = {
      id: bet.id,
      status: resolved.status,
      creatorId: resolved.creatorId,
      opensAt: resolved.opensAt,
      closesAt: resolved.closesAt,
      reconcileBy: resolved.reconcileBy,
      lockedAt: resolved.lockedAt,
      disputeWindowEndsAt: resolved.disputeWindowEndsAt,
      rakeBps: resolved.rakeBps,
      winningOutcomeId: resolved.winningOutcomeId,
      lockedOdds: resolved.lockedOdds,
    } as never;

    const result = await generatePayouts(payoutsBetArg, dave.id, new Date());

    expect(result.payouts.every((p) => p.kind === "REFUND")).toBe(true);
    const byUser = new Map(result.payouts.map((p) => [p.userId, p.amountPaise]));
    expect(byUser.get(bettor1.id)).toBe(500000n); // face value — no rake on a refund
    expect(byUser.get(bettor2.id)).toBe(300000n);
    expect(result.distributablePaise).toBe(800000n); // full confirmed pool, rake ignored

    const voided = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });
    expect(voided.status).toBe("VOID");
    expect(voided.voidReason).toBe("NOBODY_BACKED_WINNER");
  });
});
