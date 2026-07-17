import { describe, it, expect } from "vitest";
import {
  effectiveStatus,
  canTransition,
  canPlaceContribution,
  canReopen,
  isTerminal,
  isPendingVoid,
  PRE_SETTLED_STATUSES,
  TERMINAL_STATUSES,
  type BetStatus,
  type LifecycleActor,
  type LifecycleBet,
} from "./lifecycle";

// A fixed timeline, so every assertion reads as a position on it rather than as arithmetic.
const OPENS = new Date("2026-07-20T10:00:00.000Z");
const CLOSES = new Date("2026-07-20T18:30:00.000Z");
const RECONCILE_BY = new Date("2026-07-21T04:30:00.000Z");
const DISPUTE_ENDS = new Date("2026-07-22T18:30:00.000Z");

const BEFORE_OPEN = new Date("2026-07-20T09:00:00.000Z");
const WHILE_OPEN = new Date("2026-07-20T12:00:00.000Z");
const AFTER_CLOSE = new Date("2026-07-20T18:31:00.000Z");
const AFTER_RECONCILE = new Date("2026-07-21T05:00:00.000Z");
const AFTER_DISPUTE_WINDOW = new Date("2026-07-23T00:00:00.000Z");

const CREATOR: LifecycleActor = { userId: "creator", roomRole: "MEMBER" };
const MEMBER: LifecycleActor = { userId: "dave", roomRole: "MEMBER" };
const ADMIN: LifecycleActor = { userId: "priya", roomRole: "ADMIN" };
/** The creator happens to be the room admin too. Common in a 20-person group. */
const CREATOR_ADMIN: LifecycleActor = { userId: "creator", roomRole: "ADMIN" };

function bet(overrides: Partial<LifecycleBet> = {}): LifecycleBet {
  return {
    status: "OPEN",
    creatorId: "creator",
    opensAt: OPENS,
    closesAt: CLOSES,
    reconcileBy: RECONCILE_BY,
    lockedAt: null,
    disputeWindowEndsAt: null,
    ...overrides,
  };
}

describe("effectiveStatus", () => {
  it("reads CLOSED once closesAt has passed, even though no job ran", () => {
    expect(effectiveStatus(bet({ status: "OPEN" }), AFTER_CLOSE)).toBe("CLOSED");
  });

  it("closes exactly AT closesAt, not a tick later", () => {
    expect(effectiveStatus(bet({ status: "OPEN" }), new Date(CLOSES.getTime() - 1))).toBe("OPEN");
    expect(effectiveStatus(bet({ status: "OPEN" }), CLOSES)).toBe("CLOSED");
  });

  it("does NOT infer LOCKED from reconcileBy — locking is work, not a fact about the clock", () => {
    // Locking voids unconfirmed contributions and computes the final odds. If time alone
    // made a bet read LOCKED, it would claim its odds were real when nothing had computed
    // them. CLOSED is where a bet waits until someone actually locks it.
    expect(effectiveStatus(bet({ status: "CLOSED" }), AFTER_RECONCILE)).toBe("CLOSED");
  });

  it("does NOT infer SETTLED from the dispute window passing", () => {
    const resolved = bet({ status: "RESOLVED", disputeWindowEndsAt: DISPUTE_ENDS });
    expect(effectiveStatus(resolved, AFTER_DISPUTE_WINDOW)).toBe("RESOLVED");
  });

  it("leaves a stale DRAFT as DRAFT — it never opened, so it never closed", () => {
    expect(effectiveStatus(bet({ status: "DRAFT" }), AFTER_CLOSE)).toBe("DRAFT");
  });

  it("passes every non-OPEN stored status through untouched", () => {
    const untouched: BetStatus[] = ["DRAFT", "CLOSED", "LOCKED", "RESOLVED", "SETTLED", "DISPUTED", "VOID"];
    for (const status of untouched) {
      expect(effectiveStatus(bet({ status }), AFTER_DISPUTE_WINDOW)).toBe(status);
    }
  });

  it("reads OPEN while the window is open", () => {
    expect(effectiveStatus(bet({ status: "OPEN" }), WHILE_OPEN)).toBe("OPEN");
  });
});

describe("canTransition — every legal transition", () => {
  it("DRAFT → OPEN: the creator publishes", () => {
    expect(canTransition(bet({ status: "DRAFT" }), "OPEN", CREATOR, BEFORE_OPEN)).toEqual({ allowed: true });
  });

  it("OPEN → CLOSED: the creator's 'stop, now' button", () => {
    expect(canTransition(bet({ status: "OPEN" }), "CLOSED", CREATOR, WHILE_OPEN)).toEqual({ allowed: true });
  });

  it("CLOSED → OPEN: the creator reopens before lock", () => {
    const closedEarly = bet({ status: "CLOSED" });
    expect(canTransition(closedEarly, "OPEN", CREATOR, WHILE_OPEN)).toEqual({ allowed: true });
  });

  it("CLOSED → LOCKED: the creator locks the pool", () => {
    expect(canTransition(bet({ status: "CLOSED" }), "LOCKED", CREATOR, AFTER_CLOSE)).toEqual({ allowed: true });
  });

  it("LOCKED → RESOLVED: the creator declares a winner", () => {
    const locked = bet({ status: "LOCKED", lockedAt: AFTER_RECONCILE });
    expect(canTransition(locked, "RESOLVED", CREATOR, AFTER_RECONCILE)).toEqual({ allowed: true });
  });

  it("RESOLVED → DISPUTED: a pool member flags it inside the window", () => {
    const resolved = bet({ status: "RESOLVED", disputeWindowEndsAt: DISPUTE_ENDS });
    expect(canTransition(resolved, "DISPUTED", MEMBER, AFTER_RECONCILE)).toEqual({ allowed: true });
  });

  it("DISPUTED → RESOLVED: an admin rejects the dispute", () => {
    const disputed = bet({ status: "DISPUTED", disputeWindowEndsAt: DISPUTE_ENDS });
    expect(canTransition(disputed, "RESOLVED", ADMIN, AFTER_RECONCILE)).toEqual({ allowed: true });
  });

  it("DISPUTED → VOID: an admin upholds the dispute", () => {
    const disputed = bet({ status: "DISPUTED", disputeWindowEndsAt: DISPUTE_ENDS });
    expect(canTransition(disputed, "VOID", ADMIN, AFTER_RECONCILE)).toEqual({ allowed: true });
  });

  it("RESOLVED → SETTLED: once every winner has confirmed receipt", () => {
    const paid = bet({ status: "RESOLVED", disputeWindowEndsAt: DISPUTE_ENDS, payoutsAllConfirmed: true });
    expect(canTransition(paid, "SETTLED", MEMBER, AFTER_DISPUTE_WINDOW)).toEqual({ allowed: true });
  });

  it("VOID is reachable from every pre-SETTLED state", () => {
    // .agent/PLAN.md: "VOID (from any pre-SETTLED state)". DISPUTED is in that set but is
    // the admin's to void, not the creator's — see the freeze tests below.
    for (const status of PRE_SETTLED_STATUSES) {
      const actor = status === "DISPUTED" ? ADMIN : CREATOR;
      const result = canTransition(
        bet({ status, disputeWindowEndsAt: DISPUTE_ENDS }),
        "VOID",
        actor,
        WHILE_OPEN,
      );
      expect(result, `VOID from ${status}`).toEqual({ allowed: true });
    }
  });
});

describe("canTransition — illegal transitions", () => {
  it("blocks every move out of a terminal state", () => {
    const reachable: BetStatus[] = ["DRAFT", "OPEN", "CLOSED", "LOCKED", "RESOLVED", "SETTLED", "DISPUTED", "VOID"];
    for (const from of TERMINAL_STATUSES) {
      for (const to of reachable) {
        const result = canTransition(bet({ status: from }), to, CREATOR_ADMIN, WHILE_OPEN);
        expect(result.allowed, `${from} → ${to}`).toBe(false);
      }
    }
  });

  it("never goes back to DRAFT — published terms are binding", () => {
    const result = canTransition(bet({ status: "OPEN" }), "DRAFT", CREATOR, WHILE_OPEN);
    expect(result).toMatchObject({ allowed: false, code: "INVALID_TRANSITION" });
  });

  it("cannot skip the pool lock: CLOSED → RESOLVED", () => {
    const result = canTransition(bet({ status: "CLOSED" }), "RESOLVED", CREATOR, AFTER_CLOSE);
    expect(result).toMatchObject({ allowed: false, code: "INVALID_TRANSITION" });
  });

  it("cannot skip resolution: LOCKED → SETTLED", () => {
    const locked = bet({ status: "LOCKED", lockedAt: AFTER_RECONCILE, payoutsAllConfirmed: true });
    const result = canTransition(locked, "SETTLED", CREATOR, AFTER_RECONCILE);
    expect(result).toMatchObject({ allowed: false, code: "INVALID_TRANSITION" });
  });

  it("cannot lock a bet that is still OPEN", () => {
    const result = canTransition(bet({ status: "OPEN" }), "LOCKED", CREATOR, WHILE_OPEN);
    expect(result).toMatchObject({ allowed: false, code: "INVALID_TRANSITION" });
  });

  it("cannot close a bet that time already closed", () => {
    const result = canTransition(bet({ status: "OPEN" }), "CLOSED", CREATOR, AFTER_CLOSE);
    expect(result).toMatchObject({ allowed: false, code: "INVALID_TRANSITION" });
  });

  it("cannot dispute a bet with no result yet", () => {
    const locked = bet({ status: "LOCKED", lockedAt: AFTER_RECONCILE, disputeWindowEndsAt: DISPUTE_ENDS });
    const result = canTransition(locked, "DISPUTED", MEMBER, AFTER_RECONCILE);
    expect(result).toMatchObject({ allowed: false, code: "INVALID_TRANSITION" });
  });

  it("cannot settle before every winner has confirmed receipt", () => {
    const resolved = bet({ status: "RESOLVED", disputeWindowEndsAt: DISPUTE_ENDS, payoutsAllConfirmed: false });
    const result = canTransition(resolved, "SETTLED", MEMBER, AFTER_DISPUTE_WINDOW);
    expect(result).toMatchObject({ allowed: false, code: "INVALID_TRANSITION" });
  });

  it("keeps creator-only actions creator-only", () => {
    const cases: Array<[BetStatus, BetStatus]> = [
      ["DRAFT", "OPEN"],
      ["OPEN", "CLOSED"],
      ["LOCKED", "RESOLVED"],
      ["OPEN", "VOID"],
    ];
    for (const [from, to] of cases) {
      // ADMIN, not just a member: being a room admin is not a licence to run someone's bet.
      const result = canTransition(bet({ status: from, lockedAt: from === "LOCKED" ? AFTER_RECONCILE : null }), to, ADMIN, WHILE_OPEN);
      expect(result, `${from} → ${to} as non-creator`).toMatchObject({ allowed: false, code: "NOT_CREATOR" });
    }
  });
});

describe("guard: no contributions after closesAt", () => {
  it("takes money while OPEN", () => {
    expect(canPlaceContribution(bet({ status: "OPEN" }), WHILE_OPEN)).toEqual({ allowed: true });
  });

  it("rejects money one second after closesAt, by SERVER time, with no job having run", () => {
    const oneSecondLate = new Date(CLOSES.getTime() + 1000);
    const result = canPlaceContribution(bet({ status: "OPEN" }), oneSecondLate);
    expect(result).toMatchObject({ allowed: false, code: "BET_CLOSED" });
  });

  it("takes money in the last millisecond, and not in the first one after", () => {
    expect(canPlaceContribution(bet({ status: "OPEN" }), new Date(CLOSES.getTime() - 1)).allowed).toBe(true);
    expect(canPlaceContribution(bet({ status: "OPEN" }), CLOSES).allowed).toBe(false);
  });

  it("rejects money before opensAt", () => {
    const result = canPlaceContribution(bet({ status: "OPEN" }), BEFORE_OPEN);
    expect(result).toMatchObject({ allowed: false, code: "INVALID_TRANSITION" });
  });

  it("rejects money into an unpublished draft", () => {
    const result = canPlaceContribution(bet({ status: "DRAFT" }), WHILE_OPEN);
    expect(result).toMatchObject({ allowed: false, code: "INVALID_TRANSITION" });
  });

  it("rejects money at every stage from CLOSED onward", () => {
    for (const status of ["CLOSED", "LOCKED", "RESOLVED", "SETTLED", "DISPUTED", "VOID"] as BetStatus[]) {
      const result = canPlaceContribution(bet({ status }), AFTER_CLOSE);
      expect(result, `contribution into ${status}`).toMatchObject({ allowed: false, code: "BET_CLOSED" });
    }
  });
});

describe("guard: reopen is CLOSED → OPEN only, and only before lock", () => {
  it("reopens a manually-closed bet whose closesAt is still in the future", () => {
    expect(canReopen(bet({ status: "CLOSED" }), CREATOR, WHILE_OPEN)).toEqual({ allowed: true });
  });

  it("refuses to reopen a LOCKED pool — its odds are already final", () => {
    const locked = bet({ status: "LOCKED", lockedAt: AFTER_RECONCILE });
    const result = canReopen(locked, CREATOR, AFTER_RECONCILE);
    expect(result).toMatchObject({ allowed: false, code: "INVALID_TRANSITION" });
  });

  it("refuses even when the status was left at CLOSED but lockedAt is set", () => {
    // Defence in depth: lockedAt is the fact that matters, not the status column.
    const lockedButStale = bet({ status: "CLOSED", lockedAt: AFTER_RECONCILE });
    const result = canReopen(lockedButStale, CREATOR, AFTER_RECONCILE);
    expect(result).toMatchObject({ allowed: false, code: "INVALID_TRANSITION" });
  });

  it("refuses a reopen that would close again instantly, unless the deadline moves too", () => {
    const closedByTime = bet({ status: "OPEN" }); // reads CLOSED at AFTER_CLOSE
    expect(canReopen(closedByTime, CREATOR, AFTER_CLOSE)).toMatchObject({
      allowed: false,
      code: "INVALID_TRANSITION",
    });

    const extended = new Date("2026-07-21T00:00:00.000Z");
    expect(canReopen(closedByTime, CREATOR, AFTER_CLOSE, { newClosesAt: extended })).toEqual({ allowed: true });
  });

  it("is the creator's alone", () => {
    expect(canReopen(bet({ status: "CLOSED" }), ADMIN, WHILE_OPEN)).toMatchObject({
      allowed: false,
      code: "NOT_CREATOR",
    });
  });

  it("refuses from any status other than CLOSED", () => {
    for (const status of ["DRAFT", "OPEN", "LOCKED", "RESOLVED", "SETTLED", "DISPUTED", "VOID"] as BetStatus[]) {
      const result = canReopen(bet({ status }), CREATOR, WHILE_OPEN);
      expect(result.allowed, `reopen from ${status}`).toBe(false);
    }
  });
});

describe("guard: a dispute freezes the creator out", () => {
  const disputed = bet({ status: "DISPUTED", disputeWindowEndsAt: DISPUTE_ENDS, lockedAt: AFTER_RECONCILE });

  it("the creator cannot resolve past a freeze", () => {
    const result = canTransition(disputed, "RESOLVED", CREATOR, AFTER_RECONCILE);
    expect(result).toMatchObject({ allowed: false, code: "BET_DISPUTED" });
  });

  it("the creator cannot void past a freeze either — void is the get-out-of-jail card", () => {
    // IDEA.md: void-and-refund is disputable on the same terms, precisely so a creator who
    // dislikes where the pool landed can't use it to walk away from a flag.
    const result = canTransition(disputed, "VOID", CREATOR, AFTER_RECONCILE);
    expect(result).toMatchObject({ allowed: false, code: "BET_DISPUTED" });
  });

  it("stays frozen for the creator even when they are also the room admin", () => {
    // The one that would quietly undo the whole backstop: nobody is sole judge of money
    // they are holding, and wearing an admin hat doesn't change whose money it is.
    expect(canTransition(disputed, "RESOLVED", CREATOR_ADMIN, AFTER_RECONCILE)).toMatchObject({
      allowed: false,
      code: "BET_DISPUTED",
    });
    expect(canTransition(disputed, "VOID", CREATOR_ADMIN, AFTER_RECONCILE)).toMatchObject({
      allowed: false,
      code: "BET_DISPUTED",
    });
  });
});

describe("guard: only a room admin settles a dispute", () => {
  const disputed = bet({ status: "DISPUTED", disputeWindowEndsAt: DISPUTE_ENDS, lockedAt: AFTER_RECONCILE });

  it("an ordinary member cannot reject a dispute", () => {
    expect(canTransition(disputed, "RESOLVED", MEMBER, AFTER_RECONCILE)).toMatchObject({
      allowed: false,
      code: "NOT_ADMIN",
    });
  });

  it("an ordinary member cannot uphold one", () => {
    expect(canTransition(disputed, "VOID", MEMBER, AFTER_RECONCILE)).toMatchObject({
      allowed: false,
      code: "NOT_ADMIN",
    });
  });

  it("an admin can do both", () => {
    expect(canTransition(disputed, "RESOLVED", ADMIN, AFTER_RECONCILE)).toEqual({ allowed: true });
    expect(canTransition(disputed, "VOID", ADMIN, AFTER_RECONCILE)).toEqual({ allowed: true });
  });
});

describe("dispute window", () => {
  const resolved = bet({ status: "RESOLVED", disputeWindowEndsAt: DISPUTE_ENDS, lockedAt: AFTER_RECONCILE });

  it("closes exactly at disputeWindowEndsAt", () => {
    expect(canTransition(resolved, "DISPUTED", MEMBER, new Date(DISPUTE_ENDS.getTime() - 1)).allowed).toBe(true);
    expect(canTransition(resolved, "DISPUTED", MEMBER, DISPUTE_ENDS).allowed).toBe(false);
  });

  it("cannot be disputed once the window has passed", () => {
    expect(canTransition(resolved, "DISPUTED", MEMBER, AFTER_DISPUTE_WINDOW)).toMatchObject({
      allowed: false,
      code: "INVALID_TRANSITION",
    });
  });

  it("cannot be disputed when no window was ever set", () => {
    const noWindow = bet({ status: "RESOLVED", disputeWindowEndsAt: null });
    expect(canTransition(noWindow, "DISPUTED", MEMBER, AFTER_RECONCILE).allowed).toBe(false);
  });
});

describe("lock authorization", () => {
  const closed = bet({ status: "CLOSED" });

  it("is the creator's call before reconcileBy — they're still confirming payments", () => {
    expect(canTransition(closed, "LOCKED", CREATOR, AFTER_CLOSE)).toEqual({ allowed: true });
    expect(canTransition(closed, "LOCKED", MEMBER, AFTER_CLOSE)).toMatchObject({
      allowed: false,
      code: "NOT_CREATOR",
    });
  });

  it("is anyone's to carry out once reconcileBy has passed", () => {
    // The deadline authorizes it: unconfirmed money voids and the odds compute from what's
    // left, deterministically. This is what stops a missed cron run from stranding a bet in
    // CLOSED forever — correctness must never depend on a scheduler having fired.
    expect(canTransition(closed, "LOCKED", MEMBER, AFTER_RECONCILE)).toEqual({ allowed: true });
  });
});

describe("isPendingVoid", () => {
  it("is true for a VOID bet whose window is still open", () => {
    const pending = bet({ status: "VOID", disputeWindowEndsAt: DISPUTE_ENDS });
    expect(isPendingVoid(pending, AFTER_RECONCILE)).toBe(true);
  });

  it("is false once the window has closed", () => {
    const pending = bet({ status: "VOID", disputeWindowEndsAt: DISPUTE_ENDS });
    expect(isPendingVoid(pending, AFTER_DISPUTE_WINDOW)).toBe(false);
  });

  it("is false for a mechanical void with no window (lock-time, no-winner)", () => {
    const mechanical = bet({ status: "VOID", disputeWindowEndsAt: null });
    expect(isPendingVoid(mechanical, AFTER_RECONCILE)).toBe(false);
  });

  it("is false for any non-VOID status", () => {
    const resolved = bet({ status: "RESOLVED", disputeWindowEndsAt: DISPUTE_ENDS });
    expect(isPendingVoid(resolved, AFTER_RECONCILE)).toBe(false);
  });
});

describe("guard: a pending (creator-judgment) void is disputable, a mechanical one never is", () => {
  it("VOID → DISPUTED: a pool member can flag a pending void inside its window", () => {
    const pending = bet({ status: "VOID", disputeWindowEndsAt: DISPUTE_ENDS });
    expect(canTransition(pending, "DISPUTED", MEMBER, AFTER_RECONCILE)).toEqual({ allowed: true });
  });

  it("VOID → DISPUTED: refused once the pending void's window has closed", () => {
    const pending = bet({ status: "VOID", disputeWindowEndsAt: DISPUTE_ENDS });
    expect(canTransition(pending, "DISPUTED", MEMBER, AFTER_DISPUTE_WINDOW)).toMatchObject({
      allowed: false,
      code: "INVALID_TRANSITION",
    });
  });

  it("VOID → DISPUTED: refused for a mechanical void — it's terminal, not disputable", () => {
    const mechanical = bet({ status: "VOID", disputeWindowEndsAt: null });
    expect(canTransition(mechanical, "DISPUTED", MEMBER, AFTER_RECONCILE)).toMatchObject({
      allowed: false,
      code: "INVALID_TRANSITION",
    });
  });

  it("blocks every OTHER move out of a pending void — only DISPUTED escapes VOID's terminality", () => {
    const pending = bet({ status: "VOID", disputeWindowEndsAt: DISPUTE_ENDS });
    for (const to of ["DRAFT", "OPEN", "CLOSED", "LOCKED", "RESOLVED", "SETTLED"] as BetStatus[]) {
      const result = canTransition(pending, to, CREATOR_ADMIN, AFTER_RECONCILE);
      expect(result.allowed, `pending void → ${to}`).toBe(false);
    }
  });
});

describe("isTerminal", () => {
  it("is true for SETTLED and VOID only", () => {
    expect(isTerminal("SETTLED")).toBe(true);
    expect(isTerminal("VOID")).toBe(true);
    for (const status of PRE_SETTLED_STATUSES) {
      expect(isTerminal(status), status).toBe(false);
    }
  });
});
