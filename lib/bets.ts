/**
 * Bet CRUD: input validation and the DTO assembly for docs/API.md's "Bets — B4"
 * section. Route handlers under app/api/bets and app/api/rooms/[slug]/bets stay
 * thin and call into here; this is where the shape of a bet response and the
 * rules for creating/editing one actually live.
 *
 * lib/lifecycle.ts (status, transitions) and lib/pool.ts (odds, pool totals) are
 * both pure and DB-agnostic by design — this module is the seam that feeds them
 * real Prisma rows and turns their output into the wire shapes in docs/API.md.
 */

import { prisma } from "./db";
import { ApiError } from "./errors";
import {
  canPlaceContribution,
  effectiveStatus,
  PRE_SETTLED_STATUSES,
  TERMINAL_STATUSES,
  type BetStatus,
  type LifecycleBet,
} from "./lifecycle";
import {
  computeOdds,
  INDICATIVE_STATUSES,
  FINAL_STATUSES,
  type ContributionStatus,
  type PoolContribution,
} from "./pool";

/* -------------------------------------------------------------------------- */
/* Input parsing + validation                                                 */
/* -------------------------------------------------------------------------- */

function hasOwn(body: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key);
}

function fail(message: string, fields: Record<string, string>): never {
  throw new ApiError("VALIDATION_FAILED", message, { fields });
}

function parseRequiredString(raw: unknown, field: string, message: string, maxLength = 2000): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) fail(message, { [field]: "Required." });
  if (value.length > maxLength) {
    fail(`${field} is too long.`, { [field]: `Must be ${maxLength} characters or fewer.` });
  }
  return value;
}

function parseOptionalString(raw: unknown, field: string, maxLength = 2000): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") fail(`${field} must be text.`, { [field]: "Must be text." });
  const value = raw.trim();
  if (value.length > maxLength) {
    fail(`${field} is too long.`, { [field]: `Must be ${maxLength} characters or fewer.` });
  }
  return value || null;
}

function parseDate(raw: unknown, field: string): Date {
  if (typeof raw !== "string" || !raw) {
    fail(`${field} is required.`, { [field]: "Required." });
  }
  const date = new Date(raw as string);
  if (Number.isNaN(date.getTime())) {
    fail(`${field} must be a valid timestamp.`, { [field]: "Not a valid ISO-8601 timestamp." });
  }
  return date;
}

function parseOptionalDate(raw: unknown, field: string): Date | null {
  if (raw === undefined || raw === null) return null;
  return parseDate(raw, field);
}

export interface RakeInput {
  rakeEnabled: boolean;
  rakeBps: number;
}

function parseRake(rawEnabled: unknown, rawBps: unknown): RakeInput {
  const rakeEnabled = rawEnabled === undefined ? false : rawEnabled;
  if (typeof rakeEnabled !== "boolean") {
    fail("rakeEnabled must be true or false.", { rakeEnabled: "Must be a boolean." });
  }
  const rakeBps = rawBps === undefined ? 0 : rawBps;
  if (typeof rakeBps !== "number" || !Number.isInteger(rakeBps)) {
    fail("rakeBps must be a whole number.", { rakeBps: "Must be an integer." });
  }
  if (!rakeEnabled && rakeBps !== 0) {
    fail("rakeBps must be 0 when rake is off.", { rakeBps: "Must be 0 unless rakeEnabled is true." });
  }
  if (rakeEnabled && (rakeBps < 1 || rakeBps > 10000)) {
    fail("rakeBps must be between 1 and 10000 when rake is on.", {
      rakeBps: "Must be between 1 and 10000.",
    });
  }
  return { rakeEnabled, rakeBps };
}

export interface NormalizedBetFields {
  title: string;
  description: string | null;
  resolutionCriteria: string;
  upiId: string | null;
  upiQrUrl: string | null;
  rakeEnabled: boolean;
  rakeBps: number;
  opensAt: Date;
  closesAt: Date;
  reconcileBy: Date;
  eventAt: Date | null;
}

/**
 * `opensAt < closesAt <= reconcileBy`, and `eventAt` (if given) isn't before
 * `closesAt`. See .agent/PLAN.md's "Bets — B4" acceptance criterion — this must
 * reject a bad ordering with a message a human can act on, not a generic 422.
 */
function validateTimeline(t: Pick<NormalizedBetFields, "opensAt" | "closesAt" | "reconcileBy" | "eventAt">): void {
  if (t.opensAt.getTime() >= t.closesAt.getTime()) {
    fail("A bet must close after it opens.", { closesAt: "Must be after opensAt." });
  }
  if (t.closesAt.getTime() > t.reconcileBy.getTime()) {
    fail("The reconciliation deadline can't be before the bet closes.", {
      reconcileBy: "Must be at or after closesAt.",
    });
  }
  if (t.eventAt && t.eventAt.getTime() < t.closesAt.getTime()) {
    fail("The event can't happen before the bet closes.", { eventAt: "Must be at or after closesAt." });
  }
}

/**
 * Normalizes and validates the create/edit body. `existing` supplies fallbacks
 * for fields the caller omitted — pass it on PATCH (partial edit of a DRAFT),
 * leave it undefined on POST (every required field must be present).
 */
export function parseBetFields(
  body: Record<string, unknown>,
  existing?: NormalizedBetFields,
): NormalizedBetFields {
  const title = hasOwn(body, "title")
    ? parseRequiredString(body.title, "title", "Give the bet a title.", 200)
    : existing
      ? existing.title
      : parseRequiredString(undefined, "title", "Give the bet a title.", 200);

  const description = hasOwn(body, "description")
    ? parseOptionalString(body.description, "description")
    : (existing?.description ?? null);

  const resolutionCriteria = hasOwn(body, "resolutionCriteria")
    ? parseRequiredString(
        body.resolutionCriteria,
        "resolutionCriteria",
        "Say what counts as the answer — this is what prevents an argument at resolution.",
      )
    : existing
      ? existing.resolutionCriteria
      : parseRequiredString(
          undefined,
          "resolutionCriteria",
          "Say what counts as the answer — this is what prevents an argument at resolution.",
        );

  const upiId = hasOwn(body, "upiId") ? parseOptionalString(body.upiId, "upiId", 200) : (existing?.upiId ?? null);
  const upiQrUrl = hasOwn(body, "upiQrUrl")
    ? parseOptionalString(body.upiQrUrl, "upiQrUrl", 1000)
    : (existing?.upiQrUrl ?? null);

  const rakeEnabledRaw = hasOwn(body, "rakeEnabled") ? body.rakeEnabled : existing?.rakeEnabled;
  const rakeBpsRaw = hasOwn(body, "rakeBps") ? body.rakeBps : existing?.rakeBps;
  const { rakeEnabled, rakeBps } = parseRake(rakeEnabledRaw, rakeBpsRaw);

  const opensAt = hasOwn(body, "opensAt")
    ? parseDate(body.opensAt, "opensAt")
    : existing
      ? existing.opensAt
      : parseDate(undefined, "opensAt");
  const closesAt = hasOwn(body, "closesAt")
    ? parseDate(body.closesAt, "closesAt")
    : existing
      ? existing.closesAt
      : parseDate(undefined, "closesAt");
  const reconcileBy = hasOwn(body, "reconcileBy")
    ? parseDate(body.reconcileBy, "reconcileBy")
    : existing
      ? existing.reconcileBy
      : parseDate(undefined, "reconcileBy");
  const eventAt = hasOwn(body, "eventAt")
    ? parseOptionalDate(body.eventAt, "eventAt")
    : (existing?.eventAt ?? null);

  const fields: NormalizedBetFields = {
    title,
    description,
    resolutionCriteria,
    upiId,
    upiQrUrl,
    rakeEnabled,
    rakeBps,
    opensAt,
    closesAt,
    reconcileBy,
    eventAt,
  };

  validateTimeline(fields);
  return fields;
}

export interface ParsedOutcome {
  label: string;
  sortOrder: number;
}

/**
 * 2+ outcomes, labels unique within the bet. `sortOrder` is always the array
 * index — the request's own ordering is the ordering, so there's no client-sent
 * value to trust or fight with.
 *
 * A duplicate label is `ALREADY_EXISTS`, per docs/API.md's create-bet rules —
 * not `VALIDATION_FAILED` like the rest of this module.
 */
export function parseOutcomes(raw: unknown): ParsedOutcome[] {
  if (!Array.isArray(raw) || raw.length < 2) {
    fail("A bet needs at least two outcomes.", { outcomes: "At least two outcomes are required." });
  }

  const seen = new Set<string>();
  return raw.map((entry, index) => {
    const label = typeof (entry as { label?: unknown })?.label === "string" ? (entry as { label: string }).label.trim() : "";
    if (!label) {
      fail("Every outcome needs a label.", { outcomes: `Outcome ${index + 1} is missing a label.` });
    }
    if (seen.has(label)) {
      throw new ApiError("ALREADY_EXISTS", `Duplicate outcome label "${label}".`, {
        fields: { outcomes: `"${label}" is used more than once.` },
      });
    }
    seen.add(label);
    return { label, sortOrder: index };
  });
}

const ALL_STATUSES: BetStatus[] = [...PRE_SETTLED_STATUSES, ...TERMINAL_STATUSES];

/** `?status=OPEN&status=CLOSED` on the bet list. */
export function validateStatusFilter(raw: string[]): BetStatus[] {
  const invalid = raw.filter((s) => !ALL_STATUSES.includes(s as BetStatus));
  if (invalid.length) {
    fail(`Unknown status: ${invalid.join(", ")}.`, { status: `Must be one of ${ALL_STATUSES.join(", ")}.` });
  }
  return raw as BetStatus[];
}

/** Opaque offset cursor. The dataset (bets in a 20-person room) is small enough that this beats DB-level cursor pagination over a mixed sort. */
export function encodeCursor(offset: number): string {
  return Buffer.from(String(offset), "utf8").toString("base64url");
}

export function decodeCursor(cursor: string | null): number {
  if (!cursor) return 0;
  const parsed = Number(Buffer.from(cursor, "base64url").toString("utf8"));
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : 0;
}

/* -------------------------------------------------------------------------- */
/* Lookups                                                                    */
/* -------------------------------------------------------------------------- */

export async function getBetOrThrow(betId: string) {
  const bet = await prisma.bet.findUnique({
    where: { id: betId },
    include: {
      room: { select: { slug: true } },
      creator: { select: { id: true, name: true, image: true } },
      outcomes: { orderBy: { sortOrder: "asc" } },
    },
  });
  if (!bet) throw new ApiError("NOT_FOUND", "No such bet.");
  return bet;
}

type BetWithRelations = Awaited<ReturnType<typeof getBetOrThrow>>;

async function getBetPositions(betId: string) {
  return prisma.position.findMany({
    where: { betId },
    include: {
      user: { select: { id: true, name: true, image: true } },
      contributions: { orderBy: { placedAt: "asc" } },
    },
    orderBy: { createdAt: "asc" },
  });
}

type BetPosition = Awaited<ReturnType<typeof getBetPositions>>[number];

function positionTotals(position: BetPosition) {
  let totalPaise = 0n;
  let confirmedPaise = 0n;
  for (const c of position.contributions) {
    if (c.status === "VOID") continue;
    totalPaise += c.amountPaise;
    if (c.status === "CONFIRMED") confirmedPaise += c.amountPaise;
  }
  return { totalPaise, confirmedPaise, outstandingPaise: totalPaise - confirmedPaise };
}

function toPositionDto(position: BetPosition) {
  const totals = positionTotals(position);
  return {
    id: position.id,
    user: position.user,
    outcomeId: position.outcomeId,
    totalPaise: totals.totalPaise.toString(),
    confirmedPaise: totals.confirmedPaise.toString(),
    outstandingPaise: totals.outstandingPaise.toString(),
    contributions: position.contributions.map((c) => ({
      id: c.id,
      amountPaise: c.amountPaise.toString(),
      status: c.status,
      placedAt: c.placedAt.toISOString(),
      sentAt: c.sentAt?.toISOString() ?? null,
      confirmedAt: c.confirmedAt?.toISOString() ?? null,
      voidedAt: c.voidedAt?.toISOString() ?? null,
    })),
  };
}

function toPoolContributions(positions: BetPosition[]): PoolContribution[] {
  return positions.flatMap((p) =>
    p.contributions.map((c) => ({
      userId: p.userId,
      outcomeId: p.outcomeId,
      amountPaise: c.amountPaise,
      status: c.status as ContributionStatus,
    })),
  );
}

/* -------------------------------------------------------------------------- */
/* Response assembly                                                         */
/* -------------------------------------------------------------------------- */

/**
 * `GET /api/bets/{betId}` — the main screen. Odds/pool are computed live from
 * whatever Contribution rows exist (none yet until B5 lands; this is correct
 * and forward-compatible either way). `provisional` follows `lockedAt`: real
 * odds exist only from LOCK onward, per IDEA.md "Live odds are indicative only".
 */
export async function buildBetDetail(bet: BetWithRelations, viewerId: string, isRoomAdmin: boolean, now: Date) {
  const positions = await getBetPositions(bet.id);
  const poolContributions = toPoolContributions(positions);

  const provisional = bet.lockedAt == null;
  const includeStatuses = provisional ? INDICATIVE_STATUSES : FINAL_STATUSES;
  const odds = computeOdds(
    poolContributions,
    bet.outcomes.map((o) => ({ id: o.id, label: o.label })),
    { rakeBps: bet.rakeBps, includeStatuses },
  );

  const included = poolContributions.filter((c) => includeStatuses.includes(c.status));
  const bettorCount = new Set(included.map((c) => c.userId)).size;

  const outcomes = bet.outcomes.map((outcome) => {
    const oddsRow = odds.outcomes.find((o) => o.outcomeId === outcome.id)!;
    return {
      id: outcome.id,
      label: outcome.label,
      sortOrder: outcome.sortOrder,
      poolPaise: oddsRow.poolPaise.toString(),
      bettorCount: oddsRow.bettorCount,
      odds: oddsRow.odds,
      isWinner: bet.winningOutcomeId === outcome.id,
      positions: positions.filter((p) => p.outcomeId === outcome.id).map(toPositionDto),
    };
  });

  const myPositionRows = positions.filter((p) => p.userId === viewerId);
  const myPositions = myPositionRows.map(toPositionDto);
  const myTotals = myPositionRows.reduce(
    (acc, p) => {
      const t = positionTotals(p);
      return { total: acc.total + t.totalPaise, outstanding: acc.outstanding + t.outstandingPaise };
    },
    { total: 0n, outstanding: 0n },
  );

  // What each backed outcome would return IF IT WINS, summed across positions.
  // With a single position (the common case) this is exact. Hedging (backing two
  // outcomes on one bet) makes a single scalar inherently approximate — only one
  // outcome actually wins — and IDEA.md leaves whether the UI should even allow
  // hedging as an open question. Summing is the more optimistic reading; it's an
  // estimate that moves, same as every other provisional number here.
  const myProjectedReturnPaise = myPositionRows.length
    ? myPositionRows.reduce((sum, p) => {
        const stakeOnOutcome = odds.outcomes.find((o) => o.outcomeId === p.outcomeId)?.poolPaise ?? 0n;
        if (stakeOnOutcome <= 0n) return sum;
        const totals = positionTotals(p);
        return sum + (odds.distributablePaise * totals.totalPaise) / stakeOnOutcome;
      }, 0n)
    : null;

  const status = effectiveStatus(bet as unknown as LifecycleBet, now);
  const canPlaceBet = canPlaceContribution(bet as unknown as LifecycleBet, now).allowed;
  const canDispute =
    status === "RESOLVED" &&
    !!bet.disputeWindowEndsAt &&
    now.getTime() < bet.disputeWindowEndsAt.getTime() &&
    myPositionRows.length > 0;

  const [payouts, disputes] = await Promise.all([
    prisma.payout.findMany({
      where: { betId: bet.id },
      include: { user: { select: { id: true, name: true, image: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.dispute.findMany({
      where: { betId: bet.id },
      include: {
        raisedBy: { select: { id: true, name: true, image: true } },
        resolvedBy: { select: { id: true, name: true, image: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  return {
    id: bet.id,
    roomSlug: bet.room.slug,
    title: bet.title,
    description: bet.description,
    resolutionCriteria: bet.resolutionCriteria,
    creator: bet.creator,
    isCreator: bet.creatorId === viewerId,
    isRoomAdmin,

    status,
    provisional,
    serverTime: now.toISOString(),

    upiId: bet.upiId,
    upiQrUrl: bet.upiQrUrl,

    rakeEnabled: bet.rakeEnabled,
    rakeBps: bet.rakeBps,

    opensAt: bet.opensAt.toISOString(),
    closesAt: bet.closesAt.toISOString(),
    reconcileBy: bet.reconcileBy.toISOString(),
    eventAt: bet.eventAt?.toISOString() ?? null,
    lockedAt: bet.lockedAt?.toISOString() ?? null,
    resolvedAt: bet.resolvedAt?.toISOString() ?? null,
    disputeWindowEndsAt: bet.disputeWindowEndsAt?.toISOString() ?? null,
    voidedAt: bet.voidedAt?.toISOString() ?? null,
    voidReason: bet.voidReason,

    pool: {
      totalPaise: odds.poolPaise.toString(),
      rakePaise: odds.rakePaise.toString(),
      distributablePaise: odds.distributablePaise.toString(),
      bettorCount,
    },

    outcomes,
    winningOutcomeId: bet.winningOutcomeId,

    myPositions,
    myOutstandingPaise: myTotals.outstanding.toString(),
    myProjectedReturnPaise: myProjectedReturnPaise === null ? null : myProjectedReturnPaise.toString(),

    payouts: payouts.map((p) => ({
      id: p.id,
      user: p.user,
      amountPaise: p.amountPaise.toString(),
      status: p.status,
      sentAt: p.sentAt?.toISOString() ?? null,
      confirmedAt: p.confirmedAt?.toISOString() ?? null,
    })),
    disputes: disputes.map((d) => ({
      id: d.id,
      raisedBy: d.raisedBy,
      reason: d.reason,
      status: d.status,
      createdAt: d.createdAt.toISOString(),
      resolvedAt: d.resolvedAt?.toISOString() ?? null,
      resolvedBy: d.resolvedBy,
    })),

    canPlaceBet,
    canDispute,
  };
}

type BetSummarySource = {
  id: string;
  title: string;
  status: BetStatus;
  creatorId: string;
  creator: { id: string; name: string | null; image: string | null };
  opensAt: Date;
  closesAt: Date;
  reconcileBy: Date;
  eventAt: Date | null;
  lockedAt: Date | null;
  rakeBps: number;
  outcomes: { id: string }[];
};

/** A row in `GET /api/rooms/{slug}/bets`. No positions, no contributions. */
export async function buildBetSummary(bet: BetSummarySource, roomSlug: string, viewerId: string, now: Date) {
  const positions = await getBetPositions(bet.id);
  const poolContributions = toPoolContributions(positions);

  const provisional = bet.lockedAt == null;
  const includeStatuses = provisional ? INDICATIVE_STATUSES : FINAL_STATUSES;
  const included = poolContributions.filter((c) => includeStatuses.includes(c.status));
  const poolPaise = included.reduce((sum, c) => sum + c.amountPaise, 0n);
  const bettorCount = new Set(included.map((c) => c.userId)).size;

  const myPositionRows = positions.filter((p) => p.userId === viewerId);
  let myStakePaise: bigint | null = null;
  let myOutstandingPaise: bigint | null = null;
  if (myPositionRows.length > 0) {
    myStakePaise = 0n;
    myOutstandingPaise = 0n;
    for (const p of myPositionRows) {
      const t = positionTotals(p);
      myStakePaise += t.totalPaise;
      myOutstandingPaise += t.outstandingPaise;
    }
  }

  return {
    id: bet.id,
    roomSlug,
    title: bet.title,
    status: effectiveStatus(bet as unknown as LifecycleBet, now),
    creator: bet.creator,
    outcomeCount: bet.outcomes.length,
    bettorCount,
    poolPaise: poolPaise.toString(),
    provisional,
    opensAt: bet.opensAt.toISOString(),
    closesAt: bet.closesAt.toISOString(),
    reconcileBy: bet.reconcileBy.toISOString(),
    eventAt: bet.eventAt?.toISOString() ?? null,
    myOutstandingPaise: myOutstandingPaise === null ? null : myOutstandingPaise.toString(),
    myStakePaise: myStakePaise === null ? null : myStakePaise.toString(),
  };
}
