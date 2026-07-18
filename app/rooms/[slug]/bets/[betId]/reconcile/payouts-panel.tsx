"use client";

import { useState } from "react";
import { Countdown } from "@/components/countdown";
import { Money } from "@/components/money";
import { ProvisionalNote } from "@/components/provisional";
import { Button } from "@/components/ui/button";
import { generatePayouts, markPayoutSent, type MockScenario } from "@/mocks/api";
import { isApiError, type BetDetail, type Payout } from "@/types/api";

/**
 * RESOLVED/VOID console panel — three sub-states on `disputeWindowEndsAt ×
 * payouts.length` (F5's brief). Never renders a button that would 100% return
 * `INVALID_TRANSITION` — a button that always fails is worse than no button.
 */
export interface PayoutsPanelProps {
  bet: BetDetail;
  scenario: MockScenario;
  onBetDisputed: () => void;
  onUpdated: (bet: BetDetail) => void;
}

export function PayoutsPanel({ bet, scenario, onBetDisputed, onUpdated }: PayoutsPanelProps) {
  void scenario;
  const [payouts, setPayouts] = useState<Payout[]>(bet.payouts);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);

  const windowEndsAt = bet.disputeWindowEndsAt;
  const windowOpen = windowEndsAt !== null && Date.parse(windowEndsAt) > Date.now();

  async function onGenerate() {
    setGenerating(true);
    setError(null);
    try {
      const res = await generatePayouts(bet.id);
      setPayouts(res.payouts);
      if (res.bet) onUpdated(res.bet);
    } catch (err) {
      if (isApiError(err) && err.code === "BET_DISPUTED") {
        onBetDisputed();
        return;
      }
      setError(isApiError(err) ? err.message : "Couldn’t work that out. Try again.");
    } finally {
      setGenerating(false);
    }
  }

  async function onMarkSent(payoutId: string) {
    setSendingId(payoutId);
    setError(null);
    try {
      const res = await markPayoutSent(payoutId);
      setPayouts((prev) => prev.map((p) => (p.id === payoutId ? res.payout : p)));
    } catch (err) {
      setError(isApiError(err) ? err.message : "Couldn’t mark that sent. Try again.");
    } finally {
      setSendingId(null);
    }
  }

  // Sub-state 1: window still open, nothing generated yet.
  if (payouts.length === 0 && windowOpen && windowEndsAt) {
    const winningOutcome = bet.outcomes.find((o) => o.id === bet.winningOutcomeId);
    return (
      <section className="flex flex-col gap-3 rounded-md border border-rule bg-panel p-4">
        <Countdown to={windowEndsAt} serverTime={bet.serverTime} label="Dispute window" layout="stacked" />
        {bet.status === "VOID" ? (
          <p className="inline-flex flex-wrap items-baseline gap-1.5 font-sans text-sm text-bone">
            <Money paise={bet.pool.totalPaise} provisional size="sm" /> back to everyone with money confirmed, if
            nobody objects.
          </p>
        ) : (
          <p className="inline-flex flex-wrap items-baseline gap-1.5 font-sans text-sm text-bone">
            You’ll owe <Money paise={bet.pool.distributablePaise} provisional size="sm" /> to{" "}
            {winningOutcome?.bettorCount ?? 0} {winningOutcome?.bettorCount === 1 ? "person" : "people"}, if nobody
            objects.
          </p>
        )}
        <ProvisionalNote>No button here on purpose — nothing to do until the window closes clean.</ProvisionalNote>
      </section>
    );
  }

  // Sub-state 2: window closed (or never opened, mechanical void), nothing generated yet.
  if (payouts.length === 0) {
    return (
      <section className="flex flex-col gap-3">
        {error && (
          <p role="alert" className="font-sans text-sm text-sindoor">
            {error}
          </p>
        )}
        <Button type="button" size="touch" className="w-full" disabled={generating} onClick={onGenerate}>
          {generating ? "Working it out…" : "Work out who gets what"}
        </Button>
      </section>
    );
  }

  // Sub-state 3: payouts exist.
  const sum = payouts.reduce((s, p) => s + BigInt(p.amountPaise), 0n);
  const pot = BigInt(bet.pool.distributablePaise);
  const balanced = sum === pot;

  return (
    <section className="flex flex-col gap-3">
      {error && (
        <p role="alert" className="font-sans text-sm text-sindoor">
          {error}
        </p>
      )}

      <div className="flex flex-col divide-y divide-rule rounded-md border border-rule bg-panel">
        {payouts.map((p) => (
          <div key={p.id} className="flex items-center justify-between gap-3 p-3">
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate font-sans text-sm text-bone">{p.user.name}</span>
              <span className="font-sans text-xs text-chalk-dim">
                {p.kind === "WIN" ? "Won" : "Refund"} ·{" "}
                {p.status === "CONFIRMED" ? "Received" : p.status === "SENT" ? "Sent" : "Pending"}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <Money paise={p.amountPaise} size="sm" tone={p.status === "CONFIRMED" ? "moss" : "bone"} />
              {p.status === "PENDING" && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={sendingId === p.id}
                  onClick={() => onMarkSent(p.id)}
                >
                  {sendingId === p.id ? "…" : "Mark sent"}
                </Button>
              )}
            </span>
          </div>
        ))}
      </div>

      {balanced ? (
        <p role="status" className="inline-flex flex-wrap items-baseline gap-1.5 font-sans text-xs text-chalk-dim">
          <Money paise={pot.toString()} size="xs" symbol={false} /> in the pot ·{" "}
          <Money paise={sum.toString()} size="xs" symbol={false} /> going out · <span className="text-moss">✓ balanced</span>
        </p>
      ) : (
        <p role="alert" className="flex flex-col gap-1 rounded-md border border-sindoor/40 bg-sindoor/[0.06] p-3 font-sans text-sm text-sindoor">
          These don’t add up. <Money paise={pot.toString()} size="sm" tone="sindoor" /> in the pot,{" "}
          <Money paise={sum.toString()} size="sm" tone="sindoor" /> going out. Don’t send anything. Screenshot this.
        </p>
      )}

      <p className="font-sans text-xs leading-relaxed text-chalk-dim">
        You mark them sent. They say it landed. That’s the only bit of this the app can check, and it’s not
        yours to tick.
      </p>
    </section>
  );
}
