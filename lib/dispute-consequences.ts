import type { DisputeAgainst } from "@/types/api";

/**
 * The four-cell consequence table for resolving a dispute, in one tested place.
 *
 * A dispute freezes the bet, so the person raising it and the admin ruling on it
 * both need to know, in plain words, what each verdict does to everyone's money
 * BEFORE they act. That copy has to read identically on the raise screen (where a
 * bettor is deciding whether to freeze the pot) and in the admin queue's two confirm
 * dialogs (where the admin is deciding the outcome) — so it lives here once rather
 * than being retyped three times and drifting.
 *
 * The polarity is `dispute.raisedAgainst` (docs/API.md's "Disputes — B7" table):
 *
 *   | raisedAgainst | UPHELD →                          | REJECTED →                      |
 *   | RESOLVED      | VOID, everyone refunded (no rake) | RESOLVED, payouts proceed       |
 *   | VOID          | RESOLVED, the void reversed       | VOID, everyone refunded (no rake)|
 *
 * A **rejected** dispute expires the window for good — a second dispute after a
 * reject gets `INVALID_TRANSITION`, not a fresh freeze (B7). Both reject cells say so.
 */

export interface ConsequenceCell {
  /** The action, in the imperative — a button/heading label. */
  label: string;
  /** One plain sentence: what this does to the pool and to the winner. */
  body: string;
}

export interface DisputeConsequences {
  uphold: ConsequenceCell;
  reject: ConsequenceCell;
}

/**
 * @param raisedAgainst  what the dispute was raised against — decides the polarity.
 * @param winningOutcomeLabel  the resolved winner, or `null` for a bet voided
 *   before a winner was ever called. The copy names it when it has it.
 */
export function disputeConsequences(
  raisedAgainst: DisputeAgainst,
  winningOutcomeLabel: string | null,
): DisputeConsequences {
  const winner = winningOutcomeLabel ?? "the called result";

  if (raisedAgainst === "RESOLVED") {
    return {
      uphold: {
        label: "Void it and refund everyone",
        body: `The result is thrown out. Nobody is paid on ${winner} — the whole pool is refunded at face value, no rake.`,
      },
      reject: {
        label: "Let the result stand",
        body: `${winner} stands as the winner and payouts go ahead. This closes the window for good — nobody can dispute it again.`,
      },
    };
  }

  return {
    uphold: {
      label: "Reverse the call-off",
      body: `The void is overturned — ${winner} stands and payouts go ahead. Nobody is refunded.`,
    },
    reject: {
      label: "Confirm the call-off",
      body: "The call-off stands. Everyone is refunded now at face value, no rake. This closes the window for good — nobody can dispute it again.",
    },
  };
}
