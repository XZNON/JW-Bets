/**
 * The bet state machine. Pure — no Prisma, no `fetch`, no `Date.now()`. `now` is always
 * passed in by the caller, which is what makes every guard here testable at a boundary
 * (see .agent/PLAN.md "Lifecycle").
 *
 * Two ideas run through the whole file:
 *
 * 1. **Status is computed from `(stored status, now)`, never set by cron.** A bet past
 *    `closesAt` reads `CLOSED` whether or not a job ran. Correctness never depends on a
 *    scheduler having fired — a scheduler that misses a run must cost nothing.
 *
 * 2. **Time only derives a transition that needs no side effects.** `OPEN → CLOSED` is a
 *    pure fact: the deadline passed, no new money. `CLOSED → LOCKED` is *work* — it voids
 *    unpaid contributions and computes the final odds. So `LOCKED` is never inferred from
 *    the clock: a bet cannot claim its odds are real when nothing has computed them.
 *    Same for `RESOLVED → SETTLED`, which is a fact about payout rows, not about time.
 *
 * The types here are DB-agnostic string unions rather than Prisma's generated enums,
 * for the same reason `lib/pool.ts` defines its own: this module must not import the
 * database. Prisma's enums are structurally identical, so callers pass rows straight in.
 */

export type BetStatus =
  | "DRAFT"
  | "OPEN"
  | "CLOSED"
  | "LOCKED"
  | "RESOLVED"
  | "SETTLED"
  | "DISPUTED"
  | "VOID";

export type RoomRole = "MEMBER" | "ADMIN";

/** VOID is reachable from every one of these. See `canTransition`. */
export const PRE_SETTLED_STATUSES: readonly BetStatus[] = [
  "DRAFT",
  "OPEN",
  "CLOSED",
  "LOCKED",
  "RESOLVED",
  "DISPUTED",
];

/** Nothing leaves these. */
export const TERMINAL_STATUSES: readonly BetStatus[] = ["SETTLED", "VOID"];

export function isTerminal(status: BetStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

/**
 * True iff `bet` is VOID but the window that would let it be disputed hasn't closed —
 * a creator's own void, or an upheld dispute that just reversed one back open, rather
 * than a mechanical void (lock, no-winner) which is never disputable and so is written
 * with no window at all (`disputeWindowEndsAt: null` or already past).
 *
 * The single discriminator B7 reuses instead of adding a second column: a void is final
 * unless the actor who wrote it left the window open.
 */
export function isPendingVoid(bet: LifecycleBet, now: Date): boolean {
  return bet.status === "VOID" && !!bet.disputeWindowEndsAt && now.getTime() < bet.disputeWindowEndsAt.getTime();
}

/**
 * The flattened bet this module consumes. A Prisma `Bet` row satisfies it as-is.
 *
 * Room membership is NOT checked here — `assertRoomMember` (B3) is the gate, and every
 * room-scoped route runs it first. This module assumes the actor is already known to
 * belong to the bet's room and answers only "may they do *this*, *now*".
 */
export interface LifecycleBet {
  /** The STORED status. Don't render this — render `effectiveStatus(bet, now)`. */
  status: BetStatus;
  creatorId: string;
  opensAt: Date;
  closesAt: Date;
  reconcileBy: Date;
  /** Set once the pool locks. Its presence is what makes a reopen illegal. */
  lockedAt?: Date | null;
  disputeWindowEndsAt?: Date | null;
  /**
   * Derived by the caller: every `Payout` row on this bet is `CONFIRMED`. Guards
   * `RESOLVED → SETTLED`, which is a fact about payout rows that this module can't see.
   */
  payoutsAllConfirmed?: boolean;
}

export interface LifecycleActor {
  userId: string;
  /** Their role in the bet's room. Only `ADMIN` may settle a dispute. */
  roomRole: RoomRole;
}

/** Mirrors the error codes in docs/API.md, so a route handler maps a denial straight to HTTP. */
export type LifecycleErrorCode =
  | "NOT_CREATOR"
  | "NOT_ADMIN"
  | "INVALID_TRANSITION"
  | "BET_DISPUTED"
  | "BET_CLOSED";

export type Guard =
  | { allowed: true }
  | { allowed: false; code: LifecycleErrorCode; reason: string };

const allow = (): Guard => ({ allowed: true });
const deny = (code: LifecycleErrorCode, reason: string): Guard => ({
  allowed: false,
  code,
  reason,
});

const atOrAfter = (now: Date, deadline: Date): boolean => now.getTime() >= deadline.getTime();

/**
 * The status to render and to reason from, derived from `(stored status, now)`.
 *
 * The ONLY clock-driven transition is `OPEN → CLOSED` at `closesAt`, because it is the
 * only one that needs nothing to happen: the deadline passing IS the whole event. Every
 * other forward move writes something (locking voids contributions and freezes odds;
 * settling depends on payout rows) and so must be performed, not inferred.
 *
 * A `DRAFT` whose `closesAt` has passed stays `DRAFT` — it's a stale draft, not a closed
 * bet. It never opened, so no money was ever at stake in it.
 */
export function effectiveStatus(bet: LifecycleBet, now: Date): BetStatus {
  if (bet.status === "OPEN" && atOrAfter(now, bet.closesAt)) return "CLOSED";
  return bet.status;
}

export interface TransitionOptions {
  /**
   * The `closesAt` the bet will carry *after* this transition, when the caller is moving
   * the deadline in the same write (a reopen for a postponed event, or publishing a draft
   * whose window has slipped). Without it, entering `OPEN` is checked against the stored
   * `closesAt` — and a bet that would read `CLOSED` again the instant it opened is not a
   * legal reopen, it's a no-op that looks like one.
   */
  newClosesAt?: Date;
}

/**
 * The transition table from .agent/PLAN.md, encoded. Returns a denial with an API error
 * code and a human-readable reason rather than throwing — every caller is a route handler
 * that has to turn "no" into a response anyway.
 *
 * `from` is always the EFFECTIVE status, so a bet whose `closesAt` slipped past while
 * nobody was looking rejects a transition that's only legal while `OPEN`.
 */
export function canTransition(
  bet: LifecycleBet,
  to: BetStatus,
  actor: LifecycleActor,
  now: Date,
  opts: TransitionOptions = {},
): Guard {
  const from = effectiveStatus(bet, now);
  const isCreator = actor.userId === bet.creatorId;
  const isAdmin = actor.roomRole === "ADMIN";

  if (isTerminal(from) && !(to === "DISPUTED" && isPendingVoid(bet, now))) {
    return deny("INVALID_TRANSITION", `This bet is ${from.toLowerCase()} and is final.`);
  }

  switch (to) {
    case "DRAFT":
      // Once the terms are public they're binding. There is no un-publishing.
      return deny("INVALID_TRANSITION", "A bet never goes back to draft.");

    case "OPEN": {
      if (from !== "DRAFT" && from !== "CLOSED") {
        return deny("INVALID_TRANSITION", `A ${from.toLowerCase()} bet cannot be opened.`);
      }
      if (!isCreator) {
        return deny(
          "NOT_CREATOR",
          from === "DRAFT" ? "Only the creator can publish this bet." : "Only the creator can reopen this bet.",
        );
      }
      // Reopening a locked pool would rewrite odds people already saw as final.
      if (from === "CLOSED" && bet.lockedAt) {
        return deny("INVALID_TRANSITION", "This pool is locked. Its odds are final and cannot be reopened.");
      }
      const closesAt = opts.newClosesAt ?? bet.closesAt;
      if (atOrAfter(now, closesAt)) {
        return deny(
          "INVALID_TRANSITION",
          from === "DRAFT"
            ? "This bet's closing time has already passed. Move it before publishing."
            : "Reopening without moving the closing time does nothing — it would close again immediately.",
        );
      }
      return allow();
    }

    case "CLOSED": {
      // The clock does this on its own; this branch is the creator's "stop, now" button.
      if (from !== "OPEN") {
        return deny("INVALID_TRANSITION", `A ${from.toLowerCase()} bet is not taking bets.`);
      }
      if (!isCreator) return deny("NOT_CREATOR", "Only the creator can close this bet early.");
      return allow();
    }

    case "LOCKED": {
      if (from !== "CLOSED") {
        return deny("INVALID_TRANSITION", `A ${from.toLowerCase()} bet cannot be locked.`);
      }
      // Before reconcileBy, locking is the creator's call — they're still confirming payments.
      // After it, the deadline has authorized it: locking is mechanical (unconfirmed money
      // voids, odds compute from what's left), so anyone's request may carry it out. This is
      // what stops a missed cron run from stranding a bet in CLOSED forever.
      if (!isCreator && !atOrAfter(now, bet.reconcileBy)) {
        return deny("NOT_CREATOR", "Only the creator can lock the pool before the reconciliation deadline.");
      }
      return allow();
    }

    case "RESOLVED": {
      // Nobody is sole judge of money they're holding. A freeze outranks the creator, and
      // the creator check comes FIRST: a creator who is also a room admin is still the
      // person holding the money, and an admin hat doesn't change whose money it is.
      if (from === "DISPUTED") {
        if (isCreator) {
          return deny("BET_DISPUTED", "This bet is disputed. Someone other than you has to settle it.");
        }
        if (!isAdmin) return deny("NOT_ADMIN", "Only a room admin can settle a dispute.");
        return allow();
      }
      if (from !== "LOCKED") {
        return deny("INVALID_TRANSITION", `A ${from.toLowerCase()} bet cannot be resolved.`);
      }
      if (!isCreator) return deny("NOT_CREATOR", "Only the creator can resolve this bet.");
      return allow();
    }

    case "DISPUTED": {
      // A pending void (the creator's own, or one an upheld dispute just reversed back
      // open) is disputable on the same terms as a RESOLVED bet — see isPendingVoid.
      if (from !== "RESOLVED" && !isPendingVoid(bet, now)) {
        return deny("INVALID_TRANSITION", `A ${from.toLowerCase()} bet has no result to dispute.`);
      }
      // Whether the actor holds a position in the pool is B7's check — it's a data lookup,
      // like membership, not a state question.
      if (!bet.disputeWindowEndsAt || atOrAfter(now, bet.disputeWindowEndsAt)) {
        return deny("INVALID_TRANSITION", "The dispute window for this bet has closed.");
      }
      return allow();
    }

    case "SETTLED": {
      if (from !== "RESOLVED") {
        return deny("INVALID_TRANSITION", `A ${from.toLowerCase()} bet cannot be settled.`);
      }
      if (!bet.payoutsAllConfirmed) {
        return deny("INVALID_TRANSITION", "Not every winner has confirmed they were paid yet.");
      }
      // Deliberately not actor-gated: the last winner confirming their own payout is what
      // trips this, and that person is neither the creator nor an admin.
      return allow();
    }

    case "VOID": {
      // Void-and-refund is a get-out-of-jail card for a creator who dislikes where the pool
      // landed, so a freeze blocks it exactly as it blocks resolving. Under a dispute the
      // only route to VOID is an admin who isn't the creator upholding it.
      if (from === "DISPUTED") {
        if (isCreator) {
          return deny("BET_DISPUTED", "This bet is disputed. Someone other than you has to settle it.");
        }
        if (!isAdmin) return deny("NOT_ADMIN", "Only a room admin can uphold a dispute.");
        return allow();
      }
      if (!isCreator) return deny("NOT_CREATOR", "Only the creator can void this bet.");
      return allow();
    }
  }
}

/**
 * May money go in right now? Server time decides, never the client's — this is the single
 * most important rejection in the app. A pledge that lands after the pool is real makes
 * everyone else's payout wrong.
 *
 * Backs the `canPlaceBet` hint in the bet detail response, so the UI doesn't reimplement
 * this. A hint for rendering — the write path re-checks.
 */
export function canPlaceContribution(bet: LifecycleBet, now: Date): Guard {
  const status = effectiveStatus(bet, now);

  if (status === "DRAFT") {
    return deny("INVALID_TRANSITION", "This bet hasn't been published yet.");
  }
  if (status !== "OPEN") {
    // Everything from CLOSED onward is past the deadline, and BET_CLOSED is the honest
    // answer to "can I bet?" for all of it.
    return deny("BET_CLOSED", "This bet is closed. No new money can go in.");
  }
  if (!atOrAfter(now, bet.opensAt)) {
    return deny("INVALID_TRANSITION", "This bet hasn't opened yet.");
  }
  return allow();
}

/**
 * `CLOSED → OPEN`, creator only, and only before lock.
 *
 * Pass `newClosesAt` when the reopen also moves the deadline out; without one, a bet whose
 * `closesAt` has already passed can't be reopened, because it would read `CLOSED` again the
 * moment it opened. (Manual early close → reopen needs no new deadline: `closesAt` is still
 * in the future, which is the common case.)
 */
export function canReopen(
  bet: LifecycleBet,
  actor: LifecycleActor,
  now: Date,
  opts: TransitionOptions = {},
): Guard {
  if (effectiveStatus(bet, now) !== "CLOSED") {
    return deny("INVALID_TRANSITION", "Only a closed bet can be reopened.");
  }
  return canTransition(bet, "OPEN", actor, now, opts);
}
