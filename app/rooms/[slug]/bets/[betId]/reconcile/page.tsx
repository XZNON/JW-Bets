"use client";

import { Suspense, use, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { BetTimeline } from "@/components/bet-timeline";
import { StatusBadge } from "@/components/status-badge";
import { ErrorState, Skeleton, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { useAsync } from "@/hooks/use-async";
import { asScenario, getBet, publishBet, type MockScenario } from "@/mocks/api";
import type { BetDetail } from "@/types/api";
import { ConfirmDialog } from "./confirm-dialog";
import { DangerPanel } from "./danger-panel";
import { LockPanel } from "./lock-panel";
import { PayoutsPanel } from "./payouts-panel";
import { ReconcilePanel } from "./reconcile-panel";
import { ResolvePanel } from "./resolve-panel";

/**
 * The creator's console (F5) — replaces the placeholder wholesale. One route:
 * it dispatches on `bet.status` and renders the one job available right now.
 * The creator never picks a screen — the bet's state already decided.
 *
 * Every mutation's own response repaints directly via `override`, never a
 * refetch (F4's local-phase precedent) — the console does not poll. The one
 * exception is `reload()`, wired to a bet-level surprise (someone else just
 * disputed it, every staged confirm came back stale): a full, honest re-read.
 */
export default function ReconcileConsolePage({
  params,
}: {
  params: Promise<{ slug: string; betId: string }>;
}) {
  const { slug, betId } = use(params);
  return (
    <Suspense fallback={<ConsoleSkeleton />}>
      <ConsoleScreen slug={slug} betId={betId} />
    </Suspense>
  );
}

function ConsoleScreen({ slug, betId }: { slug: string; betId: string }) {
  const rawMock = useSearchParams().get("mock");
  // asScenario, not asBetScenario — "locking"/"closing" are rehearsals for
  // transitions THIS screen performs for real (F5's brief).
  const scenario = asScenario(rawMock);
  const backHref = `/rooms/${slug}/bets/${betId}${rawMock ? `?mock=${rawMock}` : ""}`;

  const { state, retry } = useAsync(() => getBet(betId, scenario), `console:${betId}:${scenario}`);
  const [override, setOverride] = useState<BetDetail | null>(null);

  function onUpdated(bet: BetDetail) {
    setOverride(bet);
  }

  function reload() {
    setOverride(null);
    retry();
  }

  if (state.status === "loading") return <ConsoleSkeleton />;

  if (state.status === "error") {
    return (
      <ErrorState
        message={state.error.message}
        onRetry={state.error.code === "NOT_FOUND" || state.error.code === "FORBIDDEN" ? undefined : retry}
        action={{ label: "Back to the bet", href: backHref }}
      />
    );
  }

  const bet = override ?? state.data;

  return (
    <div className="flex flex-col gap-6">
      <Link
        href={backHref}
        className="-ml-1 inline-flex w-fit items-center gap-1 rounded-sm font-sans text-xs text-chalk hover:text-bone"
      >
        <ArrowLeft aria-hidden="true" className="size-3.5" />
        {bet.title}
      </Link>

      <header className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <h1 className="min-w-0 font-display text-2xl font-bold leading-tight tracking-wide text-bone">
            Creator’s console
          </h1>
          <StatusBadge status={bet.status} className="mt-1 shrink-0" />
        </div>
        <BetTimeline
          status={bet.status}
          serverTime={bet.serverTime}
          opensAt={bet.opensAt}
          closesAt={bet.closesAt}
          reconcileBy={bet.reconcileBy}
          eventAt={bet.eventAt}
          disputeWindowEndsAt={bet.disputeWindowEndsAt}
        />
      </header>

      <ConsoleBody bet={bet} scenario={scenario} onUpdated={onUpdated} onReload={reload} />
    </div>
  );
}

function ConsoleSkeleton() {
  return (
    <div className="flex flex-col gap-5">
      <Skeleton className="h-4 w-32" />
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-5 w-20" />
      </div>
      <Skeleton className="h-16 w-full" />
      <SkeletonRows rows={5} />
    </div>
  );
}

/**
 * The dispatch table (F5's brief). Void-the-bet is legal from every
 * pre-SETTLED status, so `DangerPanel` (which folds it in) is threaded
 * through every branch except the terminal ones.
 */
function ConsoleBody({
  bet,
  scenario,
  onUpdated,
  onReload,
}: {
  bet: BetDetail;
  scenario: MockScenario;
  onUpdated: (bet: BetDetail) => void;
  onReload: () => void;
}) {
  switch (bet.status) {
    case "DRAFT":
      return (
        <section className="flex flex-col gap-3">
          <p className="font-sans text-sm leading-relaxed text-chalk">
            Only you can see this. Publishing makes the terms public and lets people start putting money
            in — there’s no going back to draft after.
          </p>
          <ConfirmDialog
            trigger={
              <Button type="button" size="touch" className="w-full">
                Publish
              </Button>
            }
            title="Publish this bet?"
            description={
              <p className="font-sans text-sm leading-relaxed text-bone">
                A bet never goes back to draft. After this, the terms are public.
              </p>
            }
            confirmLabel="Publish it"
            pendingLabel="Publishing…"
            onConfirm={async () => onUpdated(await publishBet(bet.id))}
          />
        </section>
      );

    case "OPEN":
      return (
        <div className="flex flex-col gap-6">
          <ReconcilePanel
            betId={bet.id}
            scenario={scenario}
            reconcileBy={bet.reconcileBy}
            serverTime={bet.serverTime}
            status="OPEN"
            onAllFailed={onReload}
          />
          <DangerPanel bet={bet} scenario={scenario} onUpdated={onUpdated} />
        </div>
      );

    case "CLOSED":
      return (
        <div className="flex flex-col gap-6">
          <ReconcilePanel
            betId={bet.id}
            scenario={scenario}
            reconcileBy={bet.reconcileBy}
            serverTime={bet.serverTime}
            status="CLOSED"
            onAllFailed={onReload}
          />
          <LockPanel bet={bet} scenario={scenario} onLocked={onUpdated} />
          <DangerPanel bet={bet} scenario={scenario} onUpdated={onUpdated} />
        </div>
      );

    case "LOCKED":
      return (
        <div className="flex flex-col gap-6">
          <ResolvePanel bet={bet} scenario={scenario} onResolved={onUpdated} onBetDisputed={onReload} />
          <DangerPanel bet={bet} scenario={scenario} onUpdated={onUpdated} />
        </div>
      );

    case "RESOLVED":
      return (
        <div className="flex flex-col gap-6">
          <PayoutsPanel bet={bet} scenario={scenario} onBetDisputed={onReload} onUpdated={onUpdated} />
          <DangerPanel bet={bet} scenario={scenario} onUpdated={onUpdated} />
        </div>
      );

    case "VOID":
      return <PayoutsPanel bet={bet} scenario={scenario} onBetDisputed={onReload} onUpdated={onUpdated} />;

    case "DISPUTED":
      return <DisputedReadOnly bet={bet} />;

    case "SETTLED":
      return <PayoutsPanel bet={bet} scenario={scenario} onBetDisputed={onReload} onUpdated={onUpdated} />;

    default:
      return null;
  }
}

/** Read-only, deliberately: someone else settles it. That's the point. */
function DisputedReadOnly({ bet }: { bet: BetDetail }) {
  const dispute = bet.disputes.find((d) => d.status === "OPEN");
  return (
    <section className="flex flex-col gap-3 rounded-md border border-sindoor/40 bg-sindoor/[0.06] p-4">
      <h2 className="font-display text-lg font-semibold tracking-wide text-sindoor">Disputed</h2>
      <p className="font-sans text-sm leading-relaxed text-bone">
        A room admin — never you — rules on this. The money is frozen until they do.
      </p>
      {dispute && (
        <div className="flex flex-col gap-1 border-t border-sindoor/20 pt-3">
          <span className="font-sans text-xs text-chalk-dim">Raised by {dispute.raisedBy.name}</span>
          <p className="font-sans text-sm text-bone">{dispute.reason}</p>
        </div>
      )}
    </section>
  );
}
