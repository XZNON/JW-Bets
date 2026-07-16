import { describe, it, expect } from "vitest";
import {
  computeOdds,
  computeDecimalOdds,
  computePayouts,
  previewOdds,
  INDICATIVE_STATUSES,
  FINAL_STATUSES,
  type PoolContribution,
  type PoolOutcome,
  type ContributionStatus,
} from "./pool";

function contrib(
  userId: string,
  outcomeId: string,
  amountPaise: bigint,
  status: ContributionStatus = "CONFIRMED",
): PoolContribution {
  return { userId, outcomeId, amountPaise, status };
}

// Deterministic PRNG, same recipe as money.test.ts, so a failure is reproducible.
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ARSENAL_CHELSEA: PoolOutcome[] = [
  { id: "arsenal", label: "Arsenal" },
  { id: "chelsea", label: "Chelsea" },
];

describe("computeDecimalOdds", () => {
  it("is a simple ratio as a display string", () => {
    expect(computeDecimalOdds(2_000_000n, 1_000_000n)).toBe("2.00");
    expect(computeDecimalOdds(1_500_000n, 2_000_000n)).toBe("0.75");
  });

  it("is null when nobody backed the outcome — not a crash, not a divide-by-zero", () => {
    expect(computeDecimalOdds(2_000_000n, 0n)).toBeNull();
  });

  it("rounds half-up using only integer division, never a float", () => {
    // 1/8 = 0.125 exactly. Round-half-up at 2dp -> 0.13, not 0.12.
    expect(computeDecimalOdds(1n, 8n)).toBe("0.13");
    // 4,700,000 / 2,200,000 = 2.1363... -> 2.14
    expect(computeDecimalOdds(4_700_000n, 2_200_000n)).toBe("2.14");
  });
});

describe("computeOdds", () => {
  it("computes pool totals and per-outcome odds from a simple 2-outcome pool", () => {
    const contributions = [
      contrib("dave", "arsenal", 500_000n),
      contrib("sam", "arsenal", 500_000n),
      contrib("priya", "chelsea", 1_000_000n),
    ];

    const result = computeOdds(contributions, ARSENAL_CHELSEA, { includeStatuses: FINAL_STATUSES });

    expect(result.poolPaise).toBe(2_000_000n);
    expect(result.rakePaise).toBe(0n);
    expect(result.distributablePaise).toBe(2_000_000n);

    const arsenal = result.outcomes.find((o) => o.outcomeId === "arsenal")!;
    const chelsea = result.outcomes.find((o) => o.outcomeId === "chelsea")!;

    expect(arsenal.poolPaise).toBe(1_000_000n);
    expect(arsenal.bettorCount).toBe(2);
    expect(arsenal.odds).toBe("2.00");

    expect(chelsea.poolPaise).toBe(1_000_000n);
    expect(chelsea.bettorCount).toBe(1);
    expect(chelsea.odds).toBe("2.00");
  });

  it("is the SAME function for indicative (PENDING+SENT+CONFIRMED) and final (CONFIRMED) odds", () => {
    const contributions = [
      contrib("dave", "arsenal", 500_000n, "CONFIRMED"),
      contrib("sam", "arsenal", 500_000n, "PENDING"),
      contrib("priya", "chelsea", 1_000_000n, "SENT"),
    ];

    const indicative = computeOdds(contributions, ARSENAL_CHELSEA, {
      includeStatuses: INDICATIVE_STATUSES,
    });
    expect(indicative.poolPaise).toBe(2_000_000n);
    expect(indicative.outcomes.find((o) => o.outcomeId === "arsenal")!.poolPaise).toBe(1_000_000n);
    expect(indicative.outcomes.find((o) => o.outcomeId === "chelsea")!.poolPaise).toBe(1_000_000n);

    const final = computeOdds(contributions, ARSENAL_CHELSEA, { includeStatuses: FINAL_STATUSES });
    expect(final.poolPaise).toBe(500_000n); // only dave's CONFIRMED row counts
    expect(final.outcomes.find((o) => o.outcomeId === "arsenal")!.poolPaise).toBe(500_000n);

    const chelseaFinal = final.outcomes.find((o) => o.outcomeId === "chelsea")!;
    expect(chelseaFinal.poolPaise).toBe(0n);
    expect(chelseaFinal.odds).toBeNull(); // nobody's CONFIRMED on Chelsea yet
  });

  it("excludes VOID contributions no matter which statuses are included", () => {
    const contributions = [contrib("dave", "arsenal", 500_000n, "VOID")];
    const result = computeOdds(contributions, ARSENAL_CHELSEA, { includeStatuses: INDICATIVE_STATUSES });
    expect(result.poolPaise).toBe(0n);
  });

  it("takes rake off the distributable pool, and odds reflect it, but per-outcome totals don't", () => {
    const contributions = [
      contrib("dave", "arsenal", 1_000_000n),
      contrib("sam", "chelsea", 1_000_000n),
    ];

    const result = computeOdds(contributions, ARSENAL_CHELSEA, {
      includeStatuses: FINAL_STATUSES,
      rakeBps: 500, // 5%
    });

    expect(result.poolPaise).toBe(2_000_000n);
    expect(result.rakePaise).toBe(100_000n);
    expect(result.distributablePaise).toBe(1_900_000n);

    const arsenal = result.outcomes.find((o) => o.outcomeId === "arsenal")!;
    expect(arsenal.poolPaise).toBe(1_000_000n); // rake doesn't touch the raw pool total
    expect(arsenal.odds).toBe("1.90"); // 1,900,000 / 1,000,000
  });

  it("odds is null for an outcome nobody backed — routine, not an edge case", () => {
    const contributions = [contrib("dave", "arsenal", 1_000_000n)];
    const result = computeOdds(contributions, ARSENAL_CHELSEA, { includeStatuses: FINAL_STATUSES });
    const chelsea = result.outcomes.find((o) => o.outcomeId === "chelsea")!;
    expect(chelsea.poolPaise).toBe(0n);
    expect(chelsea.odds).toBeNull();
  });
});

describe("previewOdds", () => {
  it("shows the pool, odds, and this user's return before/after — the docs/API.md shape", () => {
    const contributions = [
      contrib("dave", "arsenal", 2_000_000n),
      contrib("sam", "chelsea", 2_000_000n),
    ];

    const preview = previewOdds(contributions, ARSENAL_CHELSEA, {
      userId: "priya",
      outcomeId: "chelsea",
      amountPaise: 1_000_000n,
    });

    expect(preview.poolBeforePaise).toBe(4_000_000n);
    expect(preview.poolAfterPaise).toBe(5_000_000n);
    expect(preview.yourStakePaise).toBe(1_000_000n);
    expect(preview.yourTotalOnOutcomePaise).toBe(1_000_000n);

    const chelsea = preview.outcomes.find((o) => o.outcomeId === "chelsea")!;
    expect(chelsea.poolPaise).toBe(3_000_000n);
    expect(chelsea.bettorCount).toBe(2);

    // Projected return is exact here by construction: 5,000,000 * 1,000,000 / 3,000,000.
    expect(preview.projectedReturnPaise).toBe(1_666_666n);
  });

  it("the odds move — oddsBefore differs from oddsAfter, which is the whole point of pari-mutuel", () => {
    const contributions = [
      contrib("dave", "arsenal", 1_000_000n),
      contrib("sam", "chelsea", 1_000_000n),
    ];

    const preview = previewOdds(contributions, ARSENAL_CHELSEA, {
      userId: "priya",
      outcomeId: "chelsea",
      amountPaise: 1_000_000n,
    });

    expect(preview.oddsBefore).toBe("2.00"); // 2,000,000 / 1,000,000 before priya's money
    expect(preview.oddsAfter).toBe("1.50"); // 3,000,000 / 2,000,000 after it
    expect(preview.oddsBefore).not.toBe(preview.oddsAfter);
  });

  it("merges a top-up into the existing position total, per 'Top-ups merge into one position'", () => {
    const contributions = [contrib("priya", "chelsea", 500_000n)];

    const preview = previewOdds(contributions, ARSENAL_CHELSEA, {
      userId: "priya",
      outcomeId: "chelsea",
      amountPaise: 200_000n,
    });

    // ₹5,000 + ₹2,000 is ONE ₹7,000 position, not two.
    expect(preview.yourTotalOnOutcomePaise).toBe(700_000n);
  });

  it("defaults to indicative statuses — a preview only makes sense before lock", () => {
    const contributions = [contrib("dave", "arsenal", 1_000_000n, "PENDING")];

    const preview = previewOdds(contributions, ARSENAL_CHELSEA, {
      userId: "sam",
      outcomeId: "arsenal",
      amountPaise: 1_000_000n,
    });

    expect(preview.poolBeforePaise).toBe(1_000_000n); // dave's PENDING money counts
  });
});

describe("computePayouts", () => {
  it("splits the distributable pool proportionally, exactly, when it divides evenly", () => {
    const contributions = [
      contrib("dave", "arsenal", 300_000n),
      contrib("sam", "arsenal", 700_000n),
      contrib("priya", "chelsea", 500_000n), // backed the loser
    ];

    const result = computePayouts(contributions, "arsenal", {});
    expect(result.kind).toBe("PAYOUT");
    if (result.kind !== "PAYOUT") throw new Error("unreachable");

    expect(result.distributablePaise).toBe(1_500_000n);
    expect(result.rakePaise).toBe(0n);

    const dave = result.payouts.find((p) => p.userId === "dave")!;
    const sam = result.payouts.find((p) => p.userId === "sam")!;
    expect(dave.amountPaise).toBe(450_000n);
    expect(sam.amountPaise).toBe(1_050_000n);
    expect(result.payouts.some((p) => p.userId === "priya")).toBe(false); // lost, no payout row

    const sum = result.payouts.reduce((acc, p) => acc + p.amountPaise, 0n);
    expect(sum).toBe(result.distributablePaise);
  });

  it("uses the largest-remainder method and breaks ties on lowest userId", () => {
    // 3 equal winning stakes (100 each, winningStakeTotal 300) plus 10 on a losing
    // outcome makes the distributable pool 310 -> exact payout is 103.33... each.
    // All three remainders are identical, so the leftover paisa must go to "a", the
    // lowest userId, deterministically.
    const contributions = [
      contrib("c", "win", 100n),
      contrib("a", "win", 100n),
      contrib("b", "win", 100n),
      contrib("d", "lose", 10n),
    ];

    const result = computePayouts(contributions, "win", {});
    expect(result.kind).toBe("PAYOUT");
    if (result.kind !== "PAYOUT") throw new Error("unreachable");

    expect(result.distributablePaise).toBe(310n);

    const byId = Object.fromEntries(result.payouts.map((p) => [p.userId, p.amountPaise]));
    expect(byId.a).toBe(104n);
    expect(byId.b).toBe(103n);
    expect(byId.c).toBe(103n);
    expect(byId.d).toBeUndefined(); // backed the loser, no payout row

    const sum = result.payouts.reduce((acc, p) => acc + p.amountPaise, 0n);
    expect(sum).toBe(310n);
  });

  it("applies rake to the distributable pool but payouts still sum exactly to it", () => {
    const contributions = [
      contrib("dave", "arsenal", 500_000n),
      contrib("sam", "arsenal", 500_000n),
    ];

    const result = computePayouts(contributions, "arsenal", { rakeBps: 1000 }); // 10%
    expect(result.kind).toBe("PAYOUT");
    if (result.kind !== "PAYOUT") throw new Error("unreachable");

    expect(result.rakePaise).toBe(100_000n);
    expect(result.distributablePaise).toBe(900_000n);

    const sum = result.payouts.reduce((acc, p) => acc + p.amountPaise, 0n);
    expect(sum).toBe(900_000n);
  });

  // --- Edge-case table from .agent/PLAN.md ---

  it("nobody backed the winning outcome -> VOID, refund everyone, rake ignored", () => {
    const contributions = [
      contrib("dave", "arsenal", 500_000n),
      contrib("sam", "arsenal", 300_000n),
    ];

    // "chelsea" is a real outcome in the bet, but nobody put money on it.
    const result = computePayouts(contributions, "chelsea", { rakeBps: 1000 });
    expect(result.kind).toBe("VOID");
    if (result.kind !== "VOID") throw new Error("unreachable");
    expect(result.reason).toBe("NOBODY_BACKED_WINNER");

    const dave = result.refunds.find((r) => r.userId === "dave")!;
    const sam = result.refunds.find((r) => r.userId === "sam")!;
    // Refunds are face value — rake is NEVER taken on a refund.
    expect(dave.amountPaise).toBe(500_000n);
    expect(sam.amountPaise).toBe(300_000n);
  });

  it("only one outcome had money and it wins -> everyone gets stake back minus rake, NOT void", () => {
    const contributions = [
      contrib("dave", "arsenal", 500_000n),
      contrib("sam", "arsenal", 500_000n),
    ];

    const result = computePayouts(contributions, "arsenal", { rakeBps: 1000 }); // 10%
    expect(result.kind).toBe("PAYOUT"); // legal, dull — not a void
    if (result.kind !== "PAYOUT") throw new Error("unreachable");

    const dave = result.payouts.find((p) => p.userId === "dave")!;
    const sam = result.payouts.find((p) => p.userId === "sam")!;
    expect(dave.amountPaise).toBe(450_000n); // 500,000 minus a 10% share of rake
    expect(sam.amountPaise).toBe(450_000n);
  });

  it("winning pool equals the whole pool -> same as above, still a plain payout", () => {
    const contributions = [
      contrib("dave", "arsenal", 200_000n),
      contrib("sam", "arsenal", 300_000n),
      contrib("priya", "arsenal", 500_000n),
    ];

    const result = computePayouts(contributions, "arsenal", {});
    expect(result.kind).toBe("PAYOUT");
    if (result.kind !== "PAYOUT") throw new Error("unreachable");
    const sum = result.payouts.reduce((acc, p) => acc + p.amountPaise, 0n);
    expect(sum).toBe(result.distributablePaise);
    expect(result.distributablePaise).toBe(1_000_000n); // no rake -> everyone whole
  });

  it("one bettor total -> refund, a pool of one isn't a bet", () => {
    const contributions = [
      contrib("dave", "arsenal", 500_000n),
      contrib("dave", "arsenal", 200_000n), // a top-up, still the same single bettor
    ];

    const result = computePayouts(contributions, "arsenal", { rakeBps: 1000 });
    expect(result.kind).toBe("VOID");
    if (result.kind !== "VOID") throw new Error("unreachable");
    expect(result.reason).toBe("SINGLE_BETTOR");
    expect(result.refunds).toEqual([{ userId: "dave", amountPaise: 700_000n }]);
  });

  it("all contributions void at lock -> VOID, nothing to refund", () => {
    const contributions = [
      contrib("dave", "arsenal", 500_000n, "VOID"),
      contrib("sam", "chelsea", 300_000n, "VOID"),
    ];

    const result = computePayouts(contributions, "arsenal", {});
    expect(result.kind).toBe("VOID");
    if (result.kind !== "VOID") throw new Error("unreachable");
    expect(result.reason).toBe("NO_CONFIRMED_CONTRIBUTIONS");
    expect(result.refunds).toEqual([]);
  });

  it("ignores non-CONFIRMED rows entirely, even if that changes who counts as a bettor", () => {
    const contributions = [
      contrib("dave", "arsenal", 500_000n, "CONFIRMED"),
      contrib("sam", "arsenal", 500_000n, "PENDING"), // never paid, shouldn't count
    ];

    const result = computePayouts(contributions, "arsenal", {});
    // Only dave is a CONFIRMED bettor -> pool of one -> refund, not a 2-way split.
    expect(result.kind).toBe("VOID");
    if (result.kind !== "VOID") throw new Error("unreachable");
    expect(result.reason).toBe("SINGLE_BETTOR");
  });
});

describe("no float ever enters the math", () => {
  it("every amount field is a bigint", () => {
    const contributions = [contrib("dave", "arsenal", 500_000n), contrib("sam", "chelsea", 500_000n)];

    const odds = computeOdds(contributions, ARSENAL_CHELSEA, { includeStatuses: FINAL_STATUSES });
    expect(typeof odds.poolPaise).toBe("bigint");
    expect(typeof odds.rakePaise).toBe("bigint");
    expect(typeof odds.distributablePaise).toBe("bigint");
    expect(typeof odds.outcomes[0].poolPaise).toBe("bigint");

    const preview = previewOdds(contributions, ARSENAL_CHELSEA, {
      userId: "priya",
      outcomeId: "arsenal",
      amountPaise: 100_000n,
    });
    expect(typeof preview.poolBeforePaise).toBe("bigint");
    expect(typeof preview.projectedReturnPaise).toBe("bigint");

    const payouts = computePayouts(contributions, "arsenal", {});
    if (payouts.kind === "PAYOUT") {
      expect(typeof payouts.distributablePaise).toBe("bigint");
      for (const p of payouts.payouts) expect(typeof p.amountPaise).toBe("bigint");
    }
  });

  it("survives stakes beyond Number.MAX_SAFE_INTEGER without losing a paisa", () => {
    const huge = 9_007_199_254_740_993n; // MAX_SAFE_INTEGER + 2
    expect(huge > BigInt(Number.MAX_SAFE_INTEGER)).toBe(true);

    const contributions = [contrib("dave", "arsenal", huge), contrib("sam", "arsenal", huge)];
    const result = computePayouts(contributions, "arsenal", {});
    expect(result.kind).toBe("PAYOUT");
    if (result.kind !== "PAYOUT") throw new Error("unreachable");

    expect(result.distributablePaise).toBe(huge * 2n);
    const sum = result.payouts.reduce((acc, p) => acc + p.amountPaise, 0n);
    expect(sum).toBe(result.distributablePaise);
  });
});

describe("property: sum(payouts) === distributable, exactly, over random pools", () => {
  function randomPool(rand: () => number, trial: number) {
    const bettorCount = 1 + Math.floor(rand() * 30); // 1..30
    const outcomeCount = 2 + Math.floor(rand() * 5); // 2..6
    const outcomes: PoolOutcome[] = Array.from({ length: outcomeCount }, (_, i) => ({ id: `o${i}` }));

    const contributions: PoolContribution[] = [];
    for (let i = 0; i < bettorCount; i++) {
      const outcome = outcomes[Math.floor(rand() * outcomeCount)];
      const stakeRupees = 1 + Math.floor(rand() * 1_000_000);
      contributions.push(
        contrib(`u${trial}_${i}`, outcome.id, BigInt(stakeRupees) * 100n, "CONFIRMED"),
      );
    }

    const rakeBps = rand() < 0.5 ? 0 : Math.floor(rand() * 10_000);
    const winningOutcome = outcomes[Math.floor(rand() * outcomeCount)];

    return { outcomes, contributions, rakeBps, winningOutcomeId: winningOutcome.id };
  }

  it("holds across 500 randomly generated pools, varying bettors, outcomes, stakes and rake", () => {
    const rand = mulberry32(20260716);

    for (let trial = 0; trial < 500; trial++) {
      const { contributions, rakeBps, winningOutcomeId } = randomPool(rand, trial);
      const result = computePayouts(contributions, winningOutcomeId, { rakeBps });

      if (result.kind === "PAYOUT") {
        const sum = result.payouts.reduce((acc, p) => acc + p.amountPaise, 0n);
        expect(sum).toBe(result.distributablePaise);
        for (const p of result.payouts) {
          expect(p.amountPaise).toBeGreaterThanOrEqual(0n);
        }
      } else {
        // Void: everyone who was actually CONFIRMED gets made whole, rake or not.
        const confirmedTotal = contributions.reduce((acc, c) => acc + c.amountPaise, 0n);
        const refundTotal = result.refunds.reduce((acc, r) => acc + r.amountPaise, 0n);
        expect(refundTotal).toBe(confirmedTotal);
      }
    }
  });
});
