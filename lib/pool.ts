/**
 * The pool engine. Pure — no Prisma, no `fetch`, no `Date.now()`. Time and data are
 * always passed in by the caller (see .agent/PLAN.md "The money math").
 *
 * Pari-mutuel, not fixed-odds: everyone bets into one pot, winners split it in
 * proportion to their stake. Odds are therefore a property of the pool, not a
 * promise — the same `computeOdds` serves both the decorative "indicative" odds
 * shown while a bet is OPEN (which include PENDING+SENT+CONFIRMED money) and the
 * real, final odds at LOCK (CONFIRMED only). Only `includeStatuses` differs.
 *
 * Everything here is `BigInt` paise. A `number` never touches a rupee value — not
 * even for odds, which are display-only decimal strings computed with scaled
 * integer division so no float ever enters the calculation.
 */

export type ContributionStatus = "PENDING" | "SENT" | "CONFIRMED" | "VOID";

/**
 * The flattened, DB-agnostic shape this module consumes — deliberately NOT
 * Prisma's `Contribution` model (which is keyed by `positionId`, not `userId`/
 * `outcomeId`). Callers (B5/B6 route handlers) flatten Position+Contribution rows
 * into this before calling in; that flattening is where the DB knowledge lives,
 * not here.
 */
export interface PoolContribution {
  userId: string;
  outcomeId: string;
  amountPaise: bigint;
  status: ContributionStatus;
}

export interface PoolOutcome {
  id: string;
  label?: string;
}

/** Indicative odds while a bet is OPEN: decorative, must be labelled provisional. */
export const INDICATIVE_STATUSES: ContributionStatus[] = ["PENDING", "SENT", "CONFIRMED"];
/** Final odds at LOCK: the real ones. Stored once computed and never recomputed. */
export const FINAL_STATUSES: ContributionStatus[] = ["CONFIRMED"];

function sumAmount(contributions: PoolContribution[]): bigint {
  return contributions.reduce((total, c) => total + c.amountPaise, 0n);
}

function computeRake(pool: bigint, rakeBps: number): bigint {
  return rakeBps > 0 ? (pool * BigInt(rakeBps)) / 10_000n : 0n;
}

/**
 * Decimal odds as a display-only string, e.g. "2.35". `null` when nobody has
 * backed this outcome — division by zero is not an edge case to crash on, it's
 * an outcome nobody backed.
 *
 * Rounds half-up using only integer division: `round(a/b)` computed as
 * `floor((2a + b) / (2b))`, so no float ever enters even the decorative number.
 */
export function computeDecimalOdds(
  distributablePaise: bigint,
  stakePaise: bigint,
  precision = 2,
): string | null {
  if (stakePaise <= 0n) return null;

  const scale = 10n ** BigInt(precision);
  const numerator = distributablePaise * scale;
  const rounded = (2n * numerator + stakePaise) / (2n * stakePaise);

  const whole = rounded / scale;
  const frac = rounded % scale;
  return `${whole.toString()}.${frac.toString().padStart(precision, "0")}`;
}

export interface ComputeOddsOptions {
  /** Basis points, 0-10000. Omitted or 0 means no rake. */
  rakeBps?: number;
  /** Which Contribution statuses count toward the pool. See INDICATIVE_STATUSES / FINAL_STATUSES. */
  includeStatuses: ContributionStatus[];
}

export interface OutcomeOdds {
  outcomeId: string;
  label?: string;
  poolPaise: bigint;
  bettorCount: number;
  odds: string | null;
}

export interface OddsResult {
  poolPaise: bigint;
  rakePaise: bigint;
  distributablePaise: bigint;
  outcomes: OutcomeOdds[];
}

/**
 * Per-outcome decimal odds plus pool totals. The SAME function serves indicative
 * odds (while OPEN) and final odds (at LOCK) — callers select which by passing
 * `includeStatuses`. Do not write this twice.
 */
export function computeOdds(
  contributions: PoolContribution[],
  outcomes: PoolOutcome[],
  opts: ComputeOddsOptions,
): OddsResult {
  const rakeBps = opts.rakeBps ?? 0;
  const included = contributions.filter((c) => opts.includeStatuses.includes(c.status));

  const poolPaise = sumAmount(included);
  const rakePaise = computeRake(poolPaise, rakeBps);
  const distributablePaise = poolPaise - rakePaise;

  const outcomeResults: OutcomeOdds[] = outcomes.map((outcome) => {
    const rows = included.filter((c) => c.outcomeId === outcome.id);
    const stake = sumAmount(rows);
    const bettorCount = new Set(rows.map((r) => r.userId)).size;

    return {
      outcomeId: outcome.id,
      ...(outcome.label !== undefined ? { label: outcome.label } : {}),
      poolPaise: stake,
      bettorCount,
      odds: computeDecimalOdds(distributablePaise, stake),
    };
  });

  return { poolPaise, rakePaise, distributablePaise, outcomes: outcomeResults };
}

/**
 * The wire/storage shape of `Bet.lockedOdds` (docs/API.md, B6) — every amount a
 * decimal string of paise, since `Json` has no `BigInt`. Stored once at lock and
 * never recomputed; `hydrateLockedOdds` is the only path back to `OddsResult`.
 */
export interface LockedOddsOutcome {
  outcomeId: string;
  poolPaise: string;
  bettorCount: number;
  odds: string | null;
}

export interface LockedOdds {
  poolPaise: string;
  rakePaise: string;
  distributablePaise: string;
  outcomes: LockedOddsOutcome[];
}

export function serializeOdds(odds: OddsResult): LockedOdds {
  return {
    poolPaise: odds.poolPaise.toString(),
    rakePaise: odds.rakePaise.toString(),
    distributablePaise: odds.distributablePaise.toString(),
    outcomes: odds.outcomes.map((o) => ({
      outcomeId: o.outcomeId,
      poolPaise: o.poolPaise.toString(),
      bettorCount: o.bettorCount,
      odds: o.odds,
    })),
  };
}

/** Reads a `Bet.lockedOdds` `Json` column back into `LockedOdds`. Trusts the shape — it's our own serialization, not user input. */
export function parseLockedOdds(raw: unknown): LockedOdds {
  if (!raw || typeof raw !== "object") {
    throw new Error("Invalid lockedOdds payload.");
  }
  return raw as LockedOdds;
}

/** Back to bigint-bearing `OddsResult`, for callers that compute against stored odds the same way as live ones. */
export function hydrateLockedOdds(locked: LockedOdds): OddsResult {
  return {
    poolPaise: BigInt(locked.poolPaise),
    rakePaise: BigInt(locked.rakePaise),
    distributablePaise: BigInt(locked.distributablePaise),
    outcomes: locked.outcomes.map((o) => ({
      outcomeId: o.outcomeId,
      poolPaise: BigInt(o.poolPaise),
      bettorCount: o.bettorCount,
      odds: o.odds,
    })),
  };
}

export interface PreviewOddsOptions {
  userId: string;
  outcomeId: string;
  amountPaise: bigint;
  rakeBps?: number;
  /** Defaults to INDICATIVE_STATUSES — previews only make sense before lock. */
  includeStatuses?: ContributionStatus[];
}

export interface PreviewResult {
  poolBeforePaise: bigint;
  poolAfterPaise: bigint;
  yourStakePaise: bigint;
  /** Existing confirmed-so-far stake on this outcome + this hypothetical amount. Top-ups merge. */
  yourTotalOnOutcomePaise: bigint;
  /** An ESTIMATE at current odds. It moves every time anyone else bets — never a quote. */
  projectedReturnPaise: bigint;
  oddsBefore: string | null;
  oddsAfter: string | null;
  outcomes: OutcomeOdds[];
}

/**
 * What the odds and this user's return WOULD be if they placed this bet right
 * now. Powers the frontend's live "if you bet X you'd get Y" preview — pure
 * read, no mutation, safe to call on every keystroke.
 */
export function previewOdds(
  contributions: PoolContribution[],
  outcomes: PoolOutcome[],
  opts: PreviewOddsOptions,
): PreviewResult {
  const rakeBps = opts.rakeBps ?? 0;
  const includeStatuses = opts.includeStatuses ?? INDICATIVE_STATUSES;

  const before = computeOdds(contributions, outcomes, { rakeBps, includeStatuses });
  const included = contributions.filter((c) => includeStatuses.includes(c.status));

  const poolAfterPaise = before.poolPaise + opts.amountPaise;
  const distributableAfterPaise = poolAfterPaise - computeRake(poolAfterPaise, rakeBps);

  const existingUserStakeOnOutcome = sumAmount(
    included.filter((c) => c.userId === opts.userId && c.outcomeId === opts.outcomeId),
  );
  const yourTotalOnOutcomePaise = existingUserStakeOnOutcome + opts.amountPaise;

  const outcomesAfter: OutcomeOdds[] = outcomes.map((outcome) => {
    const rows = included.filter((c) => c.outcomeId === outcome.id);
    const isTargetOutcome = outcome.id === opts.outcomeId;
    const stake = sumAmount(rows) + (isTargetOutcome ? opts.amountPaise : 0n);

    const bettorIds = new Set(rows.map((r) => r.userId));
    if (isTargetOutcome) bettorIds.add(opts.userId);

    return {
      outcomeId: outcome.id,
      ...(outcome.label !== undefined ? { label: outcome.label } : {}),
      poolPaise: stake,
      bettorCount: bettorIds.size,
      odds: computeDecimalOdds(distributableAfterPaise, stake),
    };
  });

  const outcomeStakeAfter = outcomesAfter.find((o) => o.outcomeId === opts.outcomeId)?.poolPaise ?? 0n;
  const projectedReturnPaise =
    outcomeStakeAfter > 0n
      ? (distributableAfterPaise * yourTotalOnOutcomePaise) / outcomeStakeAfter
      : 0n;

  return {
    poolBeforePaise: before.poolPaise,
    poolAfterPaise,
    yourStakePaise: opts.amountPaise,
    yourTotalOnOutcomePaise,
    projectedReturnPaise,
    oddsBefore: before.outcomes.find((o) => o.outcomeId === opts.outcomeId)?.odds ?? null,
    oddsAfter: outcomesAfter.find((o) => o.outcomeId === opts.outcomeId)?.odds ?? null,
    outcomes: outcomesAfter,
  };
}

export interface PayoutRow {
  userId: string;
  amountPaise: bigint;
}

/**
 * Why a bet paid out as a VOID/refund instead. All three are routine, not
 * exceptional — see .agent/PLAN.md's edge-case table.
 */
export type VoidReason = "NO_CONFIRMED_CONTRIBUTIONS" | "SINGLE_BETTOR" | "NOBODY_BACKED_WINNER";

export interface PayoutSuccess {
  kind: "PAYOUT";
  distributablePaise: bigint;
  rakePaise: bigint;
  payouts: PayoutRow[];
}

export interface PayoutVoid {
  kind: "VOID";
  reason: VoidReason;
  /** Face value of each bettor's CONFIRMED contributions. Rake is NEVER taken on a refund. */
  refunds: PayoutRow[];
}

export type PayoutResult = PayoutSuccess | PayoutVoid;

/** Sums amountPaise per userId. Sorted by userId ascending — the tie-break order. */
export function sumByUser(contributions: PoolContribution[]): PayoutRow[] {
  const totals = new Map<string, bigint>();
  for (const c of contributions) {
    totals.set(c.userId, (totals.get(c.userId) ?? 0n) + c.amountPaise);
  }
  return [...totals.entries()]
    .map(([userId, amountPaise]) => ({ userId, amountPaise }))
    .sort((a, b) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
}

export interface ComputePayoutsOptions {
  /** Basis points, 0-10000. Omitted or 0 means no rake. Never applied to a refund. */
  rakeBps?: number;
}

/**
 * Per-user payout in paise, using the largest-remainder method: floor every
 * exact rational payout, then hand the leftover paise one each to the largest
 * fractional remainders. Ties break on lowest userId, so it's deterministic.
 *
 * Only CONFIRMED contributions count — this runs after lock, on locked money.
 *
 * Returns a VOID/refund signal, never a crash or a divide-by-zero, when:
 * nobody backed the winning outcome, there's only one bettor total (a pool of
 * one isn't a bet), or every contribution voided out at lock.
 */
export function computePayouts(
  contributions: PoolContribution[],
  winningOutcomeId: string,
  opts: ComputePayoutsOptions = {},
): PayoutResult {
  const rakeBps = opts.rakeBps ?? 0;
  const confirmed = contributions.filter((c) => c.status === "CONFIRMED");

  if (confirmed.length === 0) {
    return { kind: "VOID", reason: "NO_CONFIRMED_CONTRIBUTIONS", refunds: [] };
  }

  const distinctBettors = new Set(confirmed.map((c) => c.userId));
  if (distinctBettors.size <= 1) {
    return { kind: "VOID", reason: "SINGLE_BETTOR", refunds: sumByUser(confirmed) };
  }

  const winningContributions = confirmed.filter((c) => c.outcomeId === winningOutcomeId);
  const winningStakeTotal = sumAmount(winningContributions);

  if (winningStakeTotal <= 0n) {
    return { kind: "VOID", reason: "NOBODY_BACKED_WINNER", refunds: sumByUser(confirmed) };
  }

  const pool = sumAmount(confirmed);
  const rakePaise = computeRake(pool, rakeBps);
  const distributablePaise = pool - rakePaise;

  const shares = sumByUser(winningContributions).map(({ userId, amountPaise: stake }) => {
    const numerator = distributablePaise * stake;
    return {
      userId,
      floor: numerator / winningStakeTotal,
      remainder: numerator % winningStakeTotal,
    };
  });

  // Leftover paise from flooring, guaranteed < shares.length (see .agent/PLAN.md).
  let leftover = distributablePaise - shares.reduce((total, s) => total + s.floor, 0n);

  const byRemainderDesc = [...shares].sort((a, b) => {
    if (a.remainder !== b.remainder) return a.remainder > b.remainder ? -1 : 1;
    return a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0;
  });

  const getsExtraPaise = new Set<string>();
  for (const share of byRemainderDesc) {
    if (leftover <= 0n) break;
    getsExtraPaise.add(share.userId);
    leftover -= 1n;
  }

  const payouts: PayoutRow[] = shares.map((s) => ({
    userId: s.userId,
    amountPaise: s.floor + (getsExtraPaise.has(s.userId) ? 1n : 0n),
  }));

  return { kind: "PAYOUT", distributablePaise, rakePaise, payouts };
}
