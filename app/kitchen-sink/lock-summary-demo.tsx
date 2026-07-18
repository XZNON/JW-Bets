"use client";

import { useState } from "react";
import { LockSummaryView } from "@/components/lock-summary";
import { Button } from "@/components/ui/button";
import type { LockSummary } from "@/types/api";

/**
 * Rehearses both faces of F5's lock summary — the normal before/after and the
 * voided branch a naive build ships broken — without needing a real lock to
 * happen. "Play the reveal" mirrors `lock-reveal-demo.tsx`'s precedent.
 */
const NORMAL: LockSummary = {
  voidedContributions: [
    { user: { id: "u1", name: "Priya", image: null }, outcome: { id: "o2", label: "Chelsea" }, amountPaise: "200000" },
  ],
  oddsBefore: [
    { outcomeId: "o1", odds: "2.35" },
    { outcomeId: "o2", odds: "4.10" },
    { outcomeId: "o3", odds: "6.60" },
  ],
  oddsAfter: [
    { outcomeId: "o1", odds: "2.11" },
    { outcomeId: "o2", odds: "3.95" },
    { outcomeId: "o3", odds: "7.20" },
  ],
  poolBeforePaise: "4500000",
  poolAfterPaise: "3800000",
};

const VOIDED: LockSummary = {
  voidedContributions: [
    { user: { id: "u1", name: "Priya", image: null }, outcome: { id: "o1", label: "Yes" }, amountPaise: "300000" },
  ],
  oddsBefore: [
    { outcomeId: "o1", odds: "1.90" },
    { outcomeId: "o2", odds: "2.05" },
  ],
  oddsAfter: [
    { outcomeId: "o1", odds: null },
    { outcomeId: "o2", odds: null },
  ],
  poolBeforePaise: "500000",
  poolAfterPaise: "0",
  voided: true,
  voidReason: "SINGLE_BETTOR",
};

const OUTCOMES = [
  { id: "o1", label: "Arsenal" },
  { id: "o2", label: "Chelsea" },
  { id: "o3", label: "Spurs" },
];

const VOID_OUTCOMES = [
  { id: "o1", label: "Yes" },
  { id: "o2", label: "No" },
];

export function LockSummaryDemo() {
  const [justLocked, setJustLocked] = useState(false);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <span className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim">
          Preview (dialog) — before locking
        </span>
        <LockSummaryView summary={NORMAL} outcomes={OUTCOMES} mode="preview" />
      </div>

      <div className="flex flex-col gap-2">
        <span className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim">
          Result (post-commit) — the server's own summary
        </span>
        <LockSummaryView summary={NORMAL} outcomes={OUTCOMES} mode="result" revealing={justLocked} />
        <Button
          size="touch"
          variant="outline"
          className="self-start"
          onClick={() => {
            setJustLocked(false);
            window.requestAnimationFrame(() => window.setTimeout(() => setJustLocked(true), 30));
          }}
        >
          Play the reveal
        </Button>
      </div>

      <div className="flex flex-col gap-2">
        <span className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-sindoor">
          Voided at lock — only one bettor confirmed
        </span>
        <LockSummaryView summary={VOIDED} outcomes={VOID_OUTCOMES} mode="preview" />
      </div>
    </div>
  );
}
