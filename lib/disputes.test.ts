import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  disputeTarget,
  raiseDispute,
  resolveDispute,
  voidBet,
  finalizePendingVoid,
  type RaiseDisputeBet,
  type ResolveDisputeBet,
  type VoidBetBet,
  type FinalizePendingVoidBet,
  type DisputeRecord,
} from "./disputes";

describe("disputeTarget — the whole polarity rule", () => {
  it("RESOLVED + UPHELD -> VOID", () => {
    expect(disputeTarget("RESOLVED", "UPHELD")).toBe("VOID");
  });
  it("RESOLVED + REJECTED -> RESOLVED (payouts proceed)", () => {
    expect(disputeTarget("RESOLVED", "REJECTED")).toBe("RESOLVED");
  });
  it("VOID + UPHELD -> RESOLVED (void reversed, no refunds)", () => {
    expect(disputeTarget("VOID", "UPHELD")).toBe("RESOLVED");
  });
  it("VOID + REJECTED -> VOID (the pending void stands, refunds now)", () => {
    expect(disputeTarget("VOID", "REJECTED")).toBe("VOID");
  });
});

/**
 * Guard-denial paths all throw before the function ever touches the database — every
 * precondition runs synchronously ahead of the first `await prisma...` — mirroring
 * lib/payouts.test.ts's guard-denial suite.
 */
describe("raiseDispute — guard denial (no database touched)", () => {
  const baseBet = {
    id: "bet-1",
    creatorId: "dave",
    opensAt: new Date("2026-07-17T00:00:00.000Z"),
    closesAt: new Date("2026-07-18T00:00:00.000Z"),
    reconcileBy: new Date("2026-07-18T06:00:00.000Z"),
  };

  it("rejects disputing a bet with no result yet", async () => {
    const bet: RaiseDisputeBet = { ...baseBet, status: "LOCKED", lockedAt: new Date(), disputeWindowEndsAt: null };
    await expect(
      raiseDispute(bet, "Not resolved yet.", { userId: "member", roomRole: "MEMBER" }, new Date()),
    ).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
  });

  it("rejects once the dispute window has closed", async () => {
    const bet: RaiseDisputeBet = {
      ...baseBet,
      status: "RESOLVED",
      lockedAt: new Date(),
      disputeWindowEndsAt: new Date(Date.now() - 1000),
    };
    await expect(
      raiseDispute(bet, "Too late.", { userId: "member", roomRole: "MEMBER" }, new Date()),
    ).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
  });
});

describe("resolveDispute — guard denials (no database touched)", () => {
  const baseBet: ResolveDisputeBet = {
    id: "bet-1",
    creatorId: "dave",
    opensAt: new Date("2026-07-17T00:00:00.000Z"),
    closesAt: new Date("2026-07-18T00:00:00.000Z"),
    reconcileBy: new Date("2026-07-18T06:00:00.000Z"),
    status: "DISPUTED",
    lockedAt: new Date(),
    disputeWindowEndsAt: new Date(Date.now() + 1000),
  };
  const openDispute: DisputeRecord = { id: "dis-1", status: "OPEN", raisedAgainst: "RESOLVED" };

  it("rejects a dispute that's already resolved", async () => {
    const alreadyResolved: DisputeRecord = { ...openDispute, status: "UPHELD" };
    await expect(
      resolveDispute(baseBet, alreadyResolved, "UPHELD", null, { userId: "priya", roomRole: "ADMIN" }, new Date()),
    ).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
  });

  it("blocks the creator, even one who is also a room admin — BET_DISPUTED, not NOT_ADMIN — for both decisions and both raisedAgainst values", async () => {
    for (const decision of ["UPHELD", "REJECTED"] as const) {
      for (const raisedAgainst of ["RESOLVED", "VOID"] as const) {
        const dispute: DisputeRecord = { ...openDispute, raisedAgainst };
        await expect(
          resolveDispute(baseBet, dispute, decision, null, { userId: "dave", roomRole: "ADMIN" }, new Date()),
        ).rejects.toMatchObject({ code: "BET_DISPUTED" });
      }
    }
  });

  it("rejects a plain (non-admin) member trying to settle it", async () => {
    await expect(
      resolveDispute(baseBet, openDispute, "UPHELD", null, { userId: "some-member", roomRole: "MEMBER" }, new Date()),
    ).rejects.toMatchObject({ code: "NOT_ADMIN" });
  });
});

describe("voidBet — guard denial (no database touched)", () => {
  const baseBet = {
    id: "bet-1",
    creatorId: "dave",
    opensAt: new Date("2026-07-17T00:00:00.000Z"),
    closesAt: new Date(Date.now() + 60 * 60 * 1000),
    reconcileBy: new Date(Date.now() + 2 * 60 * 60 * 1000),
  };

  it("is the creator's alone", async () => {
    const bet: VoidBetBet = { ...baseBet, status: "OPEN", lockedAt: null, disputeWindowEndsAt: null };
    await expect(
      voidBet(bet, "Not my bet.", { userId: "someone-else", roomRole: "ADMIN" }, new Date()),
    ).rejects.toMatchObject({ code: "NOT_CREATOR" });
  });

  it("is blocked under a dispute freeze, even for the creator", async () => {
    const bet: VoidBetBet = {
      ...baseBet,
      status: "DISPUTED",
      lockedAt: new Date(),
      disputeWindowEndsAt: new Date(Date.now() + 10000),
    };
    await expect(
      voidBet(bet, "Let me out.", { userId: "dave", roomRole: "ADMIN" }, new Date()),
    ).rejects.toMatchObject({ code: "BET_DISPUTED" });
  });
});

describe("finalizePendingVoid — precondition denials (no database touched)", () => {
  const baseBet = {
    id: "bet-1",
    creatorId: "dave",
    opensAt: new Date("2026-07-17T00:00:00.000Z"),
    closesAt: new Date("2026-07-18T00:00:00.000Z"),
    reconcileBy: new Date("2026-07-18T06:00:00.000Z"),
  };

  it("rejects a non-creator", async () => {
    const bet: FinalizePendingVoidBet = {
      ...baseBet,
      status: "VOID",
      lockedAt: new Date(),
      disputeWindowEndsAt: new Date(Date.now() - 1000),
    };
    await expect(finalizePendingVoid(bet, "not-dave", new Date())).rejects.toMatchObject({ code: "NOT_CREATOR" });
  });

  it("rejects a bet that isn't VOID", async () => {
    const bet: FinalizePendingVoidBet = {
      ...baseBet,
      status: "RESOLVED",
      lockedAt: new Date(),
      disputeWindowEndsAt: new Date(Date.now() + 1000),
    };
    await expect(finalizePendingVoid(bet, "dave", new Date())).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
  });
});

/**
 * Integration tests against the real local Postgres — skip themselves when
 * DATABASE_URL isn't set. Covers B7's four acceptance criteria plus the sole-admin
 * adjudication test and the pending-void paths, against a real Dispute/Payout/AuditLog
 * trail rather than mocked guards.
 */
const hasDb = !!process.env.DATABASE_URL;
const describeIfDb = hasDb ? describe : describe.skip;

describeIfDb("disputes + void, against a real database", () => {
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

  async function makeRoom(creatorId: string) {
    const room = await prisma.room.create({
      data: {
        name: "B7 Disputes Test Room",
        slug: `b7-disputes-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        createdById: creatorId,
      },
    });
    createdRoomIds.push(room.id);
    await prisma.roomMember.create({ data: { roomId: room.id, userId: creatorId, role: "ADMIN" } });
    return room;
  }

  async function makeBet(roomId: string, creatorId: string, opts: { rakeEnabled: boolean; rakeBps: number }) {
    const bet = await prisma.bet.create({
      data: {
        roomId,
        creatorId,
        title: "B7 disputes test bet",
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
    return { bet, outcomeA, outcomeB };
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

  async function lockAndResolve(
    bet: { id: string; status: string; creatorId: string; opensAt: Date; closesAt: Date; reconcileBy: Date; lockedAt: Date | null; disputeWindowEndsAt: Date | null; rakeBps: number },
    outcomeA: { id: string },
    outcomeB: { id: string },
    winningOutcomeId: string,
    creatorId: string,
  ) {
    const { lockBet } = await import("./reconcile");
    const { resolveBet } = await import("./payouts");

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
    await lockBet(reconcileBet, { userId: creatorId, roomRole: "ADMIN" }, new Date());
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
    await resolveBet(resolveBetArg, winningOutcomeId, { userId: creatorId, roomRole: "ADMIN" }, new Date());

    return prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });
  }

  it("acceptance 1: a dispute freezes payout — BET_DISPUTED, zero payout rows", async () => {
    const dave = await makeUser(`dave-freeze-${Date.now()}@example.test`);
    const bettor1 = await makeUser(`b1-freeze-${Date.now()}@example.test`);
    const bettor2 = await makeUser(`b2-freeze-${Date.now()}@example.test`);
    const room = await makeRoom(dave.id);
    await prisma.roomMember.create({ data: { roomId: room.id, userId: bettor1.id, role: "MEMBER" } });
    await prisma.roomMember.create({ data: { roomId: room.id, userId: bettor2.id, role: "MEMBER" } });
    const { bet, outcomeA, outcomeB } = await makeBet(room.id, dave.id, { rakeEnabled: false, rakeBps: 0 });
    await confirmedContribution(bettor1.id, bet.id, outcomeA.id, 500000n);
    await confirmedContribution(bettor2.id, bet.id, outcomeB.id, 300000n);

    const resolved = await lockAndResolve(bet, outcomeA, outcomeB, outcomeA.id, dave.id);

    const raiseBetArg = {
      id: bet.id,
      status: resolved.status,
      creatorId: resolved.creatorId,
      opensAt: resolved.opensAt,
      closesAt: resolved.closesAt,
      reconcileBy: resolved.reconcileBy,
      lockedAt: resolved.lockedAt,
      disputeWindowEndsAt: resolved.disputeWindowEndsAt,
    } as never;
    await raiseDispute(raiseBetArg, "Match was abandoned at half time.", { userId: bettor2.id, roomRole: "MEMBER" }, new Date());

    const disputed = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });
    expect(disputed.status).toBe("DISPUTED");

    // Simulate the window having fully elapsed (using the pre-dispute RESOLVED snapshot,
    // the way a route re-fetch would if a dispute landed mid-request) — the DB-level
    // openDispute check in generatePayouts (shipped in B6) must still catch it.
    const { generatePayouts } = await import("./payouts");
    const payoutsBetArg = {
      id: bet.id,
      status: "RESOLVED",
      creatorId: resolved.creatorId,
      opensAt: resolved.opensAt,
      closesAt: resolved.closesAt,
      reconcileBy: resolved.reconcileBy,
      lockedAt: resolved.lockedAt,
      disputeWindowEndsAt: new Date(Date.now() - 1000),
      rakeBps: resolved.rakeBps,
      winningOutcomeId: resolved.winningOutcomeId,
      lockedOdds: resolved.lockedOdds,
    } as never;
    await expect(generatePayouts(payoutsBetArg, dave.id, new Date())).rejects.toMatchObject({ code: "BET_DISPUTED" });

    const rows = await prisma.payout.findMany({ where: { betId: bet.id } });
    expect(rows).toHaveLength(0);
  });

  it("acceptance 2: uphold -> everyone refunded exactly what they put in, rake ignored", async () => {
    const dave = await makeUser(`dave-uphold-${Date.now()}@example.test`);
    const admin2 = await makeUser(`admin2-uphold-${Date.now()}@example.test`);
    const bettor1 = await makeUser(`b1-uphold-${Date.now()}@example.test`);
    const bettor2 = await makeUser(`b2-uphold-${Date.now()}@example.test`);
    const room = await makeRoom(dave.id);
    await prisma.roomMember.create({ data: { roomId: room.id, userId: admin2.id, role: "ADMIN" } });
    await prisma.roomMember.create({ data: { roomId: room.id, userId: bettor1.id, role: "MEMBER" } });
    await prisma.roomMember.create({ data: { roomId: room.id, userId: bettor2.id, role: "MEMBER" } });
    const { bet, outcomeA, outcomeB } = await makeBet(room.id, dave.id, { rakeEnabled: true, rakeBps: 1000 });
    await confirmedContribution(bettor1.id, bet.id, outcomeA.id, 500000n);
    await confirmedContribution(bettor2.id, bet.id, outcomeB.id, 300000n);

    const resolved = await lockAndResolve(bet, outcomeA, outcomeB, outcomeA.id, dave.id);

    const raiseBetArg = {
      id: bet.id,
      status: resolved.status,
      creatorId: resolved.creatorId,
      opensAt: resolved.opensAt,
      closesAt: resolved.closesAt,
      reconcileBy: resolved.reconcileBy,
      lockedAt: resolved.lockedAt,
      disputeWindowEndsAt: resolved.disputeWindowEndsAt,
    } as never;
    const { disputeId } = await raiseDispute(raiseBetArg, "Wrong outcome recorded.", { userId: bettor2.id, roomRole: "MEMBER" }, new Date());

    const disputed = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });
    const disputeRow = await prisma.dispute.findUniqueOrThrow({ where: { id: disputeId } });

    const resolveDisputeBetArg = {
      id: bet.id,
      status: disputed.status,
      creatorId: disputed.creatorId,
      opensAt: disputed.opensAt,
      closesAt: disputed.closesAt,
      reconcileBy: disputed.reconcileBy,
      lockedAt: disputed.lockedAt,
      disputeWindowEndsAt: disputed.disputeWindowEndsAt,
    } as never;
    await resolveDispute(
      resolveDisputeBetArg,
      { id: disputeRow.id, status: disputeRow.status, raisedAgainst: disputeRow.raisedAgainst },
      "UPHELD",
      "Criteria confirm bettor2's read.",
      { userId: admin2.id, roomRole: "ADMIN" },
      new Date(),
    );

    const voided = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });
    expect(voided.status).toBe("VOID");

    const payouts = await prisma.payout.findMany({ where: { betId: bet.id } });
    expect(payouts.every((p) => p.kind === "REFUND")).toBe(true);
    const byUser = new Map(payouts.map((p) => [p.userId, p.amountPaise]));
    expect(byUser.get(bettor1.id)).toBe(500000n);
    expect(byUser.get(bettor2.id)).toBe(300000n);
    const sum = payouts.reduce((total, p) => total + p.amountPaise, 0n);
    expect(sum).toBe(800000n); // full confirmed pool — rake ignored despite rakeBps 1000
  });

  it("acceptance 3: reject -> payouts proceed, and a second dispute is refused (window expired immediately)", async () => {
    const dave = await makeUser(`dave-reject-${Date.now()}@example.test`);
    const admin2 = await makeUser(`admin2-reject-${Date.now()}@example.test`);
    const bettor1 = await makeUser(`b1-reject-${Date.now()}@example.test`);
    const bettor2 = await makeUser(`b2-reject-${Date.now()}@example.test`);
    const room = await makeRoom(dave.id);
    await prisma.roomMember.create({ data: { roomId: room.id, userId: admin2.id, role: "ADMIN" } });
    await prisma.roomMember.create({ data: { roomId: room.id, userId: bettor1.id, role: "MEMBER" } });
    await prisma.roomMember.create({ data: { roomId: room.id, userId: bettor2.id, role: "MEMBER" } });
    const { bet, outcomeA, outcomeB } = await makeBet(room.id, dave.id, { rakeEnabled: false, rakeBps: 0 });
    await confirmedContribution(bettor1.id, bet.id, outcomeA.id, 500000n);
    await confirmedContribution(bettor2.id, bet.id, outcomeB.id, 300000n);

    const resolved = await lockAndResolve(bet, outcomeA, outcomeB, outcomeA.id, dave.id);

    const raiseBetArg = {
      id: bet.id,
      status: resolved.status,
      creatorId: resolved.creatorId,
      opensAt: resolved.opensAt,
      closesAt: resolved.closesAt,
      reconcileBy: resolved.reconcileBy,
      lockedAt: resolved.lockedAt,
      disputeWindowEndsAt: resolved.disputeWindowEndsAt,
    } as never;
    const { disputeId } = await raiseDispute(raiseBetArg, "I think it's wrong.", { userId: bettor1.id, roomRole: "MEMBER" }, new Date());

    const disputed = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });
    const disputeRow = await prisma.dispute.findUniqueOrThrow({ where: { id: disputeId } });

    const resolveDisputeBetArg = {
      id: bet.id,
      status: disputed.status,
      creatorId: disputed.creatorId,
      opensAt: disputed.opensAt,
      closesAt: disputed.closesAt,
      reconcileBy: disputed.reconcileBy,
      lockedAt: disputed.lockedAt,
      disputeWindowEndsAt: disputed.disputeWindowEndsAt,
    } as never;
    await resolveDispute(
      resolveDisputeBetArg,
      { id: disputeRow.id, status: disputeRow.status, raisedAgainst: disputeRow.raisedAgainst },
      "REJECTED",
      "Criteria say this outcome is correct.",
      { userId: admin2.id, roomRole: "ADMIN" },
      new Date(),
    );

    const backToResolved = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });
    expect(backToResolved.status).toBe("RESOLVED");

    const secondRaiseArg = {
      id: bet.id,
      status: backToResolved.status,
      creatorId: backToResolved.creatorId,
      opensAt: backToResolved.opensAt,
      closesAt: backToResolved.closesAt,
      reconcileBy: backToResolved.reconcileBy,
      lockedAt: backToResolved.lockedAt,
      disputeWindowEndsAt: backToResolved.disputeWindowEndsAt,
    } as never;
    await expect(
      raiseDispute(secondRaiseArg, "Me too.", { userId: bettor2.id, roomRole: "MEMBER" }, new Date()),
    ).rejects.toMatchObject({ code: "INVALID_TRANSITION" });

    const { generatePayouts } = await import("./payouts");
    const payoutsBetArg = {
      id: bet.id,
      status: backToResolved.status,
      creatorId: backToResolved.creatorId,
      opensAt: backToResolved.opensAt,
      closesAt: backToResolved.closesAt,
      reconcileBy: backToResolved.reconcileBy,
      lockedAt: backToResolved.lockedAt,
      disputeWindowEndsAt: new Date(Date.now() - 1000),
      rakeBps: backToResolved.rakeBps,
      winningOutcomeId: backToResolved.winningOutcomeId,
      lockedOdds: backToResolved.lockedOdds,
    } as never;
    const result = await generatePayouts(payoutsBetArg, dave.id, new Date());
    expect(result.payouts.every((p) => p.kind === "WIN")).toBe(true);
    expect(result.sumPayoutsPaise).toBe(result.distributablePaise);
  });

  it("acceptance 4: a creator cannot resolve or pay out while DISPUTED — both throw BET_DISPUTED", async () => {
    const dave = await makeUser(`dave-frozen-${Date.now()}@example.test`);
    const bettor1 = await makeUser(`b1-frozen-${Date.now()}@example.test`);
    const room = await makeRoom(dave.id);
    await prisma.roomMember.create({ data: { roomId: room.id, userId: bettor1.id, role: "MEMBER" } });
    const { bet, outcomeA, outcomeB } = await makeBet(room.id, dave.id, { rakeEnabled: false, rakeBps: 0 });
    await confirmedContribution(bettor1.id, bet.id, outcomeA.id, 500000n);
    await confirmedContribution(dave.id, bet.id, outcomeB.id, 100000n);

    const resolved = await lockAndResolve(bet, outcomeA, outcomeB, outcomeA.id, dave.id);

    const raiseBetArg = {
      id: bet.id,
      status: resolved.status,
      creatorId: resolved.creatorId,
      opensAt: resolved.opensAt,
      closesAt: resolved.closesAt,
      reconcileBy: resolved.reconcileBy,
      lockedAt: resolved.lockedAt,
      disputeWindowEndsAt: resolved.disputeWindowEndsAt,
    } as never;
    await raiseDispute(raiseBetArg, "Frozen for this test.", { userId: bettor1.id, roomRole: "MEMBER" }, new Date());

    const disputed = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });
    expect(disputed.status).toBe("DISPUTED");

    const { resolveBet, generatePayouts } = await import("./payouts");

    const resolveBetArg = {
      id: bet.id,
      status: disputed.status,
      creatorId: disputed.creatorId,
      opensAt: disputed.opensAt,
      closesAt: disputed.closesAt,
      reconcileBy: disputed.reconcileBy,
      lockedAt: disputed.lockedAt,
      disputeWindowEndsAt: disputed.disputeWindowEndsAt,
      outcomes: [{ id: outcomeA.id }, { id: outcomeB.id }],
    } as never;
    await expect(
      resolveBet(resolveBetArg, outcomeA.id, { userId: dave.id, roomRole: "ADMIN" }, new Date()),
    ).rejects.toMatchObject({ code: "BET_DISPUTED" });

    const payoutsBetArg = {
      id: bet.id,
      status: "RESOLVED",
      creatorId: disputed.creatorId,
      opensAt: disputed.opensAt,
      closesAt: disputed.closesAt,
      reconcileBy: disputed.reconcileBy,
      lockedAt: disputed.lockedAt,
      disputeWindowEndsAt: new Date(Date.now() - 1000),
      rakeBps: disputed.rakeBps,
      winningOutcomeId: disputed.winningOutcomeId,
      lockedOdds: disputed.lockedOdds,
    } as never;
    await expect(generatePayouts(payoutsBetArg, dave.id, new Date())).rejects.toMatchObject({ code: "BET_DISPUTED" });
  });

  it("a pending void writes no payout rows immediately; finalizePendingVoid refuses early and is idempotent once the window closes", async () => {
    const dave = await makeUser(`dave-pending-${Date.now()}@example.test`);
    const bettor1 = await makeUser(`b1-pending-${Date.now()}@example.test`);
    const bettor2 = await makeUser(`b2-pending-${Date.now()}@example.test`);
    const room = await makeRoom(dave.id);
    await prisma.roomMember.create({ data: { roomId: room.id, userId: bettor1.id, role: "MEMBER" } });
    await prisma.roomMember.create({ data: { roomId: room.id, userId: bettor2.id, role: "MEMBER" } });
    const { bet, outcomeA, outcomeB } = await makeBet(room.id, dave.id, { rakeEnabled: false, rakeBps: 0 });
    await confirmedContribution(bettor1.id, bet.id, outcomeA.id, 500000n);
    await confirmedContribution(bettor2.id, bet.id, outcomeB.id, 300000n);

    const { lockBet } = await import("./reconcile");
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

    const voidBetArg = {
      id: bet.id,
      status: locked.status,
      creatorId: locked.creatorId,
      opensAt: locked.opensAt,
      closesAt: locked.closesAt,
      reconcileBy: locked.reconcileBy,
      lockedAt: locked.lockedAt,
      disputeWindowEndsAt: locked.disputeWindowEndsAt,
    } as never;
    await voidBet(voidBetArg, "Fixture postponed indefinitely.", { userId: dave.id, roomRole: "ADMIN" }, new Date());

    const pending = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });
    expect(pending.status).toBe("VOID");
    expect(pending.disputeWindowEndsAt).not.toBeNull();
    expect(pending.disputeWindowEndsAt!.getTime()).toBeGreaterThan(Date.now());

    const rowsBeforeFinalize = await prisma.payout.findMany({ where: { betId: bet.id } });
    expect(rowsBeforeFinalize).toHaveLength(0);

    const openWindowArg = {
      id: bet.id,
      status: pending.status,
      creatorId: pending.creatorId,
      opensAt: pending.opensAt,
      closesAt: pending.closesAt,
      reconcileBy: pending.reconcileBy,
      lockedAt: pending.lockedAt,
      disputeWindowEndsAt: pending.disputeWindowEndsAt,
    } as never;
    await expect(finalizePendingVoid(openWindowArg, dave.id, new Date())).rejects.toMatchObject({
      code: "INVALID_TRANSITION",
    });

    const closedWindowArg = {
      id: bet.id,
      status: pending.status,
      creatorId: pending.creatorId,
      opensAt: pending.opensAt,
      closesAt: pending.closesAt,
      reconcileBy: pending.reconcileBy,
      lockedAt: pending.lockedAt,
      disputeWindowEndsAt: new Date(Date.now() - 1000),
    } as never;
    const result = await finalizePendingVoid(closedWindowArg, dave.id, new Date());
    expect(result.payouts.every((p) => p.kind === "REFUND")).toBe(true);
    const byUser = new Map(result.payouts.map((p) => [p.userId, p.amountPaise]));
    expect(byUser.get(bettor1.id)).toBe(500000n);
    expect(byUser.get(bettor2.id)).toBe(300000n);

    const again = await finalizePendingVoid(closedWindowArg, dave.id, new Date());
    expect(again.payouts).toHaveLength(result.payouts.length);
  });

  it("void is blocked once payouts have already been generated", async () => {
    const dave = await makeUser(`dave-blocked-${Date.now()}@example.test`);
    const bettor1 = await makeUser(`b1-blocked-${Date.now()}@example.test`);
    const bettor2 = await makeUser(`b2-blocked-${Date.now()}@example.test`);
    const room = await makeRoom(dave.id);
    await prisma.roomMember.create({ data: { roomId: room.id, userId: bettor1.id, role: "MEMBER" } });
    await prisma.roomMember.create({ data: { roomId: room.id, userId: bettor2.id, role: "MEMBER" } });
    const { bet, outcomeA, outcomeB } = await makeBet(room.id, dave.id, { rakeEnabled: false, rakeBps: 0 });
    await confirmedContribution(bettor1.id, bet.id, outcomeA.id, 500000n);
    await confirmedContribution(bettor2.id, bet.id, outcomeB.id, 300000n);

    const resolved = await lockAndResolve(bet, outcomeA, outcomeB, outcomeA.id, dave.id);
    await prisma.bet.update({ where: { id: bet.id }, data: { disputeWindowEndsAt: new Date(Date.now() - 1000) } });
    const readyForPayout = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });

    const { generatePayouts } = await import("./payouts");
    const payoutsBetArg = {
      id: bet.id,
      status: readyForPayout.status,
      creatorId: readyForPayout.creatorId,
      opensAt: readyForPayout.opensAt,
      closesAt: readyForPayout.closesAt,
      reconcileBy: readyForPayout.reconcileBy,
      lockedAt: readyForPayout.lockedAt,
      disputeWindowEndsAt: readyForPayout.disputeWindowEndsAt,
      rakeBps: readyForPayout.rakeBps,
      winningOutcomeId: readyForPayout.winningOutcomeId,
      lockedOdds: readyForPayout.lockedOdds,
    } as never;
    await generatePayouts(payoutsBetArg, dave.id, new Date());

    const settled = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });
    const voidBetArg = {
      id: bet.id,
      status: settled.status,
      creatorId: settled.creatorId,
      opensAt: settled.opensAt,
      closesAt: settled.closesAt,
      reconcileBy: settled.reconcileBy,
      lockedAt: settled.lockedAt,
      disputeWindowEndsAt: settled.disputeWindowEndsAt,
    } as never;
    await expect(
      voidBet(voidBetArg, "Too late now.", { userId: dave.id, roomRole: "ADMIN" }, new Date()),
    ).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
  });

  it("pending void -> disputed -> upheld reverses to RESOLVED with winningOutcomeId intact; payouts then pay winners unchanged", async () => {
    const dave = await makeUser(`dave-reversal-${Date.now()}@example.test`);
    const admin2 = await makeUser(`admin2-reversal-${Date.now()}@example.test`);
    const bettor1 = await makeUser(`b1-reversal-${Date.now()}@example.test`);
    const bettor2 = await makeUser(`b2-reversal-${Date.now()}@example.test`);
    const room = await makeRoom(dave.id);
    await prisma.roomMember.create({ data: { roomId: room.id, userId: admin2.id, role: "ADMIN" } });
    await prisma.roomMember.create({ data: { roomId: room.id, userId: bettor1.id, role: "MEMBER" } });
    await prisma.roomMember.create({ data: { roomId: room.id, userId: bettor2.id, role: "MEMBER" } });
    const { bet, outcomeA, outcomeB } = await makeBet(room.id, dave.id, { rakeEnabled: false, rakeBps: 0 });
    await confirmedContribution(bettor1.id, bet.id, outcomeA.id, 500000n);
    await confirmedContribution(bettor2.id, bet.id, outcomeB.id, 300000n);

    const resolved = await lockAndResolve(bet, outcomeA, outcomeB, outcomeA.id, dave.id);

    const voidBetArg = {
      id: bet.id,
      status: resolved.status,
      creatorId: resolved.creatorId,
      opensAt: resolved.opensAt,
      closesAt: resolved.closesAt,
      reconcileBy: resolved.reconcileBy,
      lockedAt: resolved.lockedAt,
      disputeWindowEndsAt: resolved.disputeWindowEndsAt,
    } as never;
    await voidBet(voidBetArg, "I changed my mind.", { userId: dave.id, roomRole: "ADMIN" }, new Date());
    const pending = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });
    expect(pending.status).toBe("VOID");
    expect(pending.winningOutcomeId).toBe(outcomeA.id);

    const raiseBetArg = {
      id: bet.id,
      status: pending.status,
      creatorId: pending.creatorId,
      opensAt: pending.opensAt,
      closesAt: pending.closesAt,
      reconcileBy: pending.reconcileBy,
      lockedAt: pending.lockedAt,
      disputeWindowEndsAt: pending.disputeWindowEndsAt,
    } as never;
    const { disputeId } = await raiseDispute(
      raiseBetArg,
      "The creator can't just void because they lost.",
      { userId: bettor1.id, roomRole: "MEMBER" },
      new Date(),
    );

    const disputed = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });
    expect(disputed.status).toBe("DISPUTED");
    const disputeRow = await prisma.dispute.findUniqueOrThrow({ where: { id: disputeId } });
    expect(disputeRow.raisedAgainst).toBe("VOID");

    const resolveDisputeBetArg = {
      id: bet.id,
      status: disputed.status,
      creatorId: disputed.creatorId,
      opensAt: disputed.opensAt,
      closesAt: disputed.closesAt,
      reconcileBy: disputed.reconcileBy,
      lockedAt: disputed.lockedAt,
      disputeWindowEndsAt: disputed.disputeWindowEndsAt,
    } as never;
    await resolveDispute(
      resolveDisputeBetArg,
      { id: disputeRow.id, status: disputeRow.status, raisedAgainst: disputeRow.raisedAgainst },
      "UPHELD",
      "The creator can't void a result they simply dislike.",
      { userId: admin2.id, roomRole: "ADMIN" },
      new Date(),
    );

    const reversed = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });
    expect(reversed.status).toBe("RESOLVED");
    expect(reversed.voidedAt).toBeNull();
    expect(reversed.voidReason).toBeNull();
    expect(reversed.winningOutcomeId).toBe(outcomeA.id);

    const noRefunds = await prisma.payout.findMany({ where: { betId: bet.id } });
    expect(noRefunds).toHaveLength(0);

    const payoutsBetArg = {
      id: bet.id,
      status: reversed.status,
      creatorId: reversed.creatorId,
      opensAt: reversed.opensAt,
      closesAt: reversed.closesAt,
      reconcileBy: reversed.reconcileBy,
      lockedAt: reversed.lockedAt,
      disputeWindowEndsAt: new Date(Date.now() - 1000),
      rakeBps: reversed.rakeBps,
      winningOutcomeId: reversed.winningOutcomeId,
      lockedOdds: reversed.lockedOdds,
    } as never;
    const { generatePayouts } = await import("./payouts");
    const result = await generatePayouts(payoutsBetArg, dave.id, new Date());
    expect(result.payouts.every((p) => p.kind === "WIN")).toBe(true);
    expect(result.sumPayoutsPaise).toBe(result.distributablePaise);
    const byUser = new Map(result.payouts.map((p) => [p.userId, p.amountPaise]));
    // bettor1 is the sole backer of the winning outcome, so they take the whole
    // (no-rake) distributable pool — their own 500,000 plus bettor2's 300,000.
    expect(byUser.get(bettor1.id)).toBe(800000n);
  });

  it("pending void -> disputed -> rejected finalizes the void and writes refunds in that same call, preserving the original voidReason", async () => {
    const dave = await makeUser(`dave-rejectvoid-${Date.now()}@example.test`);
    const admin2 = await makeUser(`admin2-rejectvoid-${Date.now()}@example.test`);
    const bettor1 = await makeUser(`b1-rejectvoid-${Date.now()}@example.test`);
    const bettor2 = await makeUser(`b2-rejectvoid-${Date.now()}@example.test`);
    const room = await makeRoom(dave.id);
    await prisma.roomMember.create({ data: { roomId: room.id, userId: admin2.id, role: "ADMIN" } });
    await prisma.roomMember.create({ data: { roomId: room.id, userId: bettor1.id, role: "MEMBER" } });
    await prisma.roomMember.create({ data: { roomId: room.id, userId: bettor2.id, role: "MEMBER" } });
    const { bet, outcomeA, outcomeB } = await makeBet(room.id, dave.id, { rakeEnabled: true, rakeBps: 750 });
    await confirmedContribution(bettor1.id, bet.id, outcomeA.id, 500000n);
    await confirmedContribution(bettor2.id, bet.id, outcomeB.id, 300000n);

    const resolved = await lockAndResolve(bet, outcomeA, outcomeB, outcomeA.id, dave.id);

    const voidBetArg = {
      id: bet.id,
      status: resolved.status,
      creatorId: resolved.creatorId,
      opensAt: resolved.opensAt,
      closesAt: resolved.closesAt,
      reconcileBy: resolved.reconcileBy,
      lockedAt: resolved.lockedAt,
      disputeWindowEndsAt: resolved.disputeWindowEndsAt,
    } as never;
    await voidBet(voidBetArg, "Fixture in doubt.", { userId: dave.id, roomRole: "ADMIN" }, new Date());
    const pending = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });

    const raiseBetArg = {
      id: bet.id,
      status: pending.status,
      creatorId: pending.creatorId,
      opensAt: pending.opensAt,
      closesAt: pending.closesAt,
      reconcileBy: pending.reconcileBy,
      lockedAt: pending.lockedAt,
      disputeWindowEndsAt: pending.disputeWindowEndsAt,
    } as never;
    const { disputeId } = await raiseDispute(
      raiseBetArg,
      "The void looks fine actually, just checking.",
      { userId: bettor1.id, roomRole: "MEMBER" },
      new Date(),
    );
    const disputed = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });
    const disputeRow = await prisma.dispute.findUniqueOrThrow({ where: { id: disputeId } });

    const resolveDisputeBetArg = {
      id: bet.id,
      status: disputed.status,
      creatorId: disputed.creatorId,
      opensAt: disputed.opensAt,
      closesAt: disputed.closesAt,
      reconcileBy: disputed.reconcileBy,
      lockedAt: disputed.lockedAt,
      disputeWindowEndsAt: disputed.disputeWindowEndsAt,
    } as never;
    await resolveDispute(
      resolveDisputeBetArg,
      { id: disputeRow.id, status: disputeRow.status, raisedAgainst: disputeRow.raisedAgainst },
      "REJECTED",
      "The void stands.",
      { userId: admin2.id, roomRole: "ADMIN" },
      new Date(),
    );

    const finalVoid = await prisma.bet.findUniqueOrThrow({ where: { id: bet.id } });
    expect(finalVoid.status).toBe("VOID");
    expect(finalVoid.voidReason).toBe("Fixture in doubt.");

    const payouts = await prisma.payout.findMany({ where: { betId: bet.id } });
    expect(payouts.every((p) => p.kind === "REFUND")).toBe(true);
    const byUser = new Map(payouts.map((p) => [p.userId, p.amountPaise]));
    expect(byUser.get(bettor1.id)).toBe(500000n);
    expect(byUser.get(bettor2.id)).toBe(300000n);
  });

  it("the stake gate rejects a lock-voided non-payer, even with the window still open", async () => {
    const dave = await makeUser(`dave-stakegate-${Date.now()}@example.test`);
    const bettor1 = await makeUser(`b1-stakegate-${Date.now()}@example.test`);
    const bettor2 = await makeUser(`b2-stakegate-${Date.now()}@example.test`);
    const nonPayer = await makeUser(`np-stakegate-${Date.now()}@example.test`);
    const room = await makeRoom(dave.id);
    await prisma.roomMember.create({ data: { roomId: room.id, userId: bettor1.id, role: "MEMBER" } });
    await prisma.roomMember.create({ data: { roomId: room.id, userId: bettor2.id, role: "MEMBER" } });
    await prisma.roomMember.create({ data: { roomId: room.id, userId: nonPayer.id, role: "MEMBER" } });
    const { bet, outcomeA, outcomeB } = await makeBet(room.id, dave.id, { rakeEnabled: false, rakeBps: 0 });
    await confirmedContribution(bettor1.id, bet.id, outcomeA.id, 500000n);
    await confirmedContribution(bettor2.id, bet.id, outcomeB.id, 300000n);

    const nonPayerPosition = await prisma.position.create({
      data: { betId: bet.id, userId: nonPayer.id, outcomeId: outcomeA.id },
    });
    await prisma.contribution.create({ data: { positionId: nonPayerPosition.id, amountPaise: 100000n, status: "PENDING" } });

    const resolved = await lockAndResolve(bet, outcomeA, outcomeB, outcomeA.id, dave.id);

    const voidedContribution = await prisma.contribution.findFirst({ where: { positionId: nonPayerPosition.id } });
    expect(voidedContribution?.status).toBe("VOID");

    const raiseBetArg = {
      id: bet.id,
      status: resolved.status,
      creatorId: resolved.creatorId,
      opensAt: resolved.opensAt,
      closesAt: resolved.closesAt,
      reconcileBy: resolved.reconcileBy,
      lockedAt: resolved.lockedAt,
      disputeWindowEndsAt: resolved.disputeWindowEndsAt,
    } as never;
    await expect(
      raiseDispute(raiseBetArg, "I want my money back.", { userId: nonPayer.id, roomRole: "MEMBER" }, new Date()),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
