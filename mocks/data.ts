import {
  computeOdds,
  computePayouts,
  FINAL_STATUSES,
  INDICATIVE_STATUSES,
  type PoolContribution,
  type PoolOutcome,
} from "@/lib/pool";
import type {
  BetDetail,
  BetSummary,
  Contribution,
  ContribStatus,
  Dispute,
  LeaderboardResponse,
  LockSummary,
  Outcome,
  Payout,
  Position,
  ReconcileResponse,
  ReconcileRow,
  ReconcileTotals,
  ReputationResponse,
  RoomDetail,
  RoomMember,
  RoomSummary,
  UserRef,
} from "@/types/api";

/**
 * Fixtures shaped exactly like `docs/API.md`'s JSON. Deleted at I1 — nothing here
 * should be imported outside `mocks/`.
 *
 * Written as a friend group rather than as Lorem Ipsum, because the design has to
 * survive real data: "Will Dave text his ex before Christmas?" at 390px, a name
 * that's one word, a room nobody's used yet. Placeholder data that's all the same
 * length hides exactly the bugs this is meant to catch.
 */

/* -------------------------------------------------------------------------- */
/* People                                                                      */
/* -------------------------------------------------------------------------- */

export const DAVE: UserRef & { email: string } = {
  id: "clx0user0001",
  name: "Dave",
  image: null,
  email: "dave@example.com",
};

const SAM: UserRef = { id: "clx0user0002", name: "Sam", image: null };
const PRIYA: UserRef = { id: "clx0user0003", name: "Priya", image: null };
const ARJUN: UserRef = { id: "clx0user0004", name: "Arjun", image: null };
const MEERA: UserRef = { id: "clx0user0005", name: "Meera", image: null };
const ROHIT: UserRef = { id: "clx0user0006", name: "Rohit Balasubramanian", image: null };

/**
 * F5's ~20-bettor fixture (`clx0bet00008`) needs a real crowd, not six people
 * doing the work of twenty — varied name lengths on purpose, so a name doesn't
 * quietly become the thing that breaks the reconcile row at 390px.
 */
const ISHAAN: UserRef = { id: "clx0user0007", name: "Ishaan", image: null };
const DIVYA: UserRef = { id: "clx0user0008", name: "Divya", image: null };
const KARTHIK: UserRef = { id: "clx0user0009", name: "Karthik Subramaniam", image: null };
const AYESHA: UserRef = { id: "clx0user0010", name: "Ayesha Khan", image: null };
const WEI: UserRef = { id: "clx0user0011", name: "Wei", image: null };
const FARAH: UserRef = { id: "clx0user0012", name: "Farah", image: null };
const NIKHIL: UserRef = { id: "clx0user0013", name: "Nikhil Deshpande", image: null };
const ZOYA: UserRef = { id: "clx0user0014", name: "Zoya", image: null };
const TANMAY: UserRef = { id: "clx0user0015", name: "Tanmay Ghosh", image: null };
const LEELA: UserRef = { id: "clx0user0016", name: "Leela", image: null };
const OMAR: UserRef = { id: "clx0user0017", name: "Omar Farooqui", image: null };
const SIMRAN: UserRef = { id: "clx0user0018", name: "Simran Kaur", image: null };
const ADITYA: UserRef = { id: "clx0user0019", name: "Aditya", image: null };
const NOOR: UserRef = { id: "clx0user0020", name: "Noor", image: null };

/** The signed-in user for every mocked screen. */
export const CURRENT_USER = DAVE;

/* -------------------------------------------------------------------------- */
/* Time                                                                        */
/* -------------------------------------------------------------------------- */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Mirrors `lib/payouts.ts:21`'s `DISPUTE_WINDOW_MS` — behind Prisma, so it's
 * a one-line re-declaration here rather than an import. */
const DISPUTE_WINDOW_MS = 24 * HOUR;

/**
 * Relative to now, so the countdowns are always live and a demo never shows a bet
 * that closed in 2026. The real `serverTime` comes down with each response; this
 * stands in for the server's clock.
 */
const now = () => Date.now();
const at = (offsetMs: number) => new Date(now() + offsetMs).toISOString();

export const serverTime = () => new Date(now()).toISOString();

/* -------------------------------------------------------------------------- */
/* Rooms                                                                       */
/* -------------------------------------------------------------------------- */

export const ROOMS: RoomSummary[] = [
  {
    id: "clx0room0001",
    slug: "euros-2028",
    name: "Euros 2028",
    role: "ADMIN",
    memberCount: 18,
    openBetCount: 3,
    // Non-zero: this is the row that has to shout. Dave owes ₹2,000 somewhere in here.
    myOutstandingPaise: "200000",
    createdAt: at(-46 * DAY),
  },
  {
    id: "clx0room0002",
    slug: "random",
    name: "Random",
    role: "MEMBER",
    memberCount: 12,
    openBetCount: 1,
    myOutstandingPaise: "0",
    createdAt: at(-120 * DAY),
  },
  {
    id: "clx0room0003",
    slug: "office",
    name: "Office",
    role: "MEMBER",
    // A room that exists but nobody's put a bet up in — the empty state, reachable
    // by clicking rather than only by a `?mock=` flag.
    memberCount: 7,
    openBetCount: 0,
    myOutstandingPaise: "0",
    createdAt: at(-9 * DAY),
  },
];

export const ROOM_DETAIL: Record<string, Omit<RoomDetail, "serverTime">> = {
  "euros-2028": {
    id: "clx0room0001",
    slug: "euros-2028",
    name: "Euros 2028",
    role: "ADMIN",
    memberCount: 18,
    createdBy: DAVE,
    createdAt: at(-46 * DAY),
    // Two OPEN disputes in this room: clx0bet00005 (raised against a RESOLVED) and
    // clx0bet00012 (raised against a creator VOID) — both polarities, both waiting on Dave.
    openDisputeCount: 2,
  },
  random: {
    id: "clx0room0002",
    slug: "random",
    name: "Random",
    role: "MEMBER",
    memberCount: 12,
    createdBy: SAM,
    createdAt: at(-120 * DAY),
    // 0 for non-admins, always — API.md. Not "there are no disputes".
    openDisputeCount: 0,
  },
  office: {
    id: "clx0room0003",
    slug: "office",
    name: "Office",
    role: "MEMBER",
    memberCount: 7,
    createdBy: PRIYA,
    createdAt: at(-9 * DAY),
    openDisputeCount: 0,
  },
};

/** Invite tokens are opaque and admin-only to read — the slug alone can't join. */
export const INVITE_TOKENS: Record<string, string> = {
  "euros-2028": "8f3ca41d9e7b45a2b60c",
  random: "2b7e1f04c8d34a19f5ee",
  office: "c41a9d6b2f80e37c1ab5",
};

/* -------------------------------------------------------------------------- */
/* Members                                                                     */
/* -------------------------------------------------------------------------- */

export const MEMBERS: Record<string, RoomMember[]> = {
  "euros-2028": [
    { user: { ...DAVE }, role: "ADMIN", joinedAt: at(-46 * DAY) },
    {
      user: { ...SAM, email: "sam@example.com" },
      role: "ADMIN",
      joinedAt: at(-46 * DAY),
    },
    {
      user: { ...PRIYA, email: "priya@example.com" },
      role: "MEMBER",
      joinedAt: at(-45 * DAY),
    },
    {
      user: { ...ARJUN, email: "arjun@example.com" },
      role: "MEMBER",
      joinedAt: at(-44 * DAY),
    },
    {
      user: { ...MEERA, email: "meera@example.com" },
      role: "MEMBER",
      joinedAt: at(-30 * DAY),
    },
    {
      // A long name and a long address, on purpose: the row has to hold at 390px.
      user: { ...ROHIT, email: "rohit.balasubramanian@verylongdomain.example" },
      role: "MEMBER",
      joinedAt: at(-2 * DAY),
    },
  ],
  random: [
    { user: { ...SAM, email: "sam@example.com" }, role: "ADMIN", joinedAt: at(-120 * DAY) },
    { user: { ...DAVE }, role: "MEMBER", joinedAt: at(-118 * DAY) },
    { user: { ...MEERA, email: "meera@example.com" }, role: "MEMBER", joinedAt: at(-60 * DAY) },
  ],
  office: [
    { user: { ...PRIYA, email: "priya@example.com" }, role: "ADMIN", joinedAt: at(-9 * DAY) },
    { user: { ...DAVE }, role: "MEMBER", joinedAt: at(-8 * DAY) },
  ],
};

/* -------------------------------------------------------------------------- */
/* Bets                                                                        */
/* -------------------------------------------------------------------------- */

/**
 * Ordered the way API.md says the server orders them: live bets by `closesAt`
 * ascending, then finished ones by `resolvedAt` descending. The thing closing next
 * is the thing you care about.
 *
 * Deliberately spans statuses — F2's list row has to be legible for all of them,
 * and the chalk/ink rule has to hold across a list, not just on F3's screen.
 */
export const BETS: Record<string, BetSummary[]> = {
  "euros-2028": [
    {
      id: "clx0bet00001",
      roomSlug: "euros-2028",
      title: "Who wins the league?",
      status: "OPEN",
      creator: DAVE,
      outcomeCount: 4,
      // Kept in lockstep with clx0bet00001's BET_SEEDS entry below — same numbers,
      // computed the same way (lib/pool.ts), so tapping through from this row
      // never lands on a screen with a different pool than the one you just read.
      bettorCount: 6,
      poolPaise: "2750000",
      provisional: true,
      opensAt: at(-2 * DAY),
      closesAt: at(38 * HOUR),
      reconcileBy: at(48 * HOUR),
      eventAt: at(4 * DAY),
      myOutstandingPaise: "200000",
      myStakePaise: "800000",
    },
    {
      id: "clx0bet00002",
      // The title F1 sized the display face for. If it wraps badly, that's a bug.
      title: "Will Dave text his ex before Christmas?",
      roomSlug: "euros-2028",
      status: "OPEN",
      creator: SAM,
      outcomeCount: 2,
      bettorCount: 5,
      poolPaise: "1800000",
      provisional: true,
      opensAt: at(-6 * DAY),
      closesAt: at(45 * MINUTE),
      reconcileBy: at(10 * HOUR),
      eventAt: null,
      // Not in this one — the row says so rather than showing a hollow ₹0.
      myOutstandingPaise: null,
      myStakePaise: null,
    },
    {
      id: "clx0bet00003",
      roomSlug: "euros-2028",
      title: "First goalscorer, Saturday",
      status: "CLOSED",
      creator: DAVE,
      outcomeCount: 6,
      bettorCount: 6,
      poolPaise: "1650000",
      provisional: true,
      opensAt: at(-4 * DAY),
      closesAt: at(-3 * HOUR),
      reconcileBy: at(7 * HOUR),
      eventAt: at(20 * HOUR),
      myOutstandingPaise: "0",
      myStakePaise: "300000",
    },
    {
      id: "clx0bet00004",
      roomSlug: "euros-2028",
      title: "Top scorer by January",
      status: "LOCKED",
      creator: PRIYA,
      outcomeCount: 3,
      bettorCount: 6,
      poolPaise: "3000000",
      // Locked: computed from CONFIRMED money, stored, never recomputed. Ink.
      provisional: false,
      opensAt: at(-12 * DAY),
      closesAt: at(-2 * DAY),
      reconcileBy: at(-30 * HOUR),
      eventAt: at(6 * DAY),
      myOutstandingPaise: "0",
      myStakePaise: "500000",
    },
    {
      id: "clx0bet00005",
      roomSlug: "euros-2028",
      title: "Does Arjun finish the marathon under 4h?",
      status: "DISPUTED",
      creator: SAM,
      outcomeCount: 2,
      bettorCount: 5,
      poolPaise: "4400000",
      provisional: false,
      opensAt: at(-20 * DAY),
      closesAt: at(-9 * DAY),
      reconcileBy: at(-8 * DAY),
      eventAt: at(-7 * DAY),
      myOutstandingPaise: "0",
      myStakePaise: "1000000",
    },
    {
      id: "clx0bet00006",
      roomSlug: "euros-2028",
      title: "Opening weekend clean sheets",
      status: "SETTLED",
      creator: DAVE,
      outcomeCount: 3,
      bettorCount: 6,
      poolPaise: "2400000",
      provisional: false,
      opensAt: at(-30 * DAY),
      closesAt: at(-24 * DAY),
      reconcileBy: at(-23 * DAY),
      eventAt: at(-22 * DAY),
      myOutstandingPaise: "0",
      myStakePaise: "400000",
    },
    {
      id: "clx0bet00007",
      roomSlug: "euros-2028",
      title: "Friendly vs Spain — result",
      status: "VOID",
      creator: MEERA,
      outcomeCount: 3,
      bettorCount: 4,
      poolPaise: "900000",
      provisional: false,
      opensAt: at(-40 * DAY),
      closesAt: at(-33 * DAY),
      reconcileBy: at(-32 * DAY),
      eventAt: at(-31 * DAY),
      myOutstandingPaise: "0",
      myStakePaise: "150000",
    },
    {
      id: "clx0bet00008",
      roomSlug: "euros-2028",
      title: "Golden Boot — Euros 2028",
      status: "CLOSED",
      creator: DAVE,
      outcomeCount: 4,
      bettorCount: 20,
      poolPaise: "8000000",
      provisional: true,
      opensAt: at(-4 * DAY),
      closesAt: at(-2 * HOUR),
      reconcileBy: at(6 * HOUR),
      eventAt: at(3 * DAY),
      myOutstandingPaise: "0",
      myStakePaise: "300000",
    },
    {
      id: "clx0bet00009",
      roomSlug: "euros-2028",
      title: "Nets session — fastest ball",
      status: "CLOSED",
      creator: DAVE,
      outcomeCount: 2,
      bettorCount: 2,
      poolPaise: "800000",
      provisional: true,
      opensAt: at(-3 * DAY),
      closesAt: at(-3 * HOUR),
      reconcileBy: at(-2 * HOUR),
      eventAt: at(1 * DAY),
      myOutstandingPaise: null,
      myStakePaise: null,
    },
    {
      id: "clx0bet00099",
      roomSlug: "euros-2028",
      title: "Will it rain at Priya’s wedding?",
      status: "DRAFT",
      creator: DAVE,
      outcomeCount: 2,
      bettorCount: 0,
      poolPaise: "0",
      provisional: true,
      opensAt: at(2 * DAY),
      closesAt: at(9 * DAY),
      reconcileBy: at(10 * DAY),
      eventAt: at(10 * DAY),
      myOutstandingPaise: null,
      myStakePaise: null,
    },
  ],
  random: [
    {
      id: "clx0bet00010",
      roomSlug: "random",
      title: "Rain on Sunday?",
      status: "OPEN",
      creator: MEERA,
      outcomeCount: 2,
      bettorCount: 4,
      poolPaise: "125000",
      provisional: true,
      opensAt: at(-1 * DAY),
      closesAt: at(2 * DAY),
      reconcileBy: at(3 * DAY),
      eventAt: at(3 * DAY),
      myOutstandingPaise: null,
      myStakePaise: null,
    },
    {
      id: "clx0bet00011",
      roomSlug: "random",
      title: "Sam’s flight is late again",
      status: "RESOLVED",
      creator: SAM,
      outcomeCount: 2,
      bettorCount: 5,
      poolPaise: "350000",
      // RESOLVED is provisional: a winner exists, but the dispute window is open.
      provisional: true,
      opensAt: at(-8 * DAY),
      closesAt: at(-3 * DAY),
      reconcileBy: at(-2 * DAY),
      eventAt: at(-2 * DAY),
      myOutstandingPaise: "0",
      myStakePaise: "50000",
    },
  ],
  // Present and empty. A room with no bets should invite you to put one up.
  office: [],
};

/* -------------------------------------------------------------------------- */
/* Bet detail — F3                                                             */
/* -------------------------------------------------------------------------- */

/**
 * A raw money transfer, before it's grouped into a `Position`. Deliberately not
 * the wire `Contribution` shape — `outcome` is an index into the seed's own
 * `outcomeLabels`, which is easier to author by hand than a synthesized id.
 */
interface ContribSeed {
  id: string;
  user: UserRef;
  outcome: number;
  amountPaise: bigint;
  status: ContribStatus;
  placedAt: string;
  sentAt?: string | null;
  confirmedAt?: string | null;
  voidedAt?: string | null;
}

interface BetSeed {
  id: string;
  roomSlug: string;
  title: string;
  description: string | null;
  resolutionCriteria: string;
  creator: UserRef;
  status: BetDetail["status"];
  /**
   * Mirrors the precedent already set by `BETS` above: `true` for
   * DRAFT/OPEN/CLOSED/RESOLVED, `false` for LOCKED/DISPUTED/SETTLED/VOID. Passed
   * explicitly rather than derived, because RESOLVED's `true` doesn't follow from
   * "LOCKED or later" alone — it needs the dispute-window reasoning spelled out at
   * the call site, same as the comment on `clx0bet00011` above.
   */
  provisional: boolean;
  upiId: string;
  upiQrUrl: string | null;
  rakeEnabled: boolean;
  rakeBps: number;
  opensAt: string;
  closesAt: string;
  reconcileBy: string;
  eventAt: string | null;
  lockedAt: string | null;
  resolvedAt: string | null;
  disputeWindowEndsAt: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  outcomeLabels: string[];
  winningOutcomeLabel: string | null;
  contributions: ContribSeed[];
  disputes: Dispute[];
  /** Only set once resolved — real payouts are computed, never authored by hand. */
  generatePayouts: boolean;
  /**
   * A manual void with no winner to compute against (a match called off, say) —
   * `lib/pool.ts`'s `computePayouts` needs a `winningOutcomeId` even for its own
   * "nobody backed the winner" VOID branch, and there isn't one here. Refunds
   * face value of every CONFIRMED contribution instead. Never both this and
   * `generatePayouts` on the same seed.
   */
  refundAll?: boolean;
  payoutStatuses?: Record<string, PayoutRow["status"]>;
  canPlaceBet: boolean;
  canDispute: boolean;
  isRoomAdmin: boolean;
}

type PayoutRow = { userId: string; status: Payout["status"] };

/**
 * The only place a bet-detail fixture's numbers get computed. Pool totals, odds,
 * positions and (where applicable) payouts all run through the same pure math
 * `lib/pool.ts` gives the real backend — so a fixture can't drift from the
 * invariants `mocks/data.test.ts` checks, because there's no second, hand-typed
 * copy of the arithmetic to drift from. See CLAUDE.md: "A screen reviewed against
 * fixture odds that don't equal distributable / outcomePool is a screen reviewed
 * against a lie."
 */
function buildBetDetail(seed: BetSeed): Omit<BetDetail, "serverTime"> {
  const outcomeDefs: PoolOutcome[] = seed.outcomeLabels.map((label, i) => ({
    id: `${seed.id}-out-${i}`,
    label,
  }));

  const poolContribs: PoolContribution[] = seed.contributions.map((c) => ({
    userId: c.user.id,
    outcomeId: `${seed.id}-out-${c.outcome}`,
    amountPaise: c.amountPaise,
    status: c.status,
  }));

  const includeStatuses = seed.provisional ? INDICATIVE_STATUSES : FINAL_STATUSES;
  const odds = computeOdds(poolContribs, outcomeDefs, {
    rakeBps: seed.rakeEnabled ? seed.rakeBps : 0,
    includeStatuses,
  });

  // Group raw transfers into positions — one per (user, outcome), never one per
  // transfer. `totalPaise` / `confirmedPaise` count PENDING+SENT+CONFIRMED /
  // CONFIRMED-only respectively, independent of the bet's `provisional` flag:
  // that's a property of the position, not of when the pool was last computed.
  const positions = new Map<string, Position>();
  for (const c of seed.contributions) {
    const key = `${c.user.id}:${c.outcome}`;
    let pos = positions.get(key);
    if (!pos) {
      pos = {
        id: `${seed.id}-pos-${key}`,
        user: c.user,
        outcomeId: `${seed.id}-out-${c.outcome}`,
        totalPaise: "0",
        confirmedPaise: "0",
        outstandingPaise: "0",
        contributions: [],
      };
      positions.set(key, pos);
    }
    pos.contributions.push({
      id: c.id,
      amountPaise: c.amountPaise.toString(),
      status: c.status,
      placedAt: c.placedAt,
      sentAt: c.sentAt ?? null,
      confirmedAt: c.confirmedAt ?? null,
      voidedAt: c.voidedAt ?? null,
    });
  }
  for (const pos of positions.values()) {
    let total = 0n;
    let confirmed = 0n;
    for (const contrib of pos.contributions) {
      const amt = BigInt(contrib.amountPaise);
      if (contrib.status !== "VOID") total += amt;
      if (contrib.status === "CONFIRMED") confirmed += amt;
    }
    pos.totalPaise = total.toString();
    pos.confirmedPaise = confirmed.toString();
    pos.outstandingPaise = (total - confirmed).toString();
  }

  const outcomes: Outcome[] = outcomeDefs.map((def, i) => {
    const computed = odds.outcomes.find((o) => o.outcomeId === def.id)!;
    return {
      id: def.id,
      label: seed.outcomeLabels[i],
      sortOrder: i,
      poolPaise: computed.poolPaise.toString(),
      bettorCount: computed.bettorCount,
      odds: computed.odds,
      isWinner: seed.winningOutcomeLabel === def.label,
      positions: [...positions.values()]
        .filter((p) => p.outcomeId === def.id)
        .sort((a, b) => (a.user.name < b.user.name ? -1 : 1)),
    };
  });

  const myPositions = [...positions.values()].filter((p) => p.user.id === CURRENT_USER.id);
  const myOutstandingTotal = myPositions.reduce((sum, p) => sum + BigInt(p.outstandingPaise), 0n);
  const myOutstandingPaise = myPositions.length === 0 ? null : myOutstandingTotal.toString();

  // "At current odds": for each of the caller's positions, what their stake on
  // that outcome is worth if the pool stopped moving right now. Summed across a
  // hedge — the schema allows backing two outcomes, and this is the only sum
  // that makes the field a single scalar rather than one per outcome.
  let myProjectedReturnPaise: string | null = null;
  {
    let total = 0n;
    let any = false;
    for (const p of myPositions) {
      const outcome = outcomes.find((o) => o.id === p.outcomeId)!;
      const stakeBasis = BigInt(seed.provisional ? p.totalPaise : p.confirmedPaise);
      const outcomeStake = BigInt(outcome.poolPaise);
      if (outcomeStake > 0n && stakeBasis > 0n) {
        total += (odds.distributablePaise * stakeBasis) / outcomeStake;
        any = true;
      }
    }
    myProjectedReturnPaise = any ? total.toString() : null;
  }

  let payouts: Payout[] = [];
  if (seed.generatePayouts && seed.winningOutcomeLabel !== null) {
    const winningOutcomeId = `${seed.id}-out-${seed.outcomeLabels.indexOf(seed.winningOutcomeLabel)}`;
    const result = computePayouts(poolContribs, winningOutcomeId, {
      rakeBps: seed.rakeEnabled ? seed.rakeBps : 0,
    });
    const rows = result.kind === "PAYOUT" ? result.payouts : result.refunds;
    // Uniform across the whole set: a payout run is either a real distribution
    // to winners (WIN) or, once `computePayouts` itself falls back to VOID
    // (nobody backed the winner), a refund — never a mix of the two.
    const kind: Payout["kind"] = result.kind === "PAYOUT" ? "WIN" : "REFUND";
    payouts = rows.map((row) => {
      const user = seed.contributions.find((c) => c.user.id === row.userId)!.user;
      const status = seed.payoutStatuses?.[row.userId] ?? "CONFIRMED";
      return {
        id: `${seed.id}-payout-${row.userId}`,
        user,
        amountPaise: row.amountPaise.toString(),
        status,
        kind,
        sentAt: status === "PENDING" ? null : at(-1 * HOUR),
        confirmedAt: status === "CONFIRMED" ? at(-30 * MINUTE) : null,
      };
    });
  } else if (seed.refundAll) {
    const totals = new Map<string, bigint>();
    for (const c of seed.contributions) {
      if (c.status === "CONFIRMED") totals.set(c.user.id, (totals.get(c.user.id) ?? 0n) + c.amountPaise);
    }
    payouts = [...totals.entries()].map(([userId, amountPaise]) => {
      const status = seed.payoutStatuses?.[userId] ?? "CONFIRMED";
      return {
        id: `${seed.id}-payout-${userId}`,
        user: seed.contributions.find((c) => c.user.id === userId)!.user,
        amountPaise: amountPaise.toString(),
        status,
        kind: "REFUND" as const,
        sentAt: status === "PENDING" ? null : at(-1 * HOUR),
        confirmedAt: status === "CONFIRMED" ? at(-30 * MINUTE) : null,
      };
    });
  }

  return {
    id: seed.id,
    roomSlug: seed.roomSlug,
    title: seed.title,
    description: seed.description,
    resolutionCriteria: seed.resolutionCriteria,
    creator: seed.creator,
    isCreator: seed.creator.id === CURRENT_USER.id,
    isRoomAdmin: seed.isRoomAdmin,

    status: seed.status,
    provisional: seed.provisional,

    upiId: seed.upiId,
    upiQrUrl: seed.upiQrUrl,

    rakeEnabled: seed.rakeEnabled,
    rakeBps: seed.rakeBps,

    opensAt: seed.opensAt,
    closesAt: seed.closesAt,
    reconcileBy: seed.reconcileBy,
    eventAt: seed.eventAt,
    lockedAt: seed.lockedAt,
    resolvedAt: seed.resolvedAt,
    disputeWindowEndsAt: seed.disputeWindowEndsAt,
    voidedAt: seed.voidedAt,
    voidReason: seed.voidReason,

    pool: {
      totalPaise: odds.poolPaise.toString(),
      rakePaise: odds.rakePaise.toString(),
      distributablePaise: odds.distributablePaise.toString(),
      bettorCount: new Set(poolContribs.filter((c) => includeStatuses.includes(c.status)).map((c) => c.userId))
        .size,
    },

    outcomes,
    winningOutcomeId:
      seed.winningOutcomeLabel === null
        ? null
        : `${seed.id}-out-${seed.outcomeLabels.indexOf(seed.winningOutcomeLabel)}`,

    myPositions,
    myOutstandingPaise,
    myProjectedReturnPaise,

    payouts,
    disputes: seed.disputes,

    canPlaceBet: seed.canPlaceBet,
    canDispute: seed.canDispute,
  };
}

/** Every contribution voids except CONFIRMED ones — what `POST /bets/{id}/lock` does. */
function lockSeed(seed: BetSeed, lockedAt: string): BetSeed {
  return {
    ...seed,
    status: "LOCKED",
    provisional: false,
    lockedAt,
    contributions: seed.contributions.map((c) =>
      c.status === "CONFIRMED" ? c : { ...c, status: "VOID", voidedAt: lockedAt }
    ),
  };
}

export const BET_SEEDS: Record<string, BetSeed> = {
  "clx0bet00001": {
    id: "clx0bet00001",
    roomSlug: "euros-2028",
    title: "Who wins the league?",
    description: "Straight up, no each-way. Whoever lifts the trophy in May.",
    resolutionCriteria:
      "Final Premier League table on the BBC Sport site at 23:59 IST on the last matchday of the 2027/28 season. Whoever’s top wins it.",
    creator: DAVE,
    status: "OPEN",
    provisional: true,
    upiId: "dave@okhdfcbank",
    upiQrUrl: null,
    rakeEnabled: false,
    rakeBps: 0,
    opensAt: at(-2 * DAY),
    closesAt: at(38 * HOUR),
    reconcileBy: at(48 * HOUR),
    eventAt: at(4 * DAY),
    lockedAt: null,
    resolvedAt: null,
    disputeWindowEndsAt: null,
    voidedAt: null,
    voidReason: null,
    outcomeLabels: ["Arsenal", "Chelsea", "Spurs", "Anyone else"],
    winningOutcomeLabel: null,
    // Dave hedges — Arsenal is the main position (and mid-top-up, hence PENDING),
    // with a small Chelsea stake alongside it. Exercises myPositions as an array.
    contributions: [
      { id: "c001", user: DAVE, outcome: 0, amountPaise: 500000n, status: "CONFIRMED", placedAt: at(-2 * DAY), confirmedAt: at(-2 * DAY) },
      { id: "c002", user: DAVE, outcome: 0, amountPaise: 200000n, status: "PENDING", placedAt: at(-6 * HOUR) },
      { id: "c003", user: DAVE, outcome: 1, amountPaise: 100000n, status: "CONFIRMED", placedAt: at(-30 * HOUR), confirmedAt: at(-29 * HOUR) },
      { id: "c004", user: SAM, outcome: 0, amountPaise: 300000n, status: "CONFIRMED", placedAt: at(-40 * HOUR), confirmedAt: at(-39 * HOUR) },
      { id: "c005", user: PRIYA, outcome: 0, amountPaise: 150000n, status: "SENT", placedAt: at(-4 * HOUR), sentAt: at(-3 * HOUR) },
      { id: "c006", user: ARJUN, outcome: 1, amountPaise: 400000n, status: "CONFIRMED", placedAt: at(-3 * DAY), confirmedAt: at(-3 * DAY) },
      { id: "c007", user: MEERA, outcome: 1, amountPaise: 100000n, status: "PENDING", placedAt: at(-2 * HOUR) },
      { id: "c008", user: ROHIT, outcome: 2, amountPaise: 900000n, status: "CONFIRMED", placedAt: at(-5 * DAY), confirmedAt: at(-5 * DAY) },
      { id: "c009", user: SAM, outcome: 3, amountPaise: 100000n, status: "CONFIRMED", placedAt: at(-40 * HOUR), confirmedAt: at(-39 * HOUR) },
    ],
    disputes: [],
    generatePayouts: false,
    canPlaceBet: true,
    canDispute: false,
    isRoomAdmin: true,
  },

  "clx0bet00003": {
    id: "clx0bet00003",
    roomSlug: "euros-2028",
    title: "First goalscorer, Saturday",
    description: null,
    resolutionCriteria:
      "The player credited with the first goal on the official Premier League matchcentre. Own goals don’t count — next scorer wins it instead.",
    creator: DAVE,
    status: "CLOSED",
    provisional: true,
    upiId: "dave@okhdfcbank",
    upiQrUrl: null,
    rakeEnabled: false,
    rakeBps: 0,
    opensAt: at(-4 * DAY),
    closesAt: at(-3 * HOUR),
    reconcileBy: at(7 * HOUR),
    eventAt: at(20 * HOUR),
    lockedAt: null,
    resolvedAt: null,
    disputeWindowEndsAt: null,
    voidedAt: null,
    voidReason: null,
    outcomeLabels: ["Saka", "Havertz", "Palmer", "Ødegaard", "Own goal", "Anyone else"],
    // Reconciliation in progress: Dave's own stake is confirmed, but three other
    // bettors are still owed a look at their UPI app — the red dot has work to do.
    winningOutcomeLabel: null,
    contributions: [
      { id: "c010", user: DAVE, outcome: 0, amountPaise: 300000n, status: "CONFIRMED", placedAt: at(-3 * DAY), confirmedAt: at(-3 * DAY) },
      { id: "c011", user: SAM, outcome: 0, amountPaise: 200000n, status: "SENT", placedAt: at(-1 * DAY), sentAt: at(-20 * HOUR) },
      { id: "c012", user: PRIYA, outcome: 1, amountPaise: 250000n, status: "CONFIRMED", placedAt: at(-2 * DAY), confirmedAt: at(-2 * DAY) },
      { id: "c013", user: ARJUN, outcome: 2, amountPaise: 150000n, status: "PENDING", placedAt: at(-5 * HOUR) },
      { id: "c014", user: MEERA, outcome: 3, amountPaise: 350000n, status: "CONFIRMED", placedAt: at(-3 * DAY), confirmedAt: at(-3 * DAY) },
      { id: "c015", user: ROHIT, outcome: 4, amountPaise: 100000n, status: "SENT", placedAt: at(-6 * HOUR), sentAt: at(-5 * HOUR) },
      { id: "c016", user: SAM, outcome: 5, amountPaise: 300000n, status: "CONFIRMED", placedAt: at(-2 * DAY), confirmedAt: at(-2 * DAY) },
    ],
    disputes: [],
    generatePayouts: false,
    canPlaceBet: false,
    canDispute: false,
    isRoomAdmin: true,
  },

  "clx0bet00004": {
    id: "clx0bet00004",
    roomSlug: "euros-2028",
    title: "Top scorer by January",
    description: "Golden Boot pace, halfway point.",
    resolutionCriteria:
      "Premier League top scorer per the official league site’s stats page at midnight IST, 1 January. Ties split the outcome’s pool evenly.",
    creator: PRIYA,
    status: "LOCKED",
    provisional: false,
    upiId: "priya@ybl",
    upiQrUrl: null,
    rakeEnabled: false,
    rakeBps: 0,
    opensAt: at(-12 * DAY),
    closesAt: at(-2 * DAY),
    reconcileBy: at(-30 * HOUR),
    eventAt: at(6 * DAY),
    lockedAt: at(-29 * HOUR),
    resolvedAt: null,
    disputeWindowEndsAt: null,
    voidedAt: null,
    voidReason: null,
    outcomeLabels: ["Haaland", "Salah", "Watkins"],
    winningOutcomeLabel: null,
    // Already post-lock: everything unconfirmed has voided out. Priya's ₹1,50,000
    // top-up never got confirmed and is gone — the survivor is her ₹5,00,000.
    contributions: [
      { id: "c020", user: DAVE, outcome: 0, amountPaise: 500000n, status: "CONFIRMED", placedAt: at(-10 * DAY), confirmedAt: at(-9 * DAY) },
      { id: "c021", user: SAM, outcome: 0, amountPaise: 300000n, status: "CONFIRMED", placedAt: at(-9 * DAY), confirmedAt: at(-9 * DAY) },
      { id: "c022", user: PRIYA, outcome: 1, amountPaise: 500000n, status: "CONFIRMED", placedAt: at(-11 * DAY), confirmedAt: at(-10 * DAY) },
      { id: "c023", user: PRIYA, outcome: 1, amountPaise: 150000n, status: "VOID", placedAt: at(-31 * HOUR), voidedAt: at(-29 * HOUR) },
      { id: "c024", user: ARJUN, outcome: 2, amountPaise: 400000n, status: "CONFIRMED", placedAt: at(-8 * DAY), confirmedAt: at(-8 * DAY) },
      { id: "c025", user: MEERA, outcome: 0, amountPaise: 600000n, status: "CONFIRMED", placedAt: at(-7 * DAY), confirmedAt: at(-7 * DAY) },
      { id: "c026", user: ROHIT, outcome: 1, amountPaise: 700000n, status: "CONFIRMED", placedAt: at(-6 * DAY), confirmedAt: at(-6 * DAY) },
      { id: "c027", user: MEERA, outcome: 2, amountPaise: 200000n, status: "VOID", placedAt: at(-30 * HOUR), voidedAt: at(-29 * HOUR) },
    ],
    disputes: [],
    generatePayouts: false,
    canPlaceBet: false,
    canDispute: false,
    isRoomAdmin: true,
  },

  "clx0bet00005": {
    id: "clx0bet00005",
    roomSlug: "euros-2028",
    title: "Does Arjun finish the marathon under 4h?",
    description: "He said he’d train. He did not train.",
    resolutionCriteria: "Arjun’s chip time on the official race timing page. Under 4:00:00 exactly wins Yes.",
    creator: SAM,
    status: "DISPUTED",
    provisional: false,
    upiId: "sam@paytm",
    upiQrUrl: null,
    rakeEnabled: false,
    rakeBps: 0,
    opensAt: at(-20 * DAY),
    closesAt: at(-9 * DAY),
    reconcileBy: at(-8 * DAY),
    eventAt: at(-7 * DAY),
    lockedAt: at(-8 * DAY),
    resolvedAt: at(-7 * DAY),
    disputeWindowEndsAt: at(17 * HOUR),
    voidedAt: null,
    voidReason: null,
    outcomeLabels: ["Yes", "No"],
    winningOutcomeLabel: "Yes",
    contributions: [
      { id: "c030", user: DAVE, outcome: 0, amountPaise: 1000000n, status: "CONFIRMED", placedAt: at(-19 * DAY), confirmedAt: at(-18 * DAY) },
      { id: "c031", user: SAM, outcome: 0, amountPaise: 500000n, status: "CONFIRMED", placedAt: at(-18 * DAY), confirmedAt: at(-17 * DAY) },
      { id: "c032", user: PRIYA, outcome: 1, amountPaise: 1200000n, status: "CONFIRMED", placedAt: at(-17 * DAY), confirmedAt: at(-16 * DAY) },
      { id: "c033", user: MEERA, outcome: 1, amountPaise: 900000n, status: "CONFIRMED", placedAt: at(-16 * DAY), confirmedAt: at(-15 * DAY) },
      { id: "c034", user: ROHIT, outcome: 0, amountPaise: 800000n, status: "CONFIRMED", placedAt: at(-15 * DAY), confirmedAt: at(-14 * DAY) },
    ],
    disputes: [
      {
        id: "d001",
        betId: "clx0bet00005",
        raisedBy: PRIYA,
        reason:
          "The official timing mat glitched at the 30k marker and Arjun’s splits don’t reconcile — his own watch has him finishing at 4:03, a minute either side of the cutoff. Asking for the watch time to stand instead of the mat’s.",
        status: "OPEN",
        // Raised against a normal resolution (winner "Yes") — uphold voids and
        // refunds, reject lets the result stand. The RESOLVED polarity in the queue.
        raisedAgainst: "RESOLVED",
        resolutionNote: null,
        createdAt: at(-6 * DAY),
        resolvedAt: null,
        resolvedBy: null,
      },
    ],
    generatePayouts: false,
    canPlaceBet: false,
    canDispute: false,
    isRoomAdmin: true,
  },

  "clx0bet00006": {
    id: "clx0bet00006",
    roomSlug: "euros-2028",
    title: "Opening weekend clean sheets",
    description: null,
    resolutionCriteria:
      "Team with the most clean sheets across the opening weekend’s fixtures, per the official Premier League stats page. Ties split the pool.",
    creator: DAVE,
    status: "SETTLED",
    provisional: false,
    upiId: "dave@okhdfcbank",
    upiQrUrl: null,
    rakeEnabled: false,
    rakeBps: 0,
    opensAt: at(-30 * DAY),
    closesAt: at(-24 * DAY),
    reconcileBy: at(-23 * DAY),
    eventAt: at(-22 * DAY),
    lockedAt: at(-23 * DAY),
    resolvedAt: at(-21 * DAY),
    disputeWindowEndsAt: at(-20 * DAY),
    voidedAt: null,
    voidReason: null,
    outcomeLabels: ["Arsenal", "City", "Villa"],
    winningOutcomeLabel: "Arsenal",
    contributions: [
      { id: "c040", user: DAVE, outcome: 0, amountPaise: 400000n, status: "CONFIRMED", placedAt: at(-29 * DAY), confirmedAt: at(-28 * DAY) },
      { id: "c041", user: SAM, outcome: 0, amountPaise: 300000n, status: "CONFIRMED", placedAt: at(-28 * DAY), confirmedAt: at(-27 * DAY) },
      { id: "c042", user: PRIYA, outcome: 1, amountPaise: 600000n, status: "CONFIRMED", placedAt: at(-27 * DAY), confirmedAt: at(-26 * DAY) },
      { id: "c043", user: ARJUN, outcome: 2, amountPaise: 500000n, status: "CONFIRMED", placedAt: at(-26 * DAY), confirmedAt: at(-25 * DAY) },
      { id: "c044", user: MEERA, outcome: 0, amountPaise: 200000n, status: "CONFIRMED", placedAt: at(-25 * DAY), confirmedAt: at(-24 * DAY) },
      { id: "c045", user: ROHIT, outcome: 1, amountPaise: 400000n, status: "CONFIRMED", placedAt: at(-25 * DAY), confirmedAt: at(-24 * DAY) },
    ],
    // A dispute that was raised and REJECTED — the result stood and the bet went
    // on to settle. Feeds the queue's Rejected/All filters and the DisputePanel's
    // quieter resolved-history row.
    disputes: [
      {
        id: "d003",
        betId: "clx0bet00006",
        raisedBy: PRIYA,
        reason:
          "Villa kept a clean sheet in the late kickoff that the stats page hadn’t updated when the call was made — asking for a recount before payouts.",
        status: "REJECTED",
        raisedAgainst: "RESOLVED",
        resolutionNote:
          "Checked the official page after the late game posted — Arsenal still had the most clean sheets across the weekend. The call stands.",
        createdAt: at(-21 * DAY),
        resolvedAt: at(-20 * DAY),
        resolvedBy: SAM,
      },
    ],
    generatePayouts: true,
    canPlaceBet: false,
    canDispute: false,
    isRoomAdmin: true,
  },

  "clx0bet00007": {
    id: "clx0bet00007",
    roomSlug: "euros-2028",
    title: "Friendly vs Spain — result",
    description: null,
    resolutionCriteria: "Full-time result per the official match report. Extra time doesn’t apply — it’s a friendly.",
    creator: MEERA,
    status: "VOID",
    provisional: false,
    upiId: "meera@oksbi",
    upiQrUrl: null,
    rakeEnabled: false,
    rakeBps: 0,
    opensAt: at(-40 * DAY),
    closesAt: at(-33 * DAY),
    reconcileBy: at(-32 * DAY),
    eventAt: at(-31 * DAY),
    lockedAt: at(-32 * DAY),
    resolvedAt: null,
    disputeWindowEndsAt: null,
    voidedAt: at(-31 * DAY),
    voidReason: "Match was called off at half-time for a floodlight failure and never rescheduled inside the resolution window. Everyone’s made whole.",
    outcomeLabels: ["Win", "Draw", "Loss"],
    winningOutcomeLabel: null,
    contributions: [
      { id: "c050", user: DAVE, outcome: 0, amountPaise: 150000n, status: "CONFIRMED", placedAt: at(-39 * DAY), confirmedAt: at(-38 * DAY) },
      { id: "c051", user: SAM, outcome: 1, amountPaise: 200000n, status: "CONFIRMED", placedAt: at(-38 * DAY), confirmedAt: at(-37 * DAY) },
      { id: "c052", user: PRIYA, outcome: 2, amountPaise: 250000n, status: "CONFIRMED", placedAt: at(-37 * DAY), confirmedAt: at(-36 * DAY) },
      { id: "c053", user: ARJUN, outcome: 0, amountPaise: 300000n, status: "CONFIRMED", placedAt: at(-36 * DAY), confirmedAt: at(-35 * DAY) },
    ],
    disputes: [],
    // No winner — the match was called off, not adjudicated. Refunds face value
    // to everyone who paid in; no rake, ever, on a refund (.agent/IDEA.md).
    generatePayouts: false,
    refundAll: true,
    canPlaceBet: false,
    canDispute: false,
    isRoomAdmin: true,
  },

  "clx0bet00002": {
    id: "clx0bet00002",
    roomSlug: "euros-2028",
    // The title F1 sized the display face for. If it wraps badly, that's a bug.
    title: "Will Dave text his ex before Christmas?",
    description: null,
    resolutionCriteria: "Screenshots or it didn’t happen. Dave doesn’t get to self-report on this one — Sam adjudicates.",
    creator: SAM,
    status: "OPEN",
    provisional: true,
    upiId: "sam@paytm",
    upiQrUrl: null,
    rakeEnabled: false,
    rakeBps: 0,
    opensAt: at(-6 * DAY),
    closesAt: at(45 * MINUTE),
    reconcileBy: at(10 * HOUR),
    eventAt: null,
    lockedAt: null,
    resolvedAt: null,
    disputeWindowEndsAt: null,
    voidedAt: null,
    voidReason: null,
    outcomeLabels: ["Yes", "No"],
    winningOutcomeLabel: null,
    // Dave isn't in this one — the point of this fixture is "you're not in it".
    contributions: [
      { id: "c070", user: SAM, outcome: 0, amountPaise: 300000n, status: "CONFIRMED", placedAt: at(-5 * DAY), confirmedAt: at(-5 * DAY) },
      { id: "c071", user: PRIYA, outcome: 1, amountPaise: 250000n, status: "CONFIRMED", placedAt: at(-4 * DAY), confirmedAt: at(-4 * DAY) },
      { id: "c072", user: ARJUN, outcome: 0, amountPaise: 400000n, status: "SENT", placedAt: at(-3 * HOUR), sentAt: at(-2 * HOUR) },
      { id: "c073", user: MEERA, outcome: 1, amountPaise: 350000n, status: "CONFIRMED", placedAt: at(-2 * DAY), confirmedAt: at(-2 * DAY) },
      { id: "c074", user: ROHIT, outcome: 0, amountPaise: 500000n, status: "CONFIRMED", placedAt: at(-1 * DAY), confirmedAt: at(-1 * DAY) },
    ],
    disputes: [],
    generatePayouts: false,
    canPlaceBet: true,
    canDispute: false,
    isRoomAdmin: true,
  },

  "clx0bet00010": {
    id: "clx0bet00010",
    roomSlug: "random",
    title: "Rain on Sunday?",
    description: null,
    resolutionCriteria: "IMD’s nearest station recording measurable rainfall between 6am and 6pm IST on Sunday.",
    creator: MEERA,
    status: "OPEN",
    provisional: true,
    upiId: "meera@oksbi",
    // The one fixture with a QR. Every other bet has `upiQrUrl: null`, which is the real
    // default — creators upload a photo of their bank's QR, and most won't. This exists so
    // the QR path is buildable and reviewable; the upload flow is nobody's task yet (F4).
    // Placeholder image; does not resolve to a real UPI handle.
    upiQrUrl: "/upi-qr-placeholder.png",
    rakeEnabled: false,
    rakeBps: 0,
    opensAt: at(-1 * DAY),
    closesAt: at(2 * DAY),
    reconcileBy: at(3 * DAY),
    eventAt: at(3 * DAY),
    lockedAt: null,
    resolvedAt: null,
    disputeWindowEndsAt: null,
    voidedAt: null,
    voidReason: null,
    outcomeLabels: ["Yes", "No"],
    winningOutcomeLabel: null,
    contributions: [
      { id: "c080", user: SAM, outcome: 0, amountPaise: 30000n, status: "CONFIRMED", placedAt: at(-1 * DAY), confirmedAt: at(-20 * HOUR) },
      { id: "c081", user: PRIYA, outcome: 1, amountPaise: 40000n, status: "CONFIRMED", placedAt: at(-18 * HOUR), confirmedAt: at(-17 * HOUR) },
      { id: "c082", user: ARJUN, outcome: 0, amountPaise: 25000n, status: "SENT", placedAt: at(-4 * HOUR), sentAt: at(-3 * HOUR) },
      { id: "c083", user: ROHIT, outcome: 1, amountPaise: 30000n, status: "CONFIRMED", placedAt: at(-10 * HOUR), confirmedAt: at(-9 * HOUR) },
    ],
    disputes: [],
    generatePayouts: false,
    canPlaceBet: true,
    canDispute: false,
    isRoomAdmin: false,
  },

  "clx0bet00011": {
    id: "clx0bet00011",
    roomSlug: "random",
    title: "Sam’s flight is late again",
    description: null,
    resolutionCriteria: "Delayed if wheels-up is more than 30 minutes past the scheduled departure, per the airline app.",
    creator: SAM,
    status: "RESOLVED",
    // Established by the existing BetSummary fixture's own comment: RESOLVED is
    // provisional despite a winner existing, because the dispute window is open.
    provisional: true,
    upiId: "sam@paytm",
    upiQrUrl: null,
    rakeEnabled: false,
    rakeBps: 0,
    opensAt: at(-8 * DAY),
    closesAt: at(-3 * DAY),
    reconcileBy: at(-2 * DAY),
    eventAt: at(-2 * DAY),
    lockedAt: at(-2 * DAY),
    resolvedAt: at(-1 * DAY),
    disputeWindowEndsAt: at(23 * HOUR),
    voidedAt: null,
    voidReason: null,
    outcomeLabels: ["Late", "On time"],
    winningOutcomeLabel: "Late",
    contributions: [
      { id: "c060", user: DAVE, outcome: 0, amountPaise: 50000n, status: "CONFIRMED", placedAt: at(-7 * DAY), confirmedAt: at(-6 * DAY) },
      { id: "c061", user: SAM, outcome: 1, amountPaise: 80000n, status: "CONFIRMED", placedAt: at(-7 * DAY), confirmedAt: at(-6 * DAY) },
      { id: "c062", user: MEERA, outcome: 0, amountPaise: 120000n, status: "CONFIRMED", placedAt: at(-6 * DAY), confirmedAt: at(-5 * DAY) },
      { id: "c063", user: PRIYA, outcome: 0, amountPaise: 60000n, status: "CONFIRMED", placedAt: at(-6 * DAY), confirmedAt: at(-5 * DAY) },
      { id: "c064", user: ARJUN, outcome: 1, amountPaise: 40000n, status: "CONFIRMED", placedAt: at(-5 * DAY), confirmedAt: at(-4 * DAY) },
    ],
    disputes: [],
    // Window's still open — payouts don't generate until it shuts with no dispute.
    generatePayouts: false,
    canPlaceBet: false,
    // Dave holds a position and the window's open, so he can challenge the call.
    canDispute: true,
    isRoomAdmin: false,
  },

  "clx0bet00099": {
    id: "clx0bet00099",
    roomSlug: "euros-2028",
    title: "Will it rain at Priya’s wedding?",
    description: "Outdoor ceremony. She will not be happy if this resolves Yes.",
    resolutionCriteria: "IMD’s Chennai station recording any measurable rainfall between 9am and 6pm on the day.",
    creator: DAVE,
    status: "DRAFT",
    provisional: true,
    upiId: "dave@okhdfcbank",
    upiQrUrl: null,
    rakeEnabled: false,
    rakeBps: 0,
    opensAt: at(2 * DAY),
    closesAt: at(9 * DAY),
    reconcileBy: at(10 * DAY),
    eventAt: at(10 * DAY),
    lockedAt: null,
    resolvedAt: null,
    disputeWindowEndsAt: null,
    voidedAt: null,
    voidReason: null,
    outcomeLabels: ["Yes", "No"],
    winningOutcomeLabel: null,
    contributions: [],
    disputes: [],
    generatePayouts: false,
    canPlaceBet: false,
    canDispute: false,
    isRoomAdmin: true,
  },

  // Not in any room's list — a draft belongs to its creator alone. Exists so
  // `getBet` has something real to enforce NOT_FOUND against: API.md says a
  // room member who isn't the draft's creator gets NOT_FOUND, same as a
  // stranger. Requested directly by id in mocks/data.test.ts.
  "clx0bet00098": {
    id: "clx0bet00098",
    roomSlug: "euros-2028",
    title: "Sam’s secret draft",
    description: null,
    resolutionCriteria: "Not public yet.",
    creator: SAM,
    status: "DRAFT",
    provisional: true,
    upiId: "sam@paytm",
    upiQrUrl: null,
    rakeEnabled: false,
    rakeBps: 0,
    opensAt: at(3 * DAY),
    closesAt: at(10 * DAY),
    reconcileBy: at(11 * DAY),
    eventAt: null,
    lockedAt: null,
    resolvedAt: null,
    disputeWindowEndsAt: null,
    voidedAt: null,
    voidReason: null,
    outcomeLabels: ["Yes", "No"],
    winningOutcomeLabel: null,
    contributions: [],
    disputes: [],
    generatePayouts: false,
    canPlaceBet: false,
    canDispute: false,
    isRoomAdmin: true,
  },

  /**
   * F5's rage test: 20 bettors, 24 contributions, every hard case the reconcile
   * screen has to survive at once — top-ups whose sibling sort order splits them
   * apart, a partial void, two people at exactly the same amount, the longest
   * name in the fixture set, and a five-minutes-to-buzzer clump.
   */
  "clx0bet00008": {
    id: "clx0bet00008",
    roomSlug: "euros-2028",
    title: "Golden Boot — Euros 2028",
    description: null,
    resolutionCriteria:
      "Top scorer across the whole tournament per UEFA's official stats page. Ties split the outcome's pool evenly.",
    creator: DAVE,
    status: "CLOSED",
    provisional: true,
    upiId: "dave@okhdfcbank",
    upiQrUrl: null,
    rakeEnabled: false,
    rakeBps: 0,
    opensAt: at(-4 * DAY),
    closesAt: at(-2 * HOUR),
    reconcileBy: at(6 * HOUR),
    eventAt: at(3 * DAY),
    lockedAt: null,
    resolvedAt: null,
    disputeWindowEndsAt: null,
    voidedAt: null,
    voidReason: null,
    outcomeLabels: ["Spain", "France", "England", "Anyone else"],
    winningOutcomeLabel: null,
    contributions: [
      // Dave's own — confirmed, single row.
      { id: "c100", user: DAVE, outcome: 0, amountPaise: 300000n, status: "CONFIRMED", placedAt: at(-4 * DAY), confirmedAt: at(-4 * DAY) },

      // Sam — both SENT, adjacent (the "second transfer, same status" case).
      { id: "c101", user: SAM, outcome: 0, amountPaise: 200000n, status: "SENT", placedAt: at(-1 * DAY), sentAt: at(-23 * HOUR) },
      { id: "c102", user: SAM, outcome: 0, amountPaise: 150000n, status: "SENT", placedAt: at(-23 * HOUR), sentAt: at(-22 * HOUR) },

      // Priya — SENT, then a PENDING top-up minutes ago (sort order splits the pair).
      { id: "c103", user: PRIYA, outcome: 1, amountPaise: 400000n, status: "SENT", placedAt: at(-3 * DAY), sentAt: at(-3 * DAY) },
      { id: "c104", user: PRIYA, outcome: 1, amountPaise: 100000n, status: "PENDING", placedAt: at(-20 * MINUTE) },

      // Arjun — CONFIRMED base, SENT top-up (₹2,000 — one of the two identical amounts).
      { id: "c105", user: ARJUN, outcome: 2, amountPaise: 500000n, status: "CONFIRMED", placedAt: at(-2 * DAY), confirmedAt: at(-2 * DAY) },
      { id: "c106", user: ARJUN, outcome: 2, amountPaise: 200000n, status: "SENT", placedAt: at(-30 * MINUTE), sentAt: at(-25 * MINUTE) },

      // Meera — CONFIRMED base, VOID top-up. The partial-void guarantee: her
      // ₹6,000 survives even though this second transfer gets voided.
      { id: "c107", user: MEERA, outcome: 3, amountPaise: 600000n, status: "CONFIRMED", placedAt: at(-3 * DAY), confirmedAt: at(-3 * DAY) },
      { id: "c108", user: MEERA, outcome: 3, amountPaise: 150000n, status: "VOID", placedAt: at(-25 * HOUR), voidedAt: at(-20 * HOUR) },

      // Confirmed singles.
      { id: "c109", user: ROHIT, outcome: 1, amountPaise: 2500000n, status: "CONFIRMED", placedAt: at(-5 * DAY), confirmedAt: at(-5 * DAY) },
      { id: "c110", user: ISHAAN, outcome: 0, amountPaise: 350000n, status: "CONFIRMED", placedAt: at(-4 * DAY), confirmedAt: at(-4 * DAY) },
      { id: "c111", user: DIVYA, outcome: 2, amountPaise: 200000n, status: "CONFIRMED", placedAt: at(-4 * DAY), confirmedAt: at(-4 * DAY) },

      // Sent singles.
      { id: "c112", user: KARTHIK, outcome: 0, amountPaise: 450000n, status: "SENT", placedAt: at(-6 * HOUR), sentAt: at(-5 * HOUR) },
      { id: "c113", user: AYESHA, outcome: 1, amountPaise: 300000n, status: "SENT", placedAt: at(-5 * HOUR), sentAt: at(-4 * HOUR) },
      { id: "c114", user: WEI, outcome: 2, amountPaise: 250000n, status: "SENT", placedAt: at(-4 * HOUR), sentAt: at(-3 * HOUR) },
      { id: "c115", user: FARAH, outcome: 3, amountPaise: 500000n, status: "SENT", placedAt: at(-3 * HOUR), sentAt: at(-2 * HOUR) },
      { id: "c116", user: NIKHIL, outcome: 0, amountPaise: 100000n, status: "SENT", placedAt: at(-35 * MINUTE), sentAt: at(-30 * MINUTE) },
      { id: "c117", user: ZOYA, outcome: 1, amountPaise: 150000n, status: "SENT", placedAt: at(-32 * MINUTE), sentAt: at(-28 * MINUTE) },
      { id: "c118", user: TANMAY, outcome: 2, amountPaise: 200000n, status: "SENT", placedAt: at(-8 * HOUR), sentAt: at(-7 * HOUR) },

      // Pending singles — one at exactly ₹100, the real-life confusable amount.
      { id: "c119", user: LEELA, outcome: 3, amountPaise: 100000n, status: "PENDING", placedAt: at(-2 * HOUR) },
      { id: "c120", user: OMAR, outcome: 0, amountPaise: 300000n, status: "PENDING", placedAt: at(-1 * HOUR) },
      { id: "c121", user: SIMRAN, outcome: 1, amountPaise: 10000n, status: "PENDING", placedAt: at(-50 * MINUTE) },
      { id: "c122", user: ADITYA, outcome: 2, amountPaise: 200000n, status: "PENDING", placedAt: at(-40 * MINUTE) },
      { id: "c123", user: NOOR, outcome: 3, amountPaise: 150000n, status: "PENDING", placedAt: at(-38 * MINUTE) },
    ],
    disputes: [],
    generatePayouts: false,
    canPlaceBet: false,
    canDispute: false,
    isRoomAdmin: true,
  },

  /**
   * F5's small SINGLE_BETTOR/NO_CONFIRMED_CONTRIBUTIONS rehearsal: one confirmed
   * bettor, one still SENT, and a `reconcileBy` already in the past — locking
   * as-seeded voids the SENT row and leaves a pool of one, which `lockBet` turns
   * into a VOID rather than a real lock. Also the only fixture past its
   * `reconcileBy` while still CLOSED, so anyone (not just the creator) may lock it.
   */
  "clx0bet00009": {
    id: "clx0bet00009",
    roomSlug: "euros-2028",
    title: "Nets session — fastest ball",
    description: null,
    resolutionCriteria: "Speed gun reading on the clubhouse scoreboard, fastest of six balls each.",
    creator: DAVE,
    status: "CLOSED",
    provisional: true,
    upiId: "dave@okhdfcbank",
    upiQrUrl: null,
    rakeEnabled: false,
    rakeBps: 0,
    opensAt: at(-3 * DAY),
    closesAt: at(-3 * HOUR),
    reconcileBy: at(-2 * HOUR),
    eventAt: at(1 * DAY),
    lockedAt: null,
    resolvedAt: null,
    disputeWindowEndsAt: null,
    voidedAt: null,
    voidReason: null,
    outcomeLabels: ["Yes", "No"],
    winningOutcomeLabel: null,
    contributions: [
      { id: "c200", user: SAM, outcome: 0, amountPaise: 500000n, status: "CONFIRMED", placedAt: at(-2 * DAY), confirmedAt: at(-2 * DAY) },
      { id: "c201", user: PRIYA, outcome: 1, amountPaise: 300000n, status: "SENT", placedAt: at(-5 * HOUR), sentAt: at(-4 * HOUR) },
    ],
    disputes: [],
    generatePayouts: false,
    canPlaceBet: false,
    canDispute: false,
    isRoomAdmin: true,
  },

  /**
   * F6's second dispute polarity: a creator VOID that a bettor is contesting. Meera
   * called the match off (a provisional void, its own 24h window); Arjun, who's in
   * for real money, disputed the void before the window shut. So the bet is frozen
   * DISPUTED, and the open dispute's `raisedAgainst` is `VOID` — the queue's second
   * polarity, where *uphold* reverses the void and *reject* confirms it. No winner
   * was ever called (voided straight from LOCKED), so `winningOutcomeLabel` is null,
   * which is the queue's `winningOutcome: null` case. Creator is Meera, not Dave, so
   * Dave (the room admin) can actually rule on it.
   */
  "clx0bet00012": {
    id: "clx0bet00012",
    roomSlug: "euros-2028",
    title: "Sunday five-a-side — Reds or Blues?",
    description: "Winner takes it. Draw after 40 minutes goes to a penalty shootout.",
    resolutionCriteria:
      "Final score after 40 minutes, or the shootout result if level. Whoever’s keeping score on the WhatsApp group calls it.",
    creator: MEERA,
    status: "DISPUTED",
    provisional: false,
    upiId: "meera@oksbi",
    upiQrUrl: null,
    rakeEnabled: false,
    rakeBps: 0,
    opensAt: at(-6 * DAY),
    closesAt: at(-3 * DAY),
    reconcileBy: at(-2 * DAY),
    eventAt: at(-2 * DAY),
    lockedAt: at(-2 * DAY),
    resolvedAt: null,
    // Voided by the creator, then frozen by the dispute. The void's window is still
    // open — that's what made the void disputable in the first place.
    voidedAt: at(-20 * HOUR),
    voidReason: "Two players never showed and we played 3-a-side instead — not the same game, calling it off.",
    disputeWindowEndsAt: at(4 * HOUR),
    outcomeLabels: ["Reds", "Blues"],
    winningOutcomeLabel: null,
    contributions: [
      { id: "c210", user: DAVE, outcome: 0, amountPaise: 200000n, status: "CONFIRMED", placedAt: at(-5 * DAY), confirmedAt: at(-5 * DAY) },
      { id: "c211", user: SAM, outcome: 0, amountPaise: 250000n, status: "CONFIRMED", placedAt: at(-5 * DAY), confirmedAt: at(-4 * DAY) },
      { id: "c212", user: ARJUN, outcome: 1, amountPaise: 300000n, status: "CONFIRMED", placedAt: at(-4 * DAY), confirmedAt: at(-4 * DAY) },
      { id: "c213", user: PRIYA, outcome: 1, amountPaise: 400000n, status: "CONFIRMED", placedAt: at(-4 * DAY), confirmedAt: at(-3 * DAY) },
    ],
    disputes: [
      {
        id: "d002",
        betId: "clx0bet00012",
        raisedBy: ARJUN,
        reason:
          "We finished the game — 3-a-side is still five-a-side rules and the Blues won 6–4. Meera’s on the Reds and only called it off once we were losing. Asking for the result to stand.",
        status: "OPEN",
        raisedAgainst: "VOID",
        resolutionNote: null,
        createdAt: at(-16 * HOUR),
        resolvedAt: null,
        resolvedBy: null,
      },
    ],
    generatePayouts: false,
    canPlaceBet: false,
    canDispute: false,
    isRoomAdmin: true,
  },
};

export const BET_DETAIL: Record<string, Omit<BetDetail, "serverTime">> = Object.fromEntries(
  Object.entries(BET_SEEDS).map(([id, seed]) => [id, buildBetDetail(seed)])
);

/**
 * `?mock=empty` — a freshly published `OPEN` bet with no money in it at all. A
 * real state on day one: zero pool, `odds: null` on every outcome, `myPositions:
 * []`. Independent of whichever betId was requested, same as `listBets`'s empty
 * scenario ignoring the room slug — this is what "nothing here yet" looks like,
 * not a specific bet.
 */
export function emptyBetDetail(betId: string): Omit<BetDetail, "serverTime"> {
  return buildBetDetail({
    id: betId,
    roomSlug: "euros-2028",
    title: "Anyone hit 10k steps today?",
    description: null,
    resolutionCriteria: "Screenshot of the Health app step count at midnight IST.",
    creator: DAVE,
    status: "OPEN",
    provisional: true,
    upiId: "dave@okhdfcbank",
    upiQrUrl: null,
    rakeEnabled: false,
    rakeBps: 0,
    opensAt: at(0),
    closesAt: at(1 * DAY),
    reconcileBy: at(2 * DAY),
    eventAt: null,
    lockedAt: null,
    resolvedAt: null,
    disputeWindowEndsAt: null,
    voidedAt: null,
    voidReason: null,
    outcomeLabels: ["Yes", "No"],
    winningOutcomeLabel: null,
    contributions: [],
    disputes: [],
    generatePayouts: false,
    canPlaceBet: true,
    canDispute: false,
    isRoomAdmin: true,
  });
}

/**
 * `?mock=locking` — served CLOSED, then flips to LOCKED client-side ~1.2s later,
 * so F3's lock reveal is reviewable in a browser rather than only by commenting
 * out a line. Reuses `clx0bet00003`'s seed (it's already CLOSED, with a mix of
 * confirmed and unconfirmed money) rather than authoring a parallel fixture —
 * `lockSeed` is exactly what `POST /bets/{id}/lock` does to it.
 */
export function lockingBetDetail(betId: string, phase: "closed" | "locked"): Omit<BetDetail, "serverTime"> {
  const base = { ...BET_SEEDS["clx0bet00003"], id: betId };
  if (phase === "closed") return buildBetDetail(base);
  return buildBetDetail(lockSeed(base, at(0)));
}

/* -------------------------------------------------------------------------- */
/* Mutations — F4 (place a bet, mark sent)                                    */
/* -------------------------------------------------------------------------- */

let contribSeq = 0;

/**
 * What `POST /contributions` does: find-or-create the position, then ALWAYS append a
 * new contribution row — never mutate one (lib/contributions.ts:152). Simpler here
 * than the server's version, because a seed has no `Position`: positions are
 * *derived* by `buildBetDetail` grouping on (user, outcome). Appending a row IS the
 * merge.
 */
export function appendContribution(
  betId: string,
  user: UserRef,
  outcomeIndex: number,
  amountPaise: bigint,
): { contributionId: string } {
  const seed = BET_SEEDS[betId];
  const id = `c-mock-${(contribSeq += 1)}`;
  seed.contributions.push({
    id,
    user,
    outcome: outcomeIndex,
    amountPaise,
    status: "PENDING",
    placedAt: serverTime(),
  });
  BET_DETAIL[betId] = buildBetDetail(seed); // pool re-derives through lib/pool.ts
  syncSummary(betId);
  return { contributionId: id };
}

/** Finds a contribution across every seed, for `markContributionSent`'s guards. */
export function findMockContribution(
  contributionId: string,
): { betId: string; contribution: ContribSeed } | undefined {
  for (const seed of Object.values(BET_SEEDS)) {
    const contribution = seed.contributions.find((c) => c.id === contributionId);
    if (contribution) return { betId: seed.id, contribution };
  }
  return undefined;
}

/** PENDING → SENT. Idempotent on an already-SENT row, same as the server. */
export function markSeedContributionSent(contributionId: string): { betId: string; status: ContribStatus } {
  const found = findMockContribution(contributionId);
  if (!found) throw new Error(`No such mock contribution: ${contributionId}`);
  const { betId, contribution } = found;
  if (contribution.status === "PENDING") {
    contribution.status = "SENT";
    contribution.sentAt = serverTime();
  }
  BET_DETAIL[betId] = buildBetDetail(BET_SEEDS[betId]);
  syncSummary(betId);
  return { betId, status: contribution.status };
}

/**
 * The room list is chrome rendered on a different route than the bet screen
 * (mocks/api.ts's `roomsChanged` is the same idea, for a different listener). This
 * keeps `BETS[roomSlug]`'s summary row in lockstep with the rebuilt bet detail
 * under mutation — this file's own promise, above, that the two "stay in lockstep".
 */
function syncSummary(betId: string): void {
  const detail = BET_DETAIL[betId];
  if (!detail) return;
  const list = BETS[detail.roomSlug];
  const row = list?.find((b) => b.id === betId);
  if (!row) return;

  row.status = detail.status;
  row.poolPaise = detail.pool.totalPaise;
  row.bettorCount = detail.pool.bettorCount;
  row.myOutstandingPaise = detail.myOutstandingPaise;
  row.myStakePaise =
    detail.myPositions.length === 0
      ? null
      : detail.myPositions.reduce((sum, p) => sum + BigInt(p.totalPaise), 0n).toString();
}

/* -------------------------------------------------------------------------- */
/* Reconcile & lock — F5                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Mirrors `lib/reconcile.ts:41`'s `ROW_STATUS_ORDER` + `compareReconcileRows`
 * exactly — outstanding first (SENT, then PENDING, then CONFIRMED; VOID last),
 * then oldest first. A client component can't value-import the real one:
 * `lib/reconcile.ts:11` is `import { prisma } from "./db"`, which instantiates
 * PrismaClient at module scope, so pulling in the function (not just its type)
 * would drag Prisma into the browser bundle. Five lines, kept in lockstep.
 */
const ROW_STATUS_ORDER: Record<ContribStatus, number> = { SENT: 0, PENDING: 1, CONFIRMED: 2, VOID: 3 };

function compareMockReconcileRows(
  a: { status: ContribStatus; placedAt: string },
  b: { status: ContribStatus; placedAt: string },
): number {
  const byStatus = ROW_STATUS_ORDER[a.status] - ROW_STATUS_ORDER[b.status];
  if (byStatus !== 0) return byStatus;
  return Date.parse(a.placedAt) - Date.parse(b.placedAt);
}

/**
 * Mirrors `lib/reconcile.ts:55`'s `buildReconcileView` — every contribution,
 * grouped into positions in seed order for `isTopUp`, then server-sorted with
 * the comparator above. `GET /api/bets/{betId}/reconcile`'s exact shape.
 */
export function buildMockReconcileView(betId: string): ReconcileResponse {
  const seed = BET_SEEDS[betId];
  if (!seed) throw new Error(`No such mock bet: ${betId}`);

  const positionOrder: string[] = [];
  const grouped = new Map<string, ContribSeed[]>();
  for (const c of seed.contributions) {
    const key = `${c.user.id}:${c.outcome}`;
    if (!grouped.has(key)) {
      grouped.set(key, []);
      positionOrder.push(key);
    }
    grouped.get(key)!.push(c);
  }

  const rows: ReconcileRow[] = [];
  for (const key of positionOrder) {
    const contribs = grouped.get(key)!;
    const outcomeIndex = contribs[0].outcome;
    const outcome = { id: `${seed.id}-out-${outcomeIndex}`, label: seed.outcomeLabels[outcomeIndex] };
    contribs.forEach((c, index) => {
      rows.push({
        contributionId: c.id,
        user: c.user,
        outcome,
        amountPaise: c.amountPaise.toString(),
        status: c.status,
        placedAt: c.placedAt,
        sentAt: c.sentAt ?? null,
        confirmedAt: c.confirmedAt ?? null,
        isTopUp: index > 0,
      });
    });
  }

  rows.sort(compareMockReconcileRows);

  let committedPaise = 0n;
  let confirmedPaise = 0n;
  const outstandingBettors = new Set<string>();
  for (const key of positionOrder) {
    const contribs = grouped.get(key)!;
    let total = 0n;
    let confirmed = 0n;
    for (const c of contribs) {
      if (c.status !== "VOID") total += c.amountPaise;
      if (c.status === "CONFIRMED") confirmed += c.amountPaise;
    }
    committedPaise += total;
    confirmedPaise += confirmed;
    if (total - confirmed > 0n) outstandingBettors.add(contribs[0].user.id);
  }

  return {
    betId: seed.id,
    status: seed.status,
    reconcileBy: seed.reconcileBy,
    serverTime: serverTime(),
    totals: {
      committedPaise: committedPaise.toString(),
      confirmedPaise: confirmedPaise.toString(),
      outstandingPaise: (committedPaise - confirmedPaise).toString(),
      outstandingBettorCount: outstandingBettors.size,
    },
    rows,
  };
}

export function reconcileTotalsFor(betId: string): ReconcileTotals {
  return buildMockReconcileView(betId).totals;
}

function rebuildAndSync(betId: string): void {
  BET_DETAIL[betId] = buildBetDetail(BET_SEEDS[betId]);
  syncSummary(betId);
}

function findContributionDto(betId: string, contributionId: string): Contribution {
  const position = BET_DETAIL[betId].outcomes
    .flatMap((o) => o.positions)
    .find((p) => p.contributions.some((c) => c.id === contributionId))!;
  return position.contributions.find((c) => c.id === contributionId)!;
}

/** `PENDING | SENT → CONFIRMED`. Guarding (creator-only, IMMUTABLE, lock-past) is `mocks/api.ts`'s job. */
export function confirmMockContribution(contributionId: string): { betId: string; contribution: Contribution } {
  const found = findMockContribution(contributionId);
  if (!found) throw new Error(`No such mock contribution: ${contributionId}`);
  found.contribution.status = "CONFIRMED";
  found.contribution.confirmedAt = serverTime();
  rebuildAndSync(found.betId);
  return { betId: found.betId, contribution: findContributionDto(found.betId, contributionId) };
}

/** `PENDING | SENT → VOID`. Does not touch sibling contributions on the same position. */
export function voidMockContribution(contributionId: string): { betId: string; contribution: Contribution } {
  const found = findMockContribution(contributionId);
  if (!found) throw new Error(`No such mock contribution: ${contributionId}`);
  found.contribution.status = "VOID";
  found.contribution.voidedAt = serverTime();
  rebuildAndSync(found.betId);
  return { betId: found.betId, contribution: findContributionDto(found.betId, contributionId) };
}

/**
 * `POST /api/bets/{betId}/lock`, replayed against the current seed state.
 * Computed independently of `reconcile/lock-preview.ts`'s `buildLockPreview` —
 * both read from the same `lib/pool.ts` primitives, so the client's pre-commit
 * preview and this post-commit result agreeing is the actual test
 * (`mocks/lock-preview.test.ts`), not an assumption.
 */
export function lockMockBet(betId: string): { lockSummary: LockSummary } {
  const seed = BET_SEEDS[betId];
  const outcomeDefs: PoolOutcome[] = seed.outcomeLabels.map((label, i) => ({ id: `${seed.id}-out-${i}`, label }));
  const poolContribs: PoolContribution[] = seed.contributions.map((c) => ({
    userId: c.user.id,
    outcomeId: `${seed.id}-out-${c.outcome}`,
    amountPaise: c.amountPaise,
    status: c.status,
  }));
  const rakeBps = seed.rakeEnabled ? seed.rakeBps : 0;

  const oddsBefore = computeOdds(poolContribs, outcomeDefs, { rakeBps, includeStatuses: INDICATIVE_STATUSES });
  // FINAL_STATUSES is CONFIRMED-only, so this reads correctly whether or not
  // the about-to-void rows below have flipped in the seed yet.
  const oddsAfter = computeOdds(poolContribs, outcomeDefs, { rakeBps, includeStatuses: FINAL_STATUSES });

  // Sorted by (outcome, user) — see `reconcile/lock-preview.ts`'s matching
  // comment: this keeps the two independent computations deep-equal regardless
  // of which order either side iterates contributions in.
  const voidedContributions = seed.contributions
    .filter((c) => c.status === "PENDING" || c.status === "SENT")
    .map((c) => ({
      user: c.user,
      outcome: { id: `${seed.id}-out-${c.outcome}`, label: seed.outcomeLabels[c.outcome] },
      amountPaise: c.amountPaise.toString(),
    }))
    .sort((a, b) => a.outcome.id.localeCompare(b.outcome.id) || a.user.id.localeCompare(b.user.id));

  const oddsBeforeDto = oddsBefore.outcomes.map((o) => ({ outcomeId: o.outcomeId, odds: o.odds }));
  const oddsAfterDto = oddsAfter.outcomes.map((o) => ({ outcomeId: o.outcomeId, odds: o.odds }));

  const confirmed = poolContribs.filter((c) => c.status === "CONFIRMED");
  const distinctBettors = new Set(confirmed.map((c) => c.userId));
  const now = serverTime();

  // Every unconfirmed row voids, whether or not the bet ends up LOCKED or VOID.
  for (const c of seed.contributions) {
    if (c.status === "PENDING" || c.status === "SENT") {
      c.status = "VOID";
      c.voidedAt = now;
    }
  }

  if (confirmed.length === 0 || distinctBettors.size <= 1) {
    const voidReason = confirmed.length === 0 ? "NO_CONFIRMED_CONTRIBUTIONS" : "SINGLE_BETTOR";
    seed.status = "VOID";
    seed.provisional = false;
    seed.voidedAt = now;
    seed.voidReason =
      voidReason === "NO_CONFIRMED_CONTRIBUTIONS"
        ? "Nobody confirmed a payment — the pool never had any money in it."
        : "Only one bettor ever paid up. A pool of one isn’t a bet.";
    // Mechanical void, at lock: refunds land immediately, no dispute window —
    // matches lib/refunds.ts's voidBetAndRefund(disputeWindowEndsAt: null).
    seed.refundAll = true;
    rebuildAndSync(betId);

    return {
      lockSummary: {
        voidedContributions,
        oddsBefore: oddsBeforeDto,
        oddsAfter: oddsAfterDto,
        poolBeforePaise: oddsBefore.poolPaise.toString(),
        poolAfterPaise: oddsAfter.poolPaise.toString(),
        voided: true,
        voidReason,
      },
    };
  }

  seed.status = "LOCKED";
  seed.provisional = false;
  seed.lockedAt = now;
  rebuildAndSync(betId);

  return {
    lockSummary: {
      voidedContributions,
      oddsBefore: oddsBeforeDto,
      oddsAfter: oddsAfterDto,
      poolBeforePaise: oddsBefore.poolPaise.toString(),
      poolAfterPaise: oddsAfter.poolPaise.toString(),
    },
  };
}

/** `POST /api/bets/{betId}/resolve`. `LOCKED → RESOLVED`, provisional — opens the dispute window. */
export function resolveMockBet(betId: string, winningOutcomeId: string): void {
  const seed = BET_SEEDS[betId];
  const idx = Number(winningOutcomeId.slice(`${seed.id}-out-`.length));
  seed.winningOutcomeLabel = seed.outcomeLabels[idx];
  seed.status = "RESOLVED";
  seed.provisional = true;
  seed.resolvedAt = serverTime();
  seed.disputeWindowEndsAt = new Date(Date.now() + DISPUTE_WINDOW_MS).toISOString();
  rebuildAndSync(betId);
}

/**
 * `POST /api/bets/{betId}/payouts` on a `RESOLVED` bet. Fresh payouts start
 * `PENDING` — the creator still has to send each one — never the `CONFIRMED`
 * default the historical, already-settled fixtures use.
 */
export function generateMockPayouts(betId: string): void {
  const seed = BET_SEEDS[betId];
  const winningOutcomeId = `${seed.id}-out-${seed.outcomeLabels.indexOf(seed.winningOutcomeLabel!)}`;
  const poolContribs: PoolContribution[] = seed.contributions.map((c) => ({
    userId: c.user.id,
    outcomeId: `${seed.id}-out-${c.outcome}`,
    amountPaise: c.amountPaise,
    status: c.status,
  }));
  const result = computePayouts(poolContribs, winningOutcomeId, { rakeBps: seed.rakeEnabled ? seed.rakeBps : 0 });
  const userIds = result.kind === "PAYOUT" ? result.payouts.map((p) => p.userId) : result.refunds.map((p) => p.userId);

  seed.generatePayouts = true;
  seed.payoutStatuses = Object.fromEntries(userIds.map((id) => [id, "PENDING" as const]));

  if (result.kind === "VOID") {
    // Nobody backed the winner — routine, not exceptional (.agent/PLAN.md).
    seed.status = "VOID";
    seed.provisional = false;
    seed.voidedAt = serverTime();
    seed.voidReason = "Nobody backed the winning outcome. Everyone’s made whole, no rake.";
  }

  rebuildAndSync(betId);
}

/** `POST /api/bets/{betId}/payouts` once a pending void's window has closed clean. */
export function finalizeMockPendingVoid(betId: string): void {
  const seed = BET_SEEDS[betId];
  seed.refundAll = true;
  const confirmedUserIds = [...new Set(seed.contributions.filter((c) => c.status === "CONFIRMED").map((c) => c.user.id))];
  seed.payoutStatuses = Object.fromEntries(confirmedUserIds.map((id) => [id, "PENDING" as const]));
  rebuildAndSync(betId);
}

/**
 * `POST /api/bets/{betId}/void`. Creator judgment call — provisional, mirroring
 * resolve → payouts: a fresh 24h window, and (per `docs/API.md`) no refund rows
 * yet. Those land only once `finalizeMockPendingVoid` runs after the window closes.
 */
export function voidMockBet(betId: string, reason: string): void {
  const seed = BET_SEEDS[betId];
  seed.status = "VOID";
  seed.provisional = false;
  seed.voidedAt = serverTime();
  seed.voidReason = reason;
  seed.disputeWindowEndsAt = new Date(Date.now() + DISPUTE_WINDOW_MS).toISOString();
  rebuildAndSync(betId);
}

function findMockPayout(payoutId: string): { betId: string; userId: string } | undefined {
  for (const seed of Object.values(BET_SEEDS)) {
    const prefix = `${seed.id}-payout-`;
    if (payoutId.startsWith(prefix)) return { betId: seed.id, userId: payoutId.slice(prefix.length) };
  }
  return undefined;
}

/** `POST /api/payouts/{id}/sent`. `PENDING → SENT`. Idempotent on an already-SENT row. */
export function markMockPayoutSent(payoutId: string): { betId: string; payout: Payout } {
  const found = findMockPayout(payoutId);
  if (!found) throw new Error(`No such mock payout: ${payoutId}`);
  const seed = BET_SEEDS[found.betId];
  const current = seed.payoutStatuses?.[found.userId] ?? "CONFIRMED";
  if (current === "PENDING") {
    seed.payoutStatuses = { ...seed.payoutStatuses, [found.userId]: "SENT" };
    rebuildAndSync(found.betId);
  }
  const payout = BET_DETAIL[found.betId].payouts.find((p) => p.id === payoutId)!;
  return { betId: found.betId, payout };
}

/**
 * `POST /api/payouts/{id}/confirm`. `SENT → CONFIRMED`, the payee's own claim.
 * When every payout on the bet is now `CONFIRMED`, the bet settles.
 */
export function confirmMockPayout(payoutId: string): { betId: string; payout: Payout } {
  const found = findMockPayout(payoutId);
  if (!found) throw new Error(`No such mock payout: ${payoutId}`);
  const seed = BET_SEEDS[found.betId];
  const current = seed.payoutStatuses?.[found.userId] ?? "CONFIRMED";
  if (current === "SENT") {
    seed.payoutStatuses = { ...seed.payoutStatuses, [found.userId]: "CONFIRMED" };
    rebuildAndSync(found.betId);
    const allConfirmed = BET_DETAIL[found.betId].payouts.every((p) => p.status === "CONFIRMED");
    if (allConfirmed && seed.status !== "VOID") {
      seed.status = "SETTLED";
      rebuildAndSync(found.betId);
    }
  }
  const payout = BET_DETAIL[found.betId].payouts.find((p) => p.id === payoutId)!;
  return { betId: found.betId, payout };
}

/* -------------------------------------------------------------------------- */
/* Disputes — F6                                                              */
/* -------------------------------------------------------------------------- */

let disputeSeq = 0;

/** Finds a dispute across every seed, for the resolve guards. */
export function findMockDispute(
  disputeId: string,
): { seed: BetSeed; dispute: Dispute } | undefined {
  for (const seed of Object.values(BET_SEEDS)) {
    const dispute = seed.disputes.find((d) => d.id === disputeId);
    if (dispute) return { seed, dispute };
  }
  return undefined;
}

/**
 * `POST /api/bets/{betId}/disputes`. Freezes the bet → DISPUTED and records
 * `raisedAgainst` from the PRE-freeze status (docs/API.md: recorded, not derived,
 * because the freeze destroys the evidence of what was frozen). Guarding — empty
 * reason, already-open, wrong state — is `mocks/api.ts`'s job.
 */
export function raiseMockDispute(betId: string, reason: string, raisedBy: UserRef): { dispute: Dispute } {
  const seed = BET_SEEDS[betId];
  const raisedAgainst: Dispute["raisedAgainst"] = seed.status === "VOID" ? "VOID" : "RESOLVED";
  const dispute: Dispute = {
    id: `d-mock-${(disputeSeq += 1)}`,
    betId,
    raisedBy,
    reason,
    status: "OPEN",
    raisedAgainst,
    resolutionNote: null,
    createdAt: serverTime(),
    resolvedAt: null,
    resolvedBy: null,
  };
  seed.disputes = [dispute, ...seed.disputes];
  seed.status = "DISPUTED";
  rebuildAndSync(betId);

  const room = ROOM_DETAIL[seed.roomSlug];
  if (room && room.role === "ADMIN") room.openDisputeCount += 1;

  return { dispute };
}

/**
 * `POST /api/disputes/{id}/resolve`. Applies the four-cell polarity table from
 * docs/API.md — the end state depends on `raisedAgainst` × `decision`. A REJECTED
 * dispute expires the window for good (past `disputeWindowEndsAt`), so a second
 * dispute can't re-freeze it. Guarding (creator-barred, already-resolved) is
 * `mocks/api.ts`'s job. `resolvedBy` is the acting admin.
 */
export function resolveMockDispute(
  disputeId: string,
  decision: Dispute["status"] & ("UPHELD" | "REJECTED"),
  note: string,
  resolvedBy: UserRef,
): { dispute: Dispute } {
  const found = findMockDispute(disputeId)!;
  const { seed, dispute } = found;
  const now = serverTime();
  const past = new Date(Date.now() - 1000).toISOString();

  dispute.status = decision;
  dispute.resolutionNote = note;
  dispute.resolvedBy = resolvedBy;
  dispute.resolvedAt = now;

  const refundNow = () => {
    seed.status = "VOID";
    seed.provisional = false;
    seed.voidedAt = now;
    seed.disputeWindowEndsAt = past;
    seed.refundAll = true;
    seed.generatePayouts = false;
  };

  if (dispute.raisedAgainst === "RESOLVED") {
    if (decision === "UPHELD") {
      // Result thrown out — everyone refunded now, no rake.
      seed.voidReason = "Dispute upheld — the result was thrown out. Everyone’s refunded, no rake.";
      refundNow();
    } else {
      // Result stands; window closes for good so it can't be re-frozen.
      seed.status = "RESOLVED";
      seed.disputeWindowEndsAt = past;
    }
  } else {
    if (decision === "UPHELD") {
      // The void is reversed — the result stands, nobody refunded.
      seed.status = "RESOLVED";
      seed.voidedAt = null;
      seed.voidReason = null;
      seed.disputeWindowEndsAt = past;
    } else {
      // The call-off stands — everyone refunded now.
      refundNow();
    }
  }

  rebuildAndSync(seed.id);

  const room = ROOM_DETAIL[seed.roomSlug];
  if (room && room.role === "ADMIN" && room.openDisputeCount > 0) room.openDisputeCount -= 1;

  return { dispute };
}

/** `POST /api/bets/{betId}/reopen`. `CLOSED → OPEN`, only before lock. */
export function reopenMockBet(betId: string, newClosesAt?: string): void {
  const seed = BET_SEEDS[betId];
  seed.status = "OPEN";
  if (newClosesAt) seed.closesAt = newClosesAt;
  rebuildAndSync(betId);
}

/** `POST /api/bets/{betId}/close`. `OPEN → CLOSED`, the creator's own "stop, now" button. */
export function closeMockBet(betId: string): void {
  const seed = BET_SEEDS[betId];
  seed.status = "CLOSED";
  seed.closesAt = serverTime();
  rebuildAndSync(betId);
}

/* -------------------------------------------------------------------------- */
/* Leaderboard & reputation — F6 (B8's contract)                              */
/* -------------------------------------------------------------------------- */

/**
 * The leaderboard, per room. Computed from SETTLED bets only (docs/API.md) — the
 * numbers here stand in for what B8 will aggregate off the payout rows. `netPaise`
 * is signed (`returnedPaise - stakedPaise`); `winRatePct` is a display string, never
 * a float to recompute. `biggestWin` / `worstCall` point at real fixture bet ids so
 * the callout links land on a real screen.
 */
export const LEADERBOARD: Record<string, LeaderboardResponse> = {
  "euros-2028": {
    rows: [
      {
        rank: 1,
        user: SAM,
        netPaise: "1240000",
        stakedPaise: "5000000",
        returnedPaise: "6240000",
        betsPlaced: 14,
        betsWon: 9,
        winRatePct: "64.3",
        biggestWinPaise: "800000",
        biggestWin: { betId: "clx0bet00006", title: "Opening weekend clean sheets" },
        worstCallPaise: "-450000",
        worstCall: { betId: "clx0bet00004", title: "Top scorer by January" },
      },
      {
        rank: 2,
        user: ROHIT,
        netPaise: "600000",
        stakedPaise: "4000000",
        returnedPaise: "4600000",
        betsPlaced: 11,
        betsWon: 6,
        winRatePct: "54.5",
        biggestWinPaise: "700000",
        biggestWin: { betId: "clx0bet00005", title: "Does Arjun finish the marathon under 4h?" },
        worstCallPaise: "-300000",
        worstCall: { betId: "clx0bet00002", title: "Will Dave text his ex before Christmas?" },
      },
      {
        // Dave — mid-table, and the caller, so his row is the highlighted one.
        rank: 3,
        user: DAVE,
        netPaise: "150000",
        stakedPaise: "3000000",
        returnedPaise: "3150000",
        betsPlaced: 14,
        betsWon: 7,
        winRatePct: "50.0",
        biggestWinPaise: "500000",
        biggestWin: { betId: "clx0bet00006", title: "Opening weekend clean sheets" },
        worstCallPaise: "-400000",
        worstCall: { betId: "clx0bet00004", title: "Top scorer by January" },
      },
      {
        rank: 4,
        user: PRIYA,
        netPaise: "-100000",
        stakedPaise: "2500000",
        returnedPaise: "2400000",
        betsPlaced: 10,
        betsWon: 4,
        winRatePct: "40.0",
        biggestWinPaise: "350000",
        biggestWin: { betId: "clx0bet00002", title: "Will Dave text his ex before Christmas?" },
        worstCallPaise: "-600000",
        worstCall: { betId: "clx0bet00005", title: "Does Arjun finish the marathon under 4h?" },
      },
      {
        // Never won a settled bet — biggestWin is null, and the callout has to
        // handle a member with nothing to boast about.
        rank: 5,
        user: MEERA,
        netPaise: "-300000",
        stakedPaise: "600000",
        returnedPaise: "300000",
        betsPlaced: 3,
        betsWon: 0,
        winRatePct: "0.0",
        biggestWinPaise: "0",
        biggestWin: null,
        worstCallPaise: "-300000",
        worstCall: { betId: "clx0bet00007", title: "Friendly vs Spain — result" },
      },
      {
        // The brutal one at the bottom, and the room's single worst call.
        rank: 6,
        user: ARJUN,
        netPaise: "-3300000",
        stakedPaise: "4500000",
        returnedPaise: "1200000",
        betsPlaced: 12,
        betsWon: 2,
        winRatePct: "16.7",
        biggestWinPaise: "200000",
        biggestWin: { betId: "clx0bet00002", title: "Will Dave text his ex before Christmas?" },
        worstCallPaise: "-1500000",
        worstCall: { betId: "clx0bet00005", title: "Does Arjun finish the marathon under 4h?" },
      },
    ],
    generatedAt: at(-5 * MINUTE),
  },
  // Nothing has settled here yet — the empty leaderboard, reachable by clicking.
  random: { rows: [], generatedAt: at(-1 * MINUTE) },
  office: { rows: [], generatedAt: at(-1 * MINUTE) },
};

/**
 * Creator reputation, per user. Load-bearing, not decoration (docs/API.md): the
 * warning variants — a slow payer, someone with money still owed, disputes upheld
 * against them — are exactly what someone deciding whether to bet into a pool needs
 * to see next to the creator's name. `avgPayoutLabel` is pre-humanised so every
 * surface says it the same way.
 */
export const REPUTATION: Record<string, ReputationResponse> = {
  // Dave — spotless. 14/14, pays out fast.
  [DAVE.id]: {
    user: DAVE,
    betsCreated: 14,
    betsSettled: 14,
    settledPct: "100.0",
    avgPayoutHours: "51.4",
    avgPayoutLabel: "about 2 days",
    disputesAgainst: 1,
    disputesUpheld: 0,
    outstandingPayoutCount: 0,
  },
  // Sam — settles, but slowly. The ember "pays out in about a week" variant.
  [SAM.id]: {
    user: SAM,
    betsCreated: 9,
    betsSettled: 8,
    settledPct: "88.9",
    avgPayoutHours: "162.4",
    avgPayoutLabel: "about a week",
    disputesAgainst: 2,
    disputesUpheld: 0,
    outstandingPayoutCount: 0,
  },
  // Priya — settles fine, but has a payout still owed right now. The ember-only
  // variant (money held, nothing upheld against her).
  [PRIYA.id]: {
    user: PRIYA,
    betsCreated: 7,
    betsSettled: 6,
    settledPct: "85.7",
    avgPayoutHours: "44.0",
    avgPayoutLabel: "about 2 days",
    disputesAgainst: 0,
    disputesUpheld: 0,
    outstandingPayoutCount: 1,
  },
  // Meera — the full warning: money still owed and a dispute upheld against her.
  [MEERA.id]: {
    user: MEERA,
    betsCreated: 6,
    betsSettled: 3,
    settledPct: "50.0",
    avgPayoutHours: "205.0",
    avgPayoutLabel: "over a week",
    disputesAgainst: 3,
    disputesUpheld: 1,
    outstandingPayoutCount: 2,
  },
};

/** A neutral default for a creator with no track record yet — a new room member. */
export function defaultReputation(user: UserRef): ReputationResponse {
  return {
    user,
    betsCreated: 0,
    betsSettled: 0,
    settledPct: "0.0",
    avgPayoutHours: "0.0",
    avgPayoutLabel: "no history yet",
    disputesAgainst: 0,
    disputesUpheld: 0,
    outstandingPayoutCount: 0,
  };
}

/** Every seeded user, so reputation lookups can resolve a UserRef by id. */
export const ALL_USERS: UserRef[] = [
  DAVE, SAM, PRIYA, ARJUN, MEERA, ROHIT, ISHAAN, DIVYA, KARTHIK, AYESHA, WEI,
  FARAH, NIKHIL, ZOYA, TANMAY, LEELA, OMAR, SIMRAN, ADITYA, NOOR,
];

/** `POST /api/bets/{betId}/publish`. `DRAFT → OPEN`. Puts the bet in its room's list. */
export function publishMockBet(betId: string): void {
  const seed = BET_SEEDS[betId];
  seed.status = "OPEN";
  rebuildAndSync(betId);

  const list = BETS[seed.roomSlug];
  const detail = BET_DETAIL[betId];
  if (list && !list.some((b) => b.id === betId)) {
    list.unshift({
      id: seed.id,
      roomSlug: seed.roomSlug,
      title: seed.title,
      status: "OPEN",
      creator: seed.creator,
      outcomeCount: seed.outcomeLabels.length,
      bettorCount: detail.pool.bettorCount,
      poolPaise: detail.pool.totalPaise,
      provisional: true,
      opensAt: seed.opensAt,
      closesAt: seed.closesAt,
      reconcileBy: seed.reconcileBy,
      eventAt: seed.eventAt,
      myOutstandingPaise: detail.myOutstandingPaise,
      myStakePaise: null,
    });
  }
}
