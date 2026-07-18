import { describe, it, expect } from "vitest";
import {
  computeLeaderboard,
  computeHistory,
  computeReputation,
  formatPct,
  humanizeHours,
  type BetFacts,
  type BetFactPosition,
  type BetFactPayout,
  type MemberRef,
} from "./stats";

/* -------------------------------------------------------------------------- */
/* Builders — keep the fixtures readable                                      */
/* -------------------------------------------------------------------------- */

function pos(userId: string, outcomeId: string, stakePaise: bigint, outcomeLabel = outcomeId): BetFactPosition {
  return { userId, outcomeId, outcomeLabel, stakePaise };
}

function pay(
  userId: string,
  amountPaise: bigint,
  opts: { kind?: "WIN" | "REFUND"; status?: "PENDING" | "SENT" | "CONFIRMED"; confirmedAt?: Date } = {},
): BetFactPayout {
  return {
    userId,
    amountPaise,
    kind: opts.kind ?? "WIN",
    status: opts.status ?? "CONFIRMED",
    confirmedAt: opts.confirmedAt ?? new Date("2026-07-22T08:00:00.000Z"),
  };
}

function bet(overrides: Partial<BetFacts> & Pick<BetFacts, "betId">): BetFacts {
  return {
    title: overrides.title ?? overrides.betId,
    status: "SETTLED",
    creatorId: "creator",
    resolvedAt: new Date("2026-07-22T00:00:00.000Z"),
    winningOutcomeId: null,
    positions: [],
    payouts: [],
    ...overrides,
  };
}

const MEMBERS: MemberRef[] = [
  { id: "sam", name: "Sam", image: null },
  { id: "dev", name: "Dev", image: null },
  { id: "amy", name: "Amy", image: null },
];

/* -------------------------------------------------------------------------- */
/* Acceptance test 1 — leaderboard ties exactly to the payout rows            */
/* -------------------------------------------------------------------------- */

describe("computeLeaderboard — ties to payout rows", () => {
  it("net/returned equal the payout rows fed in, and a raked bet's net sums to -rake", () => {
    // Sam + Dev each stake 5000_00; Amy nobody. Winner outcome A (Sam). 5% rake on a
    // 10000_00 pool = 500_00 rake, distributable 9500_00 all to Sam.
    const b = bet({
      betId: "b1",
      title: "Raked bet",
      winningOutcomeId: "A",
      positions: [pos("sam", "A", 500000n), pos("dev", "B", 500000n)],
      payouts: [pay("sam", 950000n)],
    });

    const rows = computeLeaderboard([b], MEMBERS);
    const sam = rows.find((r) => r.user.id === "sam")!;
    const dev = rows.find((r) => r.user.id === "dev")!;

    expect(sam.returnedPaise).toBe(950000n);
    expect(sam.stakedPaise).toBe(500000n);
    expect(sam.netPaise).toBe(450000n);
    expect(dev.returnedPaise).toBe(0n);
    expect(dev.netPaise).toBe(-500000n);

    // The whole pool minus what came back is exactly the rake.
    const totalNet = rows.reduce((s, r) => s + r.netPaise, 0n);
    expect(totalNet).toBe(-50000n);
  });
});

/* -------------------------------------------------------------------------- */
/* Acceptance test 2 — non-settled bets contribute nothing                    */
/* -------------------------------------------------------------------------- */

describe("only SETTLED money counts", () => {
  const settled = bet({
    betId: "s1",
    winningOutcomeId: "A",
    positions: [pos("sam", "A", 300000n), pos("dev", "B", 300000n)],
    payouts: [pay("sam", 600000n)],
  });

  // These must be invisible to every aggregation, whatever payout/position rows they carry.
  const noise: BetFacts[] = [
    bet({ betId: "v1", status: "VOID", positions: [pos("dev", "A", 999999n)], payouts: [pay("dev", 999999n, { kind: "REFUND" })] }),
    bet({ betId: "d1", status: "DISPUTED", winningOutcomeId: "A", positions: [pos("amy", "A", 888888n)], payouts: [pay("amy", 888888n)] }),
    bet({ betId: "r1", status: "RESOLVED", winningOutcomeId: "A", positions: [pos("sam", "A", 777777n)], payouts: [] }),
  ];

  it("leaderboard is identical with and without the non-settled bets", () => {
    const withoutNoise = computeLeaderboard([settled], MEMBERS);
    const withNoise = computeLeaderboard([settled, ...noise], MEMBERS);
    expect(withNoise).toEqual(withoutNoise);
  });

  it("history is identical with and without the non-settled bets", () => {
    expect(computeHistory([settled, ...noise], "dev")).toEqual(computeHistory([settled], "dev"));
    expect(computeHistory([settled, ...noise], "amy")).toEqual(computeHistory([settled], "amy"));
  });

  it("a REFUND-kind payout never inflates returns", () => {
    const rows = computeLeaderboard([settled, ...noise], MEMBERS);
    const dev = rows.find((r) => r.user.id === "dev")!;
    expect(dev.returnedPaise).toBe(0n); // the 999999 REFUND on the VOID bet is gone
  });
});

/* -------------------------------------------------------------------------- */
/* betsPlaced / betsWon                                                       */
/* -------------------------------------------------------------------------- */

describe("betsPlaced excludes a bettor voided at lock", () => {
  it("a user with no confirmed stake on a settled bet did not place it", () => {
    // Dev holds no position (fully voided at lock → dropped upstream, so absent here).
    const b = bet({
      betId: "b1",
      winningOutcomeId: "A",
      positions: [pos("sam", "A", 500000n)],
      payouts: [pay("sam", 500000n)],
    });
    const rows = computeLeaderboard([b], MEMBERS);
    const dev = rows.find((r) => r.user.id === "dev")!;
    expect(dev.betsPlaced).toBe(0);
    expect(dev.betsWon).toBe(0);
    expect(dev.winRatePct).toBe("0.0");

    const sam = rows.find((r) => r.user.id === "sam")!;
    expect(sam.betsPlaced).toBe(1);
    expect(sam.betsWon).toBe(1);
    expect(sam.winRatePct).toBe("100.0");
  });
});

/* -------------------------------------------------------------------------- */
/* Hedger — position on both sides of one bet                                 */
/* -------------------------------------------------------------------------- */

describe("hedger holding both outcomes", () => {
  // Sam backs A (200_00) and B (300_00) on the same bet; A wins; payout 450_00.
  const b = bet({
    betId: "hedge",
    title: "Hedge",
    winningOutcomeId: "A",
    positions: [pos("sam", "A", 20000n, "Arsenal"), pos("sam", "B", 30000n, "Chelsea")],
    payouts: [pay("sam", 45000n)],
  });

  it("history attributes the whole payout to the winning position only", () => {
    const entries = computeHistory([b], "sam");
    expect(entries).toHaveLength(2);

    const winning = entries.find((e) => e.outcome.id === "A")!;
    const losing = entries.find((e) => e.outcome.id === "B")!;
    expect(winning.won).toBe(true);
    expect(winning.returnedPaise).toBe(45000n);
    expect(winning.netPaise).toBe(25000n);
    expect(losing.won).toBe(false);
    expect(losing.returnedPaise).toBe(0n);
    expect(losing.netPaise).toBe(-30000n);
    expect(winning.outcome.label).toBe("Arsenal");
  });

  it("leaderboard nets the hedger correctly: 450_00 back on 500_00 staked", () => {
    const rows = computeLeaderboard([b], MEMBERS);
    const sam = rows.find((r) => r.user.id === "sam")!;
    expect(sam.stakedPaise).toBe(50000n);
    expect(sam.returnedPaise).toBe(45000n);
    expect(sam.netPaise).toBe(-5000n);
    expect(sam.betsPlaced).toBe(1); // one bet, not two
    expect(sam.betsWon).toBe(1);
  });
});

/* -------------------------------------------------------------------------- */
/* biggestWin / worstCall selection + null cases                             */
/* -------------------------------------------------------------------------- */

describe("biggestWin / worstCall", () => {
  it("picks the max positive net and min negative net across bets", () => {
    const win1 = bet({
      betId: "w1",
      title: "Small win",
      winningOutcomeId: "A",
      positions: [pos("sam", "A", 100000n)],
      payouts: [pay("sam", 130000n)], // +30_000
    });
    const win2 = bet({
      betId: "w2",
      title: "Big win",
      winningOutcomeId: "A",
      positions: [pos("sam", "A", 100000n)],
      payouts: [pay("sam", 180000n)], // +80_000
    });
    const loss = bet({
      betId: "l1",
      title: "Bad call",
      winningOutcomeId: "A",
      positions: [pos("sam", "B", 45000n)],
      payouts: [], // -45_000
    });

    const rows = computeLeaderboard([win1, win2, loss], MEMBERS);
    const sam = rows.find((r) => r.user.id === "sam")!;
    expect(sam.biggestWinPaise).toBe(80000n);
    expect(sam.biggestWin).toEqual({ betId: "w2", title: "Big win" });
    expect(sam.worstCallPaise).toBe(-45000n);
    expect(sam.worstCall).toEqual({ betId: "l1", title: "Bad call" });
  });

  it("both null when there is no positive win and no negative call", () => {
    // Break exactly even: staked 100_00, returned 100_00.
    const b = bet({
      betId: "even",
      winningOutcomeId: "A",
      positions: [pos("sam", "A", 100000n)],
      payouts: [pay("sam", 100000n)],
    });
    const rows = computeLeaderboard([b], MEMBERS);
    const sam = rows.find((r) => r.user.id === "sam")!;
    expect(sam.biggestWinPaise).toBeNull();
    expect(sam.biggestWin).toBeNull();
    expect(sam.worstCallPaise).toBeNull();
    expect(sam.worstCall).toBeNull();
  });
});

/* -------------------------------------------------------------------------- */
/* Ranking + tie-break determinism                                            */
/* -------------------------------------------------------------------------- */

describe("rank ordering and tie-breaks", () => {
  it("sorts by net desc, then lower staked first, then userId", () => {
    // dev: +200 on 300 staked; sam: +200 on 100 staked (same profit, less money → higher).
    const bDev = bet({
      betId: "bd",
      winningOutcomeId: "A",
      positions: [pos("dev", "A", 30000n)],
      payouts: [pay("dev", 50000n)],
    });
    const bSam = bet({
      betId: "bs",
      winningOutcomeId: "A",
      positions: [pos("sam", "A", 10000n)],
      payouts: [pay("sam", 30000n)],
    });

    const rows = computeLeaderboard([bDev, bSam], MEMBERS);
    // Sam and Dev both net +20_000; Sam staked less → rank 1. Amy (0) last.
    expect(rows.map((r) => r.user.id)).toEqual(["sam", "dev", "amy"]);
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3]);
  });

  it("every member appears with zeros when nobody has bet", () => {
    const rows = computeLeaderboard([], MEMBERS);
    expect(rows).toHaveLength(3);
    for (const r of rows) {
      expect(r.netPaise).toBe(0n);
      expect(r.betsPlaced).toBe(0);
      expect(r.winRatePct).toBe("0.0");
    }
    // Pure userId tie-break among all-zero rows: sam < dev < amy alphabetically... by id.
    expect(rows.map((r) => r.user.id)).toEqual(["amy", "dev", "sam"]);
  });
});

/* -------------------------------------------------------------------------- */
/* Formatting                                                                 */
/* -------------------------------------------------------------------------- */

describe("formatPct", () => {
  it("one decimal, rounded", () => {
    expect(formatPct(9, 14)).toBe("64.3");
    expect(formatPct(1, 3)).toBe("33.3");
    expect(formatPct(2, 3)).toBe("66.7");
    expect(formatPct(14, 14)).toBe("100.0");
  });
  it("zero denominator is 0.0, never NaN", () => {
    expect(formatPct(0, 0)).toBe("0.0");
  });
});

describe("humanizeHours buckets", () => {
  it("under an hour", () => {
    expect(humanizeHours(0.5)).toBe("under an hour");
  });
  it("hours below a day", () => {
    expect(humanizeHours(1)).toBe("about 1 hour");
    expect(humanizeHours(5.4)).toBe("about 5 hours");
  });
  it("days beyond", () => {
    expect(humanizeHours(24)).toBe("about 1 day");
    expect(humanizeHours(51.4)).toBe("about 2 days");
  });
});

/* -------------------------------------------------------------------------- */
/* Reputation                                                                 */
/* -------------------------------------------------------------------------- */

describe("computeReputation", () => {
  const noDisputes = { against: 0, upheld: 0 };

  it("counts non-draft as created, settled subset, and avg payout from fixed dates", () => {
    const resolvedAt = new Date("2026-07-20T00:00:00.000Z");
    const settled = bet({
      betId: "b1",
      status: "SETTLED",
      resolvedAt,
      payouts: [
        pay("x", 100n, { confirmedAt: new Date("2026-07-20T02:00:00.000Z") }),
        pay("y", 100n, { confirmedAt: new Date("2026-07-22T03:24:00.000Z") }), // last confirm: 51.4h later
      ],
    });
    const openish = bet({ betId: "b2", status: "RESOLVED", payouts: [] });
    const draft = bet({ betId: "b3", status: "DRAFT" });

    const stats = computeReputation([settled, openish, draft], noDisputes, 0);
    expect(stats.betsCreated).toBe(2); // draft excluded
    expect(stats.betsSettled).toBe(1);
    expect(stats.settledPct).toBe("50.0");
    expect(stats.avgPayoutHours).toBe("51.4");
    expect(stats.avgPayoutLabel).toBe("about 2 days");
  });

  it("null payout stats and 0.0 pct when nothing has settled", () => {
    const stats = computeReputation([bet({ betId: "b1", status: "RESOLVED" })], noDisputes, 3);
    expect(stats.betsSettled).toBe(0);
    expect(stats.settledPct).toBe("0.0");
    expect(stats.avgPayoutHours).toBeNull();
    expect(stats.avgPayoutLabel).toBeNull();
    expect(stats.outstandingPayoutCount).toBe(3);
  });

  it("passes dispute counts through", () => {
    const stats = computeReputation([bet({ betId: "b1", status: "VOID" })], { against: 2, upheld: 1 }, 0);
    expect(stats.betsCreated).toBe(1); // VOID counts as created...
    expect(stats.betsSettled).toBe(0); // ...but not settled
    expect(stats.disputesAgainst).toBe(2);
    expect(stats.disputesUpheld).toBe(1);
  });
});

/* -------------------------------------------------------------------------- */
/* Paise stay bigint end to end                                               */
/* -------------------------------------------------------------------------- */

describe("all paise are bigint", () => {
  it("no leaderboard or history money field is a number", () => {
    const b = bet({
      betId: "b1",
      winningOutcomeId: "A",
      positions: [pos("sam", "A", 100000n)],
      payouts: [pay("sam", 150000n)],
    });
    const row = computeLeaderboard([b], MEMBERS).find((r) => r.user.id === "sam")!;
    for (const v of [row.netPaise, row.stakedPaise, row.returnedPaise, row.biggestWinPaise]) {
      expect(typeof v).toBe("bigint");
    }
    const entry = computeHistory([b], "sam")[0];
    for (const v of [entry.stakedPaise, entry.returnedPaise, entry.netPaise]) {
      expect(typeof v).toBe("bigint");
    }
  });
});
