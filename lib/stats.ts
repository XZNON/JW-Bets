/**
 * Leaderboard, personal history, and creator reputation — docs/API.md
 * "Leaderboard & history — B8". Route handlers under app/api/rooms/{slug}/
 * {leaderboard,history} and .../members/{userId}/reputation stay thin and call
 * into here.
 *
 * The shape of this file mirrors lib/pool.ts and lib/reconcile.ts: a PURE
 * aggregation core (no Prisma, no clock) that unit-tests against plain fact rows,
 * plus thin Prisma fetchers below it that turn real rows into those facts. The
 * invariant that only SETTLED money counts lives in the pure core — a VOID,
 * DISPUTED, or RESOLVED-not-yet-settled bet fed in by mistake still contributes
 * nothing — so a bug in a fetcher's `where` clause can't silently leak provisional
 * or refunded money into someone's P&L.
 *
 * Everything is BigInt paise until the DTO serializers at the bottom stringify it.
 * A rupee value never touches JS `number` — the only `Number`s here are counts
 * (bets placed/won) and the humanised hours label, neither of which is money.
 */

import { prisma } from "./db";
import type { BetStatus } from "./lifecycle";

/** DB-agnostic mirrors of Prisma's enums, same reason lib/pool.ts defines its own. */
export type PayoutKind = "WIN" | "REFUND";
export type PayoutStatus = "PENDING" | "SENT" | "CONFIRMED";

/* -------------------------------------------------------------------------- */
/* The fact rows the pure core consumes                                       */
/* -------------------------------------------------------------------------- */

export interface BetFactPosition {
  userId: string;
  outcomeId: string;
  outcomeLabel: string;
  /** Sum of CONFIRMED contributions only. Positions with zero confirmed are dropped upstream. */
  stakePaise: bigint;
}

export interface BetFactPayout {
  userId: string;
  amountPaise: bigint;
  kind: PayoutKind;
  status: PayoutStatus;
  confirmedAt: Date | null;
}

/**
 * One bet, flattened to exactly what the three aggregations need. Built by the
 * fetchers below (or by a test). `status` is the STORED status — the pure core
 * filters to SETTLED itself rather than trusting the caller to have done so.
 */
export interface BetFacts {
  betId: string;
  title: string;
  status: BetStatus;
  creatorId: string;
  resolvedAt: Date | null;
  winningOutcomeId: string | null;
  positions: BetFactPosition[];
  payouts: BetFactPayout[];
}

export interface MemberRef {
  id: string;
  name: string | null;
  image: string | null;
}

/* -------------------------------------------------------------------------- */
/* Small shared helpers                                                       */
/* -------------------------------------------------------------------------- */

/**
 * A display percentage string, 1 decimal, from integer counts. Counts aren't
 * money, so `Number` is safe here (never on paise). A zero denominator reads
 * "0.0", not NaN — nobody has bet, so nothing was won.
 */
export function formatPct(numerator: number, denominator: number): string {
  if (denominator <= 0) return "0.0";
  return ((numerator / denominator) * 100).toFixed(1);
}

/** SETTLED bets only. VOID/DISPUTED/RESOLVED contribute nothing — this is the invariant. */
function settledOnly(bets: BetFacts[]): BetFacts[] {
  return bets.filter((b) => b.status === "SETTLED");
}

/** The moment a bet's money actually moved: the last payout confirmation. No stored column. */
function settledAtOf(bet: BetFacts): Date | null {
  let latest: Date | null = null;
  for (const p of bet.payouts) {
    if (p.confirmedAt && (latest === null || p.confirmedAt.getTime() > latest.getTime())) {
      latest = p.confirmedAt;
    }
  }
  return latest;
}

/* -------------------------------------------------------------------------- */
/* Leaderboard                                                                */
/* -------------------------------------------------------------------------- */

export interface LeaderboardRow {
  rank: number;
  user: MemberRef;
  netPaise: bigint;
  stakedPaise: bigint;
  returnedPaise: bigint;
  betsPlaced: number;
  betsWon: number;
  winRatePct: string;
  biggestWinPaise: bigint | null;
  biggestWin: { betId: string; title: string } | null;
  worstCallPaise: bigint | null;
  worstCall: { betId: string; title: string } | null;
}

interface Acc {
  stakedPaise: bigint;
  returnedPaise: bigint;
  betsPlaced: number;
  betsWon: number;
  biggestWinPaise: bigint | null;
  biggestWin: { betId: string; title: string } | null;
  worstCallPaise: bigint | null;
  worstCall: { betId: string; title: string } | null;
}

/**
 * Per-user P&L over SETTLED bets only. `netPaise = returnedPaise - stakedPaise`,
 * and it ties EXACTLY to the payout rows fed in — it's the number people screenshot.
 *
 * Every room member appears, zeros if they never bet, so a 20-person board reads as
 * complete. Sort: net desc, then lower staked first (same profit on less money is the
 * sharper call), then userId for a deterministic order.
 */
export function computeLeaderboard(bets: BetFacts[], members: MemberRef[]): LeaderboardRow[] {
  const settled = settledOnly(bets);

  const accs = new Map<string, Acc>();
  for (const m of members) {
    accs.set(m.id, {
      stakedPaise: 0n,
      returnedPaise: 0n,
      betsPlaced: 0,
      betsWon: 0,
      biggestWinPaise: null,
      biggestWin: null,
      worstCallPaise: null,
      worstCall: null,
    });
  }

  for (const bet of settled) {
    // Fold this bet down to one (staked, returned) pair per user, so a hedger holding
    // two positions is a single P&L line for the bet, not two.
    const perUser = new Map<string, { staked: bigint; returned: bigint }>();
    const bump = (userId: string) => {
      let e = perUser.get(userId);
      if (!e) {
        e = { staked: 0n, returned: 0n };
        perUser.set(userId, e);
      }
      return e;
    };
    for (const pos of bet.positions) bump(pos.userId).staked += pos.stakePaise;
    for (const p of bet.payouts) bump(p.userId).returned += p.amountPaise;

    for (const [userId, { staked, returned }] of perUser) {
      const acc = accs.get(userId);
      if (!acc) continue; // a non-member in the data — defensive; shouldn't happen.

      acc.stakedPaise += staked;
      acc.returnedPaise += returned;

      // A bettor fully voided at lock has zero confirmed stake and did not place a bet.
      if (staked > 0n) {
        acc.betsPlaced += 1;
        if (returned > 0n) acc.betsWon += 1;
      }

      const net = returned - staked;
      const ref = { betId: bet.betId, title: bet.title };
      if (net > 0n && (acc.biggestWinPaise === null || net > acc.biggestWinPaise)) {
        acc.biggestWinPaise = net;
        acc.biggestWin = ref;
      }
      if (net < 0n && (acc.worstCallPaise === null || net < acc.worstCallPaise)) {
        acc.worstCallPaise = net;
        acc.worstCall = ref;
      }
    }
  }

  const rows = members.map((m): Omit<LeaderboardRow, "rank"> => {
    const acc = accs.get(m.id)!;
    return {
      user: m,
      netPaise: acc.returnedPaise - acc.stakedPaise,
      stakedPaise: acc.stakedPaise,
      returnedPaise: acc.returnedPaise,
      betsPlaced: acc.betsPlaced,
      betsWon: acc.betsWon,
      winRatePct: formatPct(acc.betsWon, acc.betsPlaced),
      biggestWinPaise: acc.biggestWinPaise,
      biggestWin: acc.biggestWin,
      worstCallPaise: acc.worstCallPaise,
      worstCall: acc.worstCall,
    };
  });

  rows.sort((a, b) => {
    if (a.netPaise !== b.netPaise) return a.netPaise > b.netPaise ? -1 : 1;
    if (a.stakedPaise !== b.stakedPaise) return a.stakedPaise > b.stakedPaise ? 1 : -1;
    return a.user.id < b.user.id ? -1 : a.user.id > b.user.id ? 1 : 0;
  });

  return rows.map((r, i) => ({ rank: i + 1, ...r }));
}

/* -------------------------------------------------------------------------- */
/* Personal history                                                           */
/* -------------------------------------------------------------------------- */

export interface HistoryEntry {
  bet: { id: string; title: string; status: BetStatus };
  outcome: { id: string; label: string };
  stakedPaise: bigint;
  returnedPaise: bigint;
  netPaise: bigint;
  won: boolean;
  settledAt: Date | null;
}

/**
 * One entry per position the user held on a SETTLED bet, in the order the bets are
 * fed in (the fetcher orders them resolvedAt desc). A hedger who backed both sides
 * gets one entry per side: the winning side carries the whole payout (a WIN payout
 * derives entirely from the winning-side stake), the losing side returns nothing.
 */
export function computeHistory(bets: BetFacts[], userId: string): HistoryEntry[] {
  const entries: HistoryEntry[] = [];

  for (const bet of settledOnly(bets)) {
    const settledAt = settledAtOf(bet);
    const userPayout = bet.payouts
      .filter((p) => p.userId === userId)
      .reduce((sum, p) => sum + p.amountPaise, 0n);

    for (const pos of bet.positions) {
      if (pos.userId !== userId) continue;
      const won = bet.winningOutcomeId !== null && pos.outcomeId === bet.winningOutcomeId;
      const returned = won ? userPayout : 0n;
      entries.push({
        bet: { id: bet.betId, title: bet.title, status: bet.status },
        outcome: { id: pos.outcomeId, label: pos.outcomeLabel },
        stakedPaise: pos.stakePaise,
        returnedPaise: returned,
        netPaise: returned - pos.stakePaise,
        won,
        settledAt,
      });
    }
  }

  return entries;
}

/* -------------------------------------------------------------------------- */
/* Creator reputation                                                         */
/* -------------------------------------------------------------------------- */

export interface DisputeCounts {
  against: number;
  upheld: number;
}

export interface ReputationStats {
  betsCreated: number;
  betsSettled: number;
  settledPct: string;
  avgPayoutHours: string | null;
  avgPayoutLabel: string | null;
  disputesAgainst: number;
  disputesUpheld: number;
  outstandingPayoutCount: number;
}

const MS_PER_HOUR = 60 * 60 * 1000;

/**
 * Humanise an average payout latency into one phrase, in one place, so every surface
 * says it identically. Buckets: under an hour, N hours (< a day), else N days.
 */
export function humanizeHours(hours: number): string {
  if (hours < 1) return "under an hour";
  if (hours < 24) {
    const n = Math.round(hours);
    return `about ${n} ${n === 1 ? "hour" : "hours"}`;
  }
  const days = Math.round(hours / 24);
  return `about ${days} ${days === 1 ? "day" : "days"}`;
}

/**
 * The one enforcement mechanism the app actually has (docs/API.md): it can't make a
 * creator pay, only record whether they did. `createdBets` are the creator's bets with
 * stored status != DRAFT (an unpublished draft is no promise to anyone); DRAFTs are
 * filtered here so a fetcher can't accidentally count them.
 *
 * `avgPayoutHours` is the mean, over SETTLED bets, of last-payout-confirmed minus
 * resolvedAt. Both it and its label are null until something has actually settled.
 * `outstandingPayoutCount` is money owed right now — payout rows not yet CONFIRMED.
 */
export function computeReputation(
  createdBets: BetFacts[],
  disputes: DisputeCounts,
  outstandingPayoutCount: number,
): ReputationStats {
  const created = createdBets.filter((b) => b.status !== "DRAFT");
  const settled = created.filter((b) => b.status === "SETTLED");

  let avgPayoutHours: string | null = null;
  let avgPayoutLabel: string | null = null;
  if (settled.length > 0) {
    let totalHours = 0;
    let counted = 0;
    for (const bet of settled) {
      const settledAt = settledAtOf(bet);
      if (!settledAt || !bet.resolvedAt) continue; // a SETTLED bet has both; defensive.
      totalHours += (settledAt.getTime() - bet.resolvedAt.getTime()) / MS_PER_HOUR;
      counted += 1;
    }
    if (counted > 0) {
      const mean = totalHours / counted;
      avgPayoutHours = mean.toFixed(1);
      avgPayoutLabel = humanizeHours(mean);
    }
  }

  return {
    betsCreated: created.length,
    betsSettled: settled.length,
    settledPct: formatPct(settled.length, created.length),
    avgPayoutHours,
    avgPayoutLabel,
    disputesAgainst: disputes.against,
    disputesUpheld: disputes.upheld,
    outstandingPayoutCount,
  };
}

/* -------------------------------------------------------------------------- */
/* DTO serializers — the JSON layer never sees a BigInt                       */
/* -------------------------------------------------------------------------- */

export function toLeaderboardRowDto(row: LeaderboardRow) {
  return {
    rank: row.rank,
    user: row.user,
    netPaise: row.netPaise.toString(),
    stakedPaise: row.stakedPaise.toString(),
    returnedPaise: row.returnedPaise.toString(),
    betsPlaced: row.betsPlaced,
    betsWon: row.betsWon,
    winRatePct: row.winRatePct,
    biggestWinPaise: row.biggestWinPaise?.toString() ?? null,
    biggestWin: row.biggestWin,
    worstCallPaise: row.worstCallPaise?.toString() ?? null,
    worstCall: row.worstCall,
  };
}

export function toHistoryEntryDto(entry: HistoryEntry) {
  return {
    bet: entry.bet,
    outcome: entry.outcome,
    stakedPaise: entry.stakedPaise.toString(),
    returnedPaise: entry.returnedPaise.toString(),
    netPaise: entry.netPaise.toString(),
    won: entry.won,
    settledAt: entry.settledAt?.toISOString() ?? null,
  };
}

/* -------------------------------------------------------------------------- */
/* Fetchers — turn real Prisma rows into BetFacts                             */
/* -------------------------------------------------------------------------- */

/** The include shape shared by the fetchers, so mapping to BetFacts is written once. */
const betFactsInclude = {
  positions: {
    include: {
      outcome: { select: { label: true } },
      contributions: { select: { amountPaise: true, status: true } },
    },
  },
  payouts: { select: { userId: true, amountPaise: true, kind: true, status: true, confirmedAt: true } },
} as const;

type BetFactsRow = {
  id: string;
  title: string;
  status: BetStatus;
  creatorId: string;
  resolvedAt: Date | null;
  winningOutcomeId: string | null;
  positions: {
    userId: string;
    outcomeId: string;
    outcome: { label: string };
    contributions: { amountPaise: bigint; status: string }[];
  }[];
  payouts: { userId: string; amountPaise: bigint; kind: PayoutKind; status: PayoutStatus; confirmedAt: Date | null }[];
};

function toBetFacts(bet: BetFactsRow): BetFacts {
  const positions: BetFactPosition[] = [];
  for (const pos of bet.positions) {
    const stakePaise = pos.contributions
      .filter((c) => c.status === "CONFIRMED")
      .reduce((sum, c) => sum + c.amountPaise, 0n);
    // A position with no confirmed money is someone who never paid — not a placed bet.
    if (stakePaise > 0n) {
      positions.push({ userId: pos.userId, outcomeId: pos.outcomeId, outcomeLabel: pos.outcome.label, stakePaise });
    }
  }
  return {
    betId: bet.id,
    title: bet.title,
    status: bet.status,
    creatorId: bet.creatorId,
    resolvedAt: bet.resolvedAt,
    winningOutcomeId: bet.winningOutcomeId,
    positions,
    payouts: bet.payouts,
  };
}

/** Every SETTLED bet in the room, as facts. Powers the leaderboard. */
export async function getSettledBetFacts(roomId: string): Promise<BetFacts[]> {
  const bets = await prisma.bet.findMany({
    where: { roomId, status: "SETTLED" },
    include: betFactsInclude,
    orderBy: [{ resolvedAt: "desc" }, { id: "desc" }],
  });
  return (bets as unknown as BetFactsRow[]).map(toBetFacts);
}

export interface HistoryPage {
  bets: BetFacts[];
  nextCursor: string | null;
}

/**
 * A page of the given user's SETTLED bets, newest first, cursor-paginated on bet id.
 * Only bets the user actually holds a position in are fetched — the pure core then
 * emits an entry per position.
 */
export async function getUserSettledBetFactsPage(
  roomId: string,
  userId: string,
  limit: number,
  cursor: string | null,
): Promise<HistoryPage> {
  const bets = await prisma.bet.findMany({
    where: { roomId, status: "SETTLED", positions: { some: { userId } } },
    include: betFactsInclude,
    orderBy: [{ resolvedAt: "desc" }, { id: "desc" }],
    take: limit + 1, // one extra row tells us whether another page exists.
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });

  const hasMore = bets.length > limit;
  const page = hasMore ? bets.slice(0, limit) : bets;
  const nextCursor = hasMore ? page[page.length - 1].id : null;

  return { bets: (page as unknown as BetFactsRow[]).map(toBetFacts), nextCursor };
}

/** The creator's non-DRAFT bets in the room, as facts. Powers reputation. */
export async function getCreatorBetFacts(roomId: string, userId: string): Promise<BetFacts[]> {
  const bets = await prisma.bet.findMany({
    where: { roomId, creatorId: userId, status: { not: "DRAFT" } },
    include: betFactsInclude,
    orderBy: [{ resolvedAt: "desc" }, { id: "desc" }],
  });
  return (bets as unknown as BetFactsRow[]).map(toBetFacts);
}

/** Dispute tallies against a creator's bets, and the count of payouts they still owe. */
export async function getCreatorReputationCounts(
  roomId: string,
  userId: string,
): Promise<{ disputes: DisputeCounts; outstandingPayoutCount: number }> {
  const [against, upheld, outstandingPayoutCount] = await Promise.all([
    prisma.dispute.count({ where: { bet: { roomId, creatorId: userId } } }),
    prisma.dispute.count({ where: { status: "UPHELD", bet: { roomId, creatorId: userId } } }),
    prisma.payout.count({ where: { status: { not: "CONFIRMED" }, bet: { roomId, creatorId: userId } } }),
  ]);
  return { disputes: { against, upheld }, outstandingPayoutCount };
}
