import { describe, expect, it } from "vitest";
import { buildLockPreview } from "@/app/rooms/[slug]/bets/[betId]/reconcile/lock-preview";
import { BET_DETAIL, buildMockReconcileView, lockMockBet } from "./data";

/**
 * F5's whole trust argument in two assertions: the client's pre-commit preview
 * (`buildLockPreview`) and the server's post-commit `lockSummary` (`lockMockBet`,
 * this file's stand-in for `POST /lock`) are computed independently — from the
 * same `@/lib/pool` primitives, but never sharing code — and still agree.
 *
 * The preview is read BEFORE `lockMockBet` runs, in every case: `lockMockBet`
 * mutates the shared seed (that's the whole point — it's replaying what a real
 * `POST /lock` does), so a fixture must never be re-read for its "as-seeded"
 * shape after this file has already locked it.
 */
describe("buildLockPreview agrees with the mock lock endpoint", () => {
  it.each(["clx0bet00008", "clx0bet00009"])("%s", (betId) => {
    const reconcile = buildMockReconcileView(betId);
    const outcomes = BET_DETAIL[betId].outcomes.map((o) => ({ id: o.id, label: o.label }));
    const preview = buildLockPreview(reconcile.rows, outcomes, 0);

    if (betId === "clx0bet00009") {
      // The small SINGLE_BETTOR rehearsal: one CONFIRMED bettor, one still SENT.
      // Locking as-seeded voids the SENT row and leaves a pool of one.
      expect(preview.voided).toBe(true);
      expect(preview.voidReason).toBe("SINGLE_BETTOR");
    }

    const { lockSummary } = lockMockBet(betId);
    expect(lockSummary).toEqual(preview);
  });
});
