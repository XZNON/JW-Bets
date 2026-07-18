"use client";

import { Suspense, use, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { BetTimeline } from "@/components/bet-timeline";
import { CreatorRep } from "@/components/creator-rep";
import { DisputePanel } from "@/components/dispute-panel";
import { LockRevealAnnouncement, revealRowProps, useLockReveal } from "@/components/lock-reveal";
import { Money } from "@/components/money";
import { OutcomeRow } from "@/components/outcome-row";
import { ProvisionalNote, ProvisionalTag } from "@/components/provisional";
import { StatusBadge } from "@/components/status-badge";
import { StatusBoard } from "@/components/status-board";
import { ErrorState, Skeleton, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { useAsync } from "@/hooks/use-async";
import { asBetScenario, asScenario, getBet } from "@/mocks/api";
import type { BetDetail } from "@/types/api";

/**
 * The bet screen. The main screen of the product (TASKS.md F3) — every other
 * screen exists to get someone here or to act on what they see here.
 *
 * Loads with `useAsync`, same shape as F2's room screen. The one addition is a
 * poll while `CLOSED`: nobody is staring at this screen at the literal moment
 * a bet locks, so the only way the lock reveal (`components/lock-reveal.tsx`)
 * ever has a live transition to catch is if the screen keeps asking.
 */
export default function BetPage({
  params,
}: {
  params: Promise<{ slug: string; betId: string }>;
}) {
  const { betId } = use(params);
  return (
    <Suspense fallback={<BetScreenSkeleton />}>
      <BetScreen betId={betId} />
    </Suspense>
  );
}

function BetScreen({ betId }: { betId: string }) {
  const rawMock = useSearchParams().get("mock");
  const scenario = asBetScenario(rawMock);

  // Bumped on an interval while the bet reads CLOSED, forcing `useAsync` to
  // refetch — see the effect below. Any other status stops the polling.
  const [pollTick, setPollTick] = useState(0);

  const { state: bet, retry } = useAsync(
    () => getBet(betId, scenario),
    `bet:${betId}:${scenario}:${pollTick}`
  );

  useEffect(() => {
    if (bet.status !== "ready" || bet.data.status !== "CLOSED") return;
    const id = window.setInterval(() => setPollTick((t) => t + 1), 1500);
    return () => window.clearInterval(id);
  }, [bet.status, bet.data]);

  const { revealing, announce } = useLockReveal(betId, bet.status === "ready" ? bet.data.status : undefined);

  if (bet.status === "loading") return <BetScreenSkeleton />;

  if (bet.status === "error") {
    return (
      <ErrorState
        message={bet.error.message}
        onRetry={bet.error.code === "NOT_FOUND" || bet.error.code === "FORBIDDEN" ? undefined : retry}
        action={{ label: "Back to the room", href: "/rooms" }}
      />
    );
  }

  return <BetDetailView bet={bet.data} revealing={revealing} announce={announce} rawMock={rawMock} />;
}

function BetScreenSkeleton() {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-5 w-24" />
      </div>
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-12 w-full" />
      <SkeletonRows rows={4} />
    </div>
  );
}

function BetDetailView({
  bet,
  revealing,
  announce,
  rawMock,
}: {
  bet: BetDetail;
  revealing: boolean;
  announce: boolean;
  rawMock: string | null;
}) {
  const myUserId = bet.myPositions[0]?.user.id ?? null;
  const hasPosition = bet.myPositions.length > 0;
  const defaultOpenOnClose = bet.status === "CLOSED";
  const outcomes = [...bet.outcomes].sort((a, b) => a.sortOrder - b.sortOrder);

  const repScenario = asScenario(rawMock);
  const mockQuery = rawMock ? `?mock=${rawMock}` : "";
  const frozen = bet.status === "DISPUTED";

  return (
    <div className="flex flex-col gap-6">
      <LockRevealAnnouncement announce={announce} />

      <header className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <h1 className="min-w-0 font-display text-3xl font-bold leading-tight tracking-wide text-bone">
            {bet.title}
          </h1>
          <StatusBadge status={bet.status} className="mt-1 shrink-0" />
        </div>

        {/* Creator, with reputation right beneath — the moment someone decides
            whether to trust the pool. Non-blocking: CreatorRep renders nothing on
            loading or error, so it never delays or breaks this screen. */}
        <div className="flex flex-col gap-0.5">
          <span className="font-sans text-sm text-chalk">
            by <span className="text-bone">{bet.creator.name}</span>
          </span>
          <CreatorRep slug={bet.roomSlug} userId={bet.creator.id} scenario={repScenario} />
        </div>

        {bet.description && <p className="font-sans text-sm text-chalk-dim">{bet.description}</p>}

        <StatusBoard status={bet.status} voidReason={bet.voidReason} secondary={statusSecondary(bet)} />
      </header>

      {/* Frozen money should be impossible to miss — the panel sits directly under
          the status strip, before the outcomes, not buried below them. */}
      {frozen && (
        <DisputePanel
          disputes={bet.disputes}
          poolPaise={bet.pool.totalPaise}
          winningOutcomeLabel={winningOutcomeLabel(bet)}
          cta={disputeCta(bet, mockQuery)}
        />
      )}

      <section className="flex flex-col gap-1.5">
        <span className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim">
          What counts as the answer
        </span>
        <blockquote className="rounded-md border-l-2 border-rule-strong bg-panel/40 py-2.5 pl-3.5 font-sans text-sm leading-relaxed text-bone">
          {bet.resolutionCriteria}
        </blockquote>
      </section>

      <BetTimeline
        status={bet.status}
        serverTime={bet.serverTime}
        opensAt={bet.opensAt}
        closesAt={bet.closesAt}
        reconcileBy={bet.reconcileBy}
        eventAt={bet.eventAt}
        disputeWindowEndsAt={bet.disputeWindowEndsAt}
      />

      <MyPositionPanel bet={bet} frozen={frozen} />

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold tracking-wide text-bone">Outcomes</h2>
          {bet.provisional && <ProvisionalTag />}
        </div>

        <div className="flex flex-col gap-2">
          {outcomes.length === 0 ? (
            <p className="rounded-md border border-dashed border-rule-strong bg-panel/30 p-4 text-center font-sans text-sm text-chalk-dim">
              No outcomes yet.
            </p>
          ) : (
            outcomes.map((outcome, i) => {
              const isMine = myUserId !== null && outcome.positions.some((p) => p.user.id === myUserId);
              const anyOutstanding = outcome.positions.some((p) => BigInt(p.outstandingPaise) > 0n);
              return (
                <div key={outcome.id} {...revealRowProps(i, revealing)}>
                  <OutcomeRow
                    outcome={outcome}
                    provisional={bet.provisional}
                    highlight={isMine || outcome.isWinner}
                    defaultOpen={isMine || (defaultOpenOnClose && anyOutstanding)}
                    currentUserId={myUserId ?? ""}
                  />
                </div>
              );
            })
          )}
        </div>
      </section>

      <PayoutsSection bet={bet} />

      {/* Resolved disputes on a bet that isn't currently frozen — a paper trail,
          rendered as the panel's quieter history rows. The live frozen panel above
          already owns the DISPUTED case. */}
      {!frozen && bet.disputes.length > 0 && (
        <DisputePanel
          disputes={bet.disputes}
          poolPaise={bet.pool.totalPaise}
          winningOutcomeLabel={winningOutcomeLabel(bet)}
        />
      )}

      <Ctas bet={bet} hasPosition={hasPosition} rawMock={rawMock} />
    </div>
  );
}

/**
 * "What it means for you right now" — the second half of the status board.
 * Outstanding money always wins the slot: whether you owe someone is the one
 * thing this whole app promises you can answer without scrolling.
 */
function statusSecondary(bet: BetDetail): React.ReactNode {
  const owed = bet.myOutstandingPaise !== null && BigInt(bet.myOutstandingPaise) > 0n;
  if (owed) {
    return (
      <span className="inline-flex items-baseline gap-1.5">
        You still owe {bet.creator.name}
        <Money paise={bet.myOutstandingPaise!} tone="sindoor" size="xs" />
      </span>
    );
  }

  if (bet.myPositions.length === 0) {
    if (bet.status === "DRAFT") return "Only you can see this — it isn’t published yet.";
    return "You’re not in this one.";
  }

  const myPayout = bet.payouts.find((p) => bet.myPositions.some((mp) => mp.user.id === p.user.id));
  if (myPayout && (bet.status === "SETTLED" || bet.status === "VOID")) {
    return (
      <span className="inline-flex items-baseline gap-1.5">
        {bet.status === "VOID" ? "Refunded" : "You got back"}
        <Money paise={myPayout.amountPaise} tone="moss" size="xs" />
      </span>
    );
  }

  const totalStake = bet.myPositions.reduce((total, p) => total + BigInt(p.totalPaise), 0n);
  return (
    <span className="inline-flex items-baseline gap-1.5">
      You’re in for
      <Money paise={totalStake.toString()} tone="bone" size="xs" />
    </span>
  );
}

/**
 * "What am I in for" — placed above the outcome table on purpose, because
 * that question beats "what's the board doing" (F3's brief).
 */
function MyPositionPanel({ bet, frozen }: { bet: BetDetail; frozen: boolean }) {
  if (bet.myPositions.length === 0) {
    return (
      <section className="rounded-md border border-dashed border-rule-strong bg-panel/30 px-4 py-4 text-center">
        <p className="font-sans text-sm text-chalk-dim">You’re not in this one.</p>
      </section>
    );
  }

  const owed = bet.myOutstandingPaise !== null && BigInt(bet.myOutstandingPaise) > 0n;
  const contributions = bet.myPositions.flatMap((p) => p.contributions);

  return (
    <section className="flex flex-col gap-3 rounded-md border border-rule-strong bg-panel p-4">
      <span className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim">
        Your position
      </span>

      <div className="flex flex-col gap-1.5">
        {bet.myPositions.map((position) => {
          const outcome = bet.outcomes.find((o) => o.id === position.outcomeId);
          return (
            <div key={position.id} className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate font-sans text-sm text-bone">
                {outcome?.label ?? "—"}
              </span>
              <Money paise={position.totalPaise} size="sm" tone="bone" />
            </div>
          );
        })}
      </div>

      {bet.myProjectedReturnPaise !== null && (
        <div className="flex flex-col gap-1 border-t border-rule pt-3">
          <span className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim">
            You’d get back
          </span>
          {frozen ? (
            // Frozen, not final: sindoor + dashed, and no brass — nobody's getting
            // this until the dispute is settled, so it must not read as a promise.
            <Money
              paise={bet.myProjectedReturnPaise}
              tone="sindoor"
              size="xl"
              className="rule-dashed chalk-dust font-normal"
            />
          ) : (
            <Money paise={bet.myProjectedReturnPaise} provisional={bet.provisional} tone="brass" size="xl" />
          )}
          {frozen ? (
            <p className="font-sans text-xs leading-relaxed text-chalk-dim">
              Frozen until the dispute is settled. If it’s upheld, this is refunded instead.
            </p>
          ) : (
            bet.provisional && <ProvisionalNote />
          )}
        </div>
      )}

      {owed && (
        <div className="flex flex-col gap-2 border-t border-rule pt-3">
          <p className="inline-flex items-baseline gap-1.5 font-sans text-sm text-bone">
            You still owe {bet.creator.name}
            <Money paise={bet.myOutstandingPaise!} tone="sindoor" size="sm" />
          </p>
          <div className="flex flex-col gap-1">
            {contributions.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-3">
                <span className="font-sans text-xs text-chalk-dim">
                  {c.status === "CONFIRMED"
                    ? "Confirmed"
                    : c.status === "SENT"
                      ? "Marked sent — waiting on the creator"
                      : c.status === "VOID"
                        ? "Voided"
                        : "Not sent yet"}
                </span>
                <Money
                  paise={c.amountPaise}
                  size="xs"
                  tone={c.status === "CONFIRMED" ? "moss" : c.status === "VOID" ? "chalk" : "sindoor"}
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function PayoutsSection({ bet }: { bet: BetDetail }) {
  if (bet.payouts.length === 0) return null;

  const sum = bet.payouts.reduce((total, p) => total + BigInt(p.amountPaise), 0n);

  return (
    <section className="flex flex-col gap-3 rounded-md border border-rule bg-panel p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold tracking-wide text-bone">Payouts</h2>
        {/* API.md sends both sums "so the client can assert they match" — showing
            them is how the app earns trust about the thing it can't enforce. */}
        <span className="inline-flex items-baseline gap-1 font-sans text-xs text-chalk-dim">
          <Money paise={sum.toString()} size="xs" tone="bone" symbol={false} /> /
          <Money paise={bet.pool.distributablePaise} size="xs" tone="chalk" />
        </span>
      </div>
      <div className="flex flex-col divide-y divide-rule">
        {bet.payouts.map((p) => (
          <div key={p.id} className="flex items-center justify-between gap-3 py-2">
            <span className="font-sans text-sm text-bone">{p.user.name}</span>
            <span className="inline-flex items-center gap-2">
              <span className="font-sans text-[10px] font-medium uppercase tracking-[0.08em] text-chalk-dim">
                {p.status === "CONFIRMED" ? "Received" : p.status === "SENT" ? "Sent" : "Pending"}
              </span>
              <Money paise={p.amountPaise} size="sm" tone={p.status === "CONFIRMED" ? "moss" : "bone"} />
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** The resolved winner's label, for the dispute panel's "what happens next" copy. */
function winningOutcomeLabel(bet: BetDetail): string | null {
  if (!bet.winningOutcomeId) return null;
  return bet.outcomes.find((o) => o.id === bet.winningOutcomeId)?.label ?? null;
}

/**
 * The frozen panel's action. An admin who didn't create the bet is sent to the
 * queue to rule on it; the creator is told, plainly, that this one isn't theirs to
 * settle — the whole point of the dispute backstop (docs/API.md).
 */
function disputeCta(bet: BetDetail, mockQuery: string): React.ReactNode {
  if (bet.isRoomAdmin && !bet.isCreator) {
    return (
      <Button asChild size="touch" variant="destructive">
        <Link href={`/rooms/${bet.roomSlug}/disputes${mockQuery}`}>Rule on it →</Link>
      </Button>
    );
  }
  if (bet.isCreator) {
    return (
      <p className="font-sans text-xs text-chalk-dim">Someone other than you settles this one.</p>
    );
  }
  return null;
}

/**
 * Gated on the server's own hints, never re-derived from status (API.md:
 * "hints for rendering, not security"). Every link is a placeholder page until
 * F4/F5/F6 build the real screens, same deal F2 left for this one.
 */
function Ctas({
  bet,
  hasPosition,
  rawMock,
}: {
  bet: BetDetail;
  hasPosition: boolean;
  rawMock: string | null;
}) {
  const base = `/rooms/${bet.roomSlug}/bets/${bet.id}`;
  // Threaded through every CTA — otherwise half of F4/F5's states are
  // unreviewable from a click-through starting here (F5's brief).
  const mockQuery = rawMock ? `?mock=${rawMock}` : "";
  const creatorToolsVisible =
    bet.isCreator && bet.status !== "SETTLED" && bet.status !== "VOID";

  if (!bet.canPlaceBet && !bet.canDispute && !creatorToolsVisible) return null;

  return (
    <div className="flex flex-wrap gap-2 border-t border-rule pt-5">
      {bet.canPlaceBet && (
        <Button asChild size="touch">
          <Link href={`${base}/place${mockQuery}`}>{hasPosition ? "Top up" : "Place a bet"}</Link>
        </Button>
      )}
      {bet.canDispute && (
        <Button asChild size="touch" variant="outline">
          <Link href={`${base}/dispute${mockQuery}`}>Raise a dispute</Link>
        </Button>
      )}
      {creatorToolsVisible && (
        <Button asChild size="touch" variant="outline">
          <Link href={`${base}/reconcile${mockQuery}`}>
            {bet.status === "DRAFT" ? "Publish" : "Creator tools"}
          </Link>
        </Button>
      )}
    </div>
  );
}
