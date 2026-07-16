import { describe, expect, it } from "vitest";
import { BET_DETAIL } from "./data";

/**
 * A screen reviewed against fixture odds that don't equal distributable /
 * outcomePool is a screen reviewed against a lie — and this app's whole thesis
 * is honesty about numbers (CLAUDE.md). These fixtures are computed through
 * `lib/pool.ts`, but this file re-derives every check from BigInt arithmetic
 * written fresh here, so a wiring bug in `mocks/data.ts` (wrong outcome index,
 * a contribution mapped to the wrong bet) still gets caught rather than the
 * test and the fixture sharing the same blind spot.
 */

/** `lib/pool.ts`'s round-half-up, reimplemented independently for the check. */
function expectedOdds(distributablePaise: bigint, stakePaise: bigint): string | null {
  if (stakePaise <= 0n) return null;
  const scale = 100n;
  const numerator = distributablePaise * scale;
  const rounded = (2n * numerator + stakePaise) / (2n * stakePaise);
  const whole = rounded / scale;
  const frac = rounded % scale;
  return `${whole}.${frac.toString().padStart(2, "0")}`;
}

describe("mocks/data.ts bet-detail fixtures", () => {
  for (const [id, bet] of Object.entries(BET_DETAIL)) {
    describe(`${id} — ${bet.title} (${bet.status})`, () => {
      it("outcome pools sum to pool.totalPaise", () => {
        const sum = bet.outcomes.reduce((total, o) => total + BigInt(o.poolPaise), 0n);
        expect(sum).toBe(BigInt(bet.pool.totalPaise));
      });

      it("distributable + rake equals the total", () => {
        expect(BigInt(bet.pool.distributablePaise) + BigInt(bet.pool.rakePaise)).toBe(
          BigInt(bet.pool.totalPaise)
        );
      });

      it("each position's contributions sum to its totals", () => {
        for (const outcome of bet.outcomes) {
          for (const position of outcome.positions) {
            let total = 0n;
            let confirmed = 0n;
            for (const c of position.contributions) {
              const amt = BigInt(c.amountPaise);
              if (c.status !== "VOID") total += amt;
              if (c.status === "CONFIRMED") confirmed += amt;
            }
            expect(BigInt(position.totalPaise)).toBe(total);
            expect(BigInt(position.confirmedPaise)).toBe(confirmed);
            expect(BigInt(position.outstandingPaise)).toBe(total - confirmed);
          }
        }
      });

      it("positions on each outcome sum to the outcome's pool, on the same basis as `provisional`", () => {
        for (const outcome of bet.outcomes) {
          const basis = bet.provisional
            ? (p: (typeof outcome.positions)[number]) =>
                p.contributions
                  .filter((c) => c.status !== "VOID")
                  .reduce((s, c) => s + BigInt(c.amountPaise), 0n)
            : (p: (typeof outcome.positions)[number]) => BigInt(p.confirmedPaise);

          const sum = outcome.positions.reduce((total, p) => total + basis(p), 0n);
          expect(sum).toBe(BigInt(outcome.poolPaise));
        }
      });

      it("each outcome's odds string matches distributable / pool, independently recomputed", () => {
        for (const outcome of bet.outcomes) {
          const expected = expectedOdds(BigInt(bet.pool.distributablePaise), BigInt(outcome.poolPaise));
          expect(outcome.odds).toBe(expected);
        }
      });

      it("sum(payouts) equals distributablePaise exactly, when payouts exist", () => {
        if (bet.payouts.length === 0) return;
        const sum = bet.payouts.reduce((total, p) => total + BigInt(p.amountPaise), 0n);
        expect(sum).toBe(BigInt(bet.pool.distributablePaise));
      });

      it("myOutstandingPaise is null iff there are no positions, never a hollow 0", () => {
        if (bet.myPositions.length === 0) {
          expect(bet.myOutstandingPaise).toBeNull();
        } else {
          expect(bet.myOutstandingPaise).not.toBeNull();
        }
      });
    });
  }

  it("a DRAFT is absent from BET_DETAIL for anyone but its creator's own lookup — no NOT_FOUND leak of content", () => {
    // clx0bet00098 is Sam's draft; it's present in the map (mocks/api.ts enforces
    // NOT_FOUND at the API layer), but its shape must still mark isCreator false
    // for the current user so that enforcement has something to key off.
    const samsDraft = BET_DETAIL["clx0bet00098"];
    expect(samsDraft.status).toBe("DRAFT");
    expect(samsDraft.isCreator).toBe(false);
  });

  it("the current user's own draft is marked isCreator", () => {
    const daveDraft = BET_DETAIL["clx0bet00099"];
    expect(daveDraft.status).toBe("DRAFT");
    expect(daveDraft.isCreator).toBe(true);
  });
});
