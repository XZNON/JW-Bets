import { describe, it, expect } from "vitest";
import { disputeConsequences } from "./dispute-consequences";

/**
 * The four cells of docs/API.md's dispute table, one assertion each: every cell
 * must name the right END STATE, because this is the copy that tells a bettor
 * (raise screen) and an admin (queue) what a verdict does to real money before
 * they commit to it. A cell that says the wrong thing is worse than no copy.
 */
describe("disputeConsequences", () => {
  it("RESOLVED + uphold → void and refund at face value, no rake", () => {
    const { uphold } = disputeConsequences("RESOLVED", "Arsenal");
    expect(uphold.body).toMatch(/thrown out/i);
    expect(uphold.body).toMatch(/refunded/i);
    expect(uphold.body).toMatch(/no rake/i);
    // Names the winner nobody gets paid on.
    expect(uphold.body).toContain("Arsenal");
  });

  it("RESOLVED + reject → result stands, payouts proceed, window closes for good", () => {
    const { reject } = disputeConsequences("RESOLVED", "Arsenal");
    expect(reject.body).toMatch(/stands/i);
    expect(reject.body).toMatch(/payouts go ahead/i);
    expect(reject.body).toMatch(/closes the window for good/i);
    expect(reject.body).toContain("Arsenal");
  });

  it("VOID + uphold → the void is reversed, no refunds", () => {
    const { uphold } = disputeConsequences("VOID", "Late");
    expect(uphold.body).toMatch(/overturned|reversed/i);
    expect(uphold.body).toMatch(/no(body is)? refund/i);
    expect(uphold.body).toContain("Late");
  });

  it("VOID + reject → the void stands, everyone refunded now, window closes for good", () => {
    const { reject } = disputeConsequences("VOID", "Late");
    expect(reject.body).toMatch(/call-off stands/i);
    expect(reject.body).toMatch(/refunded now/i);
    expect(reject.body).toMatch(/no rake/i);
    expect(reject.body).toMatch(/closes the window for good/i);
  });

  it("falls back to a generic winner phrase when no outcome label is known", () => {
    const { uphold, reject } = disputeConsequences("RESOLVED", null);
    expect(uphold.body).toContain("the called result");
    expect(reject.body).toContain("the called result");
  });

  it("every cell has an imperative label", () => {
    for (const against of ["RESOLVED", "VOID"] as const) {
      const c = disputeConsequences(against, "X");
      expect(c.uphold.label.length).toBeGreaterThan(0);
      expect(c.reject.label.length).toBeGreaterThan(0);
    }
  });
});
