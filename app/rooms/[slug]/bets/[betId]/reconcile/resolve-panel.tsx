"use client";

import { useState } from "react";
import { Odds } from "@/components/odds";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { resolveBet, type MockScenario } from "@/mocks/api";
import { isApiError, type BetDetail } from "@/types/api";
import { ConfirmDialog } from "./confirm-dialog";

/**
 * `LOCKED → RESOLVED`. Provisional — it opens the 24h dispute window, so the
 * dialog spells out the money before the creator taps: how much, to how many
 * people, and that anyone can freeze it for a day. The resolution criteria the
 * creator themselves wrote ships back to them, verbatim — their own bar to clear.
 */
export interface ResolvePanelProps {
  bet: BetDetail;
  scenario: MockScenario;
  onResolved: (bet: BetDetail) => void;
  /** The bet read DISPUTED mid-flow — someone else has to settle it now. */
  onBetDisputed: () => void;
}

export function ResolvePanel({ bet, scenario, onResolved, onBetDisputed }: ResolvePanelProps) {
  const [outcomeId, setOutcomeId] = useState<string | null>(null);
  const outcomes = [...bet.outcomes].sort((a, b) => a.sortOrder - b.sortOrder);
  const selected = outcomes.find((o) => o.id === outcomeId) ?? null;

  async function onConfirm() {
    if (!outcomeId) return;
    try {
      const updated = await resolveBet(bet.id, outcomeId);
      onResolved(updated);
    } catch (err) {
      if (isApiError(err) && err.code === "BET_DISPUTED") {
        onBetDisputed();
        return;
      }
      throw err;
    }
  }

  const winners = selected?.bettorCount ?? 0;
  const payout = selected ? BigInt(bet.pool.distributablePaise) : 0n;

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <span className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim">
          What you said would settle it
        </span>
        <blockquote className="rounded-md border-l-2 border-rule-strong bg-panel/40 py-2.5 pl-3.5 font-sans text-sm leading-relaxed text-bone">
          {bet.resolutionCriteria}
        </blockquote>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim">
          Who won
        </legend>
        {outcomes.map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => setOutcomeId(o.id)}
            aria-pressed={outcomeId === o.id}
            className={cn(
              "flex min-h-11 items-center justify-between gap-3 rounded-md border px-3 py-2 text-left transition-colors",
              outcomeId === o.id ? "border-bone bg-panel-high" : "border-rule bg-panel",
            )}
          >
            <span className="min-w-0 flex-1 truncate font-sans text-sm text-bone">{o.label}</span>
            <span className="shrink-0 font-sans text-xs text-chalk-dim">{o.bettorCount} in</span>
            <Odds value={o.odds} tone="bone" size="sm" className="rule-solid" />
          </button>
        ))}
      </fieldset>

      <ConfirmDialog
        trigger={
          <Button type="button" size="touch" className="w-full" disabled={!outcomeId}>
            {selected ? `Resolve — ${selected.label} won` : "Pick a winner first"}
          </Button>
        }
        title="This is provisional"
        description={
          <>
            <p className="font-sans text-sm leading-relaxed text-bone">
              Everyone in the pool can dispute it for 24 hours, and a dispute freezes the money and goes to
              a room admin — not you.
            </p>
            <p className="inline-flex flex-wrap items-baseline gap-1.5 font-sans text-sm text-bone">
              If nobody objects, you’ll owe <Money paise={payout.toString()} size="sm" tone="bone" /> to{" "}
              {winners} {winners === 1 ? "person" : "people"}.
            </p>
          </>
        }
        confirmLabel={`Resolve — ${selected?.label ?? ""} won`}
        pendingLabel="Resolving…"
        onConfirm={onConfirm}
      />
    </section>
  );
}
