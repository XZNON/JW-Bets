"use client";

import { useAsync } from "@/hooks/use-async";
import { cn } from "@/lib/utils";
import { getReputation, type MockScenario } from "@/mocks/api";
import type { ReputationResponse } from "@/types/api";
import { Figure } from "./provisional";

/**
 * The one line that sits next to a creator's name. Reputation is the only
 * enforcement mechanism this app has (docs/API.md: the site can't make anyone pay
 * out), so it goes exactly where behaviour is decided — beside the person whose pool
 * you're about to bet into.
 *
 * **Non-blocking, always.** It fetches on its own and renders NOTHING while loading
 * or on any error: reputation must never delay a screen or break one. That's why it
 * owns its own `useAsync` rather than being handed data by the page — a page should
 * never have to wait on it.
 *
 * The warning variants are the point. A clean record is quiet chalk; money still
 * owed goes ember (held, waiting on a person); a dispute upheld against them goes
 * sindoor (something went wrong here before).
 */
export interface CreatorRepProps {
  slug: string;
  userId: string;
  /** Threaded from `?mock=` so `?mock=error` hides it without breaking the screen. */
  scenario?: MockScenario;
  className?: string;
}

export function CreatorRep({ slug, userId, scenario = "ok", className }: CreatorRepProps) {
  const { state } = useAsync(
    () => getReputation(slug, userId, scenario),
    `rep:${slug}:${userId}:${scenario}`,
  );

  // Silent on loading and error — never a skeleton, never an error state.
  if (state.status !== "ready") return null;
  return <RepLine rep={state.data} className={className} />;
}

function RepLine({ rep, className }: { rep: ReputationResponse; className?: string }) {
  const owes = rep.outstandingPayoutCount > 0;
  const disputed = rep.disputesUpheld > 0;

  if (rep.betsCreated === 0) {
    return (
      <p className={cn("font-sans text-xs text-chalk-dim", className)}>
        New here — no bets settled yet.
      </p>
    );
  }

  return (
    <p className={cn("flex flex-wrap items-baseline gap-x-1.5 font-sans text-xs text-chalk-dim", className)}>
      <span className="inline-flex items-baseline gap-1">
        settled
        <Figure size="xs" tone={rep.settledPct === "100.0" ? "moss" : "chalk"}>
          {rep.betsSettled}/{rep.betsCreated}
        </Figure>
      </span>
      <span aria-hidden="true">·</span>
      <span>pays out {rep.avgPayoutLabel}</span>

      {disputed ? (
        <>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-baseline gap-1 text-sindoor">
            <Figure size="xs" tone="sindoor">
              {rep.disputesUpheld}
            </Figure>
            {rep.disputesUpheld === 1 ? "dispute upheld" : "disputes upheld"}
          </span>
        </>
      ) : owes ? (
        <>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-baseline gap-1 text-ember">
            <Figure size="xs" tone="ember">
              {rep.outstandingPayoutCount}
            </Figure>
            still to pay out
          </span>
        </>
      ) : null}
    </p>
  );
}
