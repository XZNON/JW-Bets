"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { closeBet, reopenBet, voidBet, type MockScenario } from "@/mocks/api";
import { isApiError, type BetDetail } from "@/types/api";
import { ConfirmDialog } from "./confirm-dialog";

/**
 * Everything here moves other people's money and none of it is the routine
 * path — void-the-bet is legal from every pre-SETTLED status (F5's brief), so
 * it lives in a persistent disclosure at the foot rather than one panel.
 */
export interface DangerPanelProps {
  bet: BetDetail;
  scenario: MockScenario;
  onUpdated: (bet: BetDetail) => void;
}

export function DangerPanel({ bet, scenario, onUpdated }: DangerPanelProps) {
  void scenario;
  const canVoid = bet.status !== "SETTLED" && bet.status !== "VOID";

  return (
    <div className="flex flex-col gap-4 border-t border-rule pt-5">
      {bet.status === "OPEN" && <CloseEarly bet={bet} onUpdated={onUpdated} />}
      {bet.status === "CLOSED" && !bet.lockedAt && <Reopen bet={bet} onUpdated={onUpdated} />}
      {canVoid && <VoidTheBet bet={bet} onUpdated={onUpdated} />}
    </div>
  );
}

function CloseEarly({ bet, onUpdated }: { bet: BetDetail; onUpdated: (bet: BetDetail) => void }) {
  return (
    <ConfirmDialog
      trigger={
        <Button type="button" size="touch" variant="outline">
          Close early
        </Button>
      }
      title="Close this bet now?"
      description={
        <p className="font-sans text-sm leading-relaxed text-bone">
          No new money after this. You’ll move straight into reconciling what’s already in — the closing
          time on the bet stops mattering.
        </p>
      }
      confirmLabel="Close it"
      pendingLabel="Closing…"
      onConfirm={async () => {
        const updated = await closeBet(bet.id);
        onUpdated(updated);
      }}
    />
  );
}

function Reopen({ bet, onUpdated }: { bet: BetDetail; onUpdated: (bet: BetDetail) => void }) {
  const alreadyPassed = Date.parse(bet.closesAt) <= Date.parse(bet.serverTime);
  const [newClosesAt, setNewClosesAt] = useState("");

  return (
    <ConfirmDialog
      trigger={
        <Button type="button" size="touch" variant="outline">
          Reopen
        </Button>
      }
      title="Reopen this bet?"
      description={
        <div className="flex flex-col gap-3">
          <p className="font-sans text-sm leading-relaxed text-bone">
            Back to OPEN — new money can come in again. Only legal before lock, which this still is.
          </p>
          {alreadyPassed && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="reopen-closes-at" className="font-sans text-xs text-chalk-dim">
                New closing time — the old one has already passed
              </label>
              <Input
                id="reopen-closes-at"
                type="datetime-local"
                value={newClosesAt}
                onChange={(e) => setNewClosesAt(e.target.value)}
              />
            </div>
          )}
        </div>
      }
      confirmLabel="Reopen it"
      pendingLabel="Reopening…"
      disabled={alreadyPassed && newClosesAt.trim() === ""}
      onConfirm={async () => {
        const iso = alreadyPassed && newClosesAt ? new Date(newClosesAt).toISOString() : undefined;
        const updated = await reopenBet(bet.id, iso);
        onUpdated(updated);
      }}
    />
  );
}

function VoidTheBet({ bet, onUpdated }: { bet: BetDetail; onUpdated: (bet: BetDetail) => void }) {
  return (
    <details className="group rounded-md border border-dashed border-sindoor/40 bg-sindoor/[0.04] p-3">
      <summary className="cursor-pointer list-none font-sans text-xs font-medium uppercase tracking-[0.1em] text-sindoor marker:content-none [&::-webkit-details-marker]:hidden">
        Void this bet
      </summary>
      <div className="mt-3 flex flex-col gap-3">
        <p className="font-sans text-sm leading-relaxed text-bone">
          This is itself disputable for 24 hours, on the same terms as a result. Nobody gets refunded until
          that window closes clean, and then you have to actually send it.
        </p>
        <ConfirmDialog
          trigger={
            <Button type="button" size="touch" variant="destructive">
              Void the bet
            </Button>
          }
          title="Void this bet?"
          description={
            <p className="font-sans text-sm leading-relaxed text-bone">
              Nobody wins. Everyone with money confirmed gets it back once a 24-hour objection window
              closes clean — not immediately. This is a judgment call, and it’s challengeable the same way
              a result is.
            </p>
          }
          confirmLabel="Void it"
          pendingLabel="Voiding…"
          variant="destructive"
          requireReason
          reasonLabel="Why?"
          reasonPlaceholder="Fixture postponed indefinitely."
          onConfirm={async (reason) => {
            const res = await voidBet(bet.id, reason);
            onUpdated(res.bet);
          }}
        />
      </div>
    </details>
  );
}
