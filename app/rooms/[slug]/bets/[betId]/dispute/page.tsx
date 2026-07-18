"use client";

import { Suspense, use, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Countdown } from "@/components/countdown";
import { Money } from "@/components/money";
import { EmptyState, ErrorState, Skeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { useAsync } from "@/hooks/use-async";
import { disputeConsequences } from "@/lib/dispute-consequences";
import { asScenario, getBet, raiseDispute } from "@/mocks/api";
import { isApiError, type BetDetail, type DisputeAgainst } from "@/types/api";

/**
 * F6 — raising a dispute. A full page, not a dialog: F3's `canDispute` CTA already
 * links here, and this page IS the confirm step. Freezing a pool is the most serious
 * thing a bettor can do to other people's money, so it gets a whole screen that
 * spells out what happens before they tap.
 *
 * The polarity is derived from the bet's current status — a `RESOLVED` bet is
 * disputed against its resolution, a pending `VOID` against the creator's call-off —
 * and both possible verdicts come from the one shared `disputeConsequences` table,
 * the same copy the admin queue shows.
 */
export default function RaiseDisputePage({
  params,
}: {
  params: Promise<{ slug: string; betId: string }>;
}) {
  const { slug, betId } = use(params);
  return (
    <Suspense fallback={<RaiseSkeleton />}>
      <RaiseScreen slug={slug} betId={betId} />
    </Suspense>
  );
}

function RaiseScreen({ slug, betId }: { slug: string; betId: string }) {
  const rawMock = useSearchParams().get("mock");
  const scenario = asScenario(rawMock);
  const backHref = `/rooms/${slug}/bets/${betId}${rawMock ? `?mock=${rawMock}` : ""}`;

  const { state: bet, retry } = useAsync(() => getBet(betId, scenario), `dispute:${betId}:${scenario}`);

  if (bet.status === "loading") return <RaiseSkeleton />;

  if (bet.status === "error") {
    return (
      <ErrorState
        message={bet.error.message}
        onRetry={bet.error.code === "NOT_FOUND" || bet.error.code === "FORBIDDEN" ? undefined : retry}
        action={{ label: "Back to the bet", href: backHref }}
      />
    );
  }

  if (!bet.data.canDispute) {
    return (
      <div className="flex flex-col gap-6">
        <BackLink backHref={backHref} title={bet.data.title} />
        <EmptyState
          title="Nothing to dispute here"
          body="You can only challenge a bet you’ve got confirmed money in, and only while the window to do it is still open. This one’s past that."
          action={{ label: "Back to the bet", href: backHref }}
        />
      </div>
    );
  }

  return <RaiseForm bet={bet.data} backHref={backHref} />;
}

function RaiseSkeleton() {
  return (
    <div className="flex flex-col gap-5">
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-14 w-full" />
      <Skeleton className="h-36 w-full" />
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-11 w-full" />
    </div>
  );
}

function RaiseForm({ bet, backHref }: { bet: BetDetail; backHref: string }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const raisedAgainst: DisputeAgainst = bet.status === "VOID" ? "VOID" : "RESOLVED";
  const winnerLabel = bet.winningOutcomeId
    ? (bet.outcomes.find((o) => o.id === bet.winningOutcomeId)?.label ?? null)
    : null;
  const consequences = disputeConsequences(raisedAgainst, winnerLabel);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (reason.trim() === "") {
      setFieldError("Say what actually happened.");
      return;
    }
    setSubmitting(true);
    setFieldError(null);
    setError(null);
    try {
      await raiseDispute(bet.id, reason.trim());
      // Back to the bet, which now renders DISPUTED with the frozen panel.
      router.push(backHref);
    } catch (err) {
      if (isApiError(err) && err.code === "VALIDATION_FAILED") {
        setFieldError(err.fields.reason ?? err.message);
      } else if (isApiError(err)) {
        // BET_DISPUTED / INVALID_TRANSITION / FORBIDDEN — show the server's own words.
        setError(err.message);
      } else {
        setError("Couldn’t freeze it. Try again.");
      }
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <BackLink backHref={backHref} title={bet.title} />

      <header className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-bold leading-tight tracking-wide text-bone">
          Challenge this call
        </h1>
        <p className="font-sans text-sm text-chalk-dim">
          {raisedAgainst === "VOID" ? (
            <>{bet.creator.name} called it off — you think that’s wrong.</>
          ) : (
            <>The result’s been called — you think it’s wrong.</>
          )}
        </p>
      </header>

      {/* What's being challenged. */}
      <section className="flex flex-col gap-1.5 rounded-md border border-rule bg-panel p-4">
        <span className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim">
          What you’re challenging
        </span>
        {raisedAgainst === "VOID" ? (
          <p className="font-sans text-sm leading-relaxed text-bone">
            {bet.creator.name} voided it: <span className="text-chalk">“{bet.voidReason}”</span>
          </p>
        ) : (
          <p className="font-sans text-sm text-bone">
            Resolved as <span className="font-medium">{winnerLabel ?? "the called result"}</span>
          </p>
        )}
        {bet.disputeWindowEndsAt && (
          <Countdown
            to={bet.disputeWindowEndsAt}
            serverTime={bet.serverTime}
            label="Window closes"
            pastLabel="Window closed"
            layout="inline"
            className="mt-1"
          />
        )}
      </section>

      {/* The warning — plain voice, sindoor. */}
      <section className="flex flex-col gap-3 rounded-md border border-sindoor/45 bg-sindoor/[0.07] p-4">
        <p className="inline-flex flex-wrap items-baseline gap-1.5 font-sans text-sm leading-relaxed text-bone">
          This freezes the whole
          <Money paise={bet.pool.totalPaise} tone="sindoor" size="sm" className="rule-dashed chalk-dust font-normal" />
          pool. Nobody gets paid — not you, not the winner — until a room admin rules on it.
        </p>
        <p className="font-sans text-xs text-chalk-dim">You get one dispute per bet, so make it count.</p>

        <div className="flex flex-col gap-2 border-t border-sindoor/20 pt-3">
          <span className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim">
            How it can land
          </span>
          <ConsequenceLine tone="moss" label="If it’s upheld" body={consequences.uphold.body} />
          <ConsequenceLine tone="sindoor" label="If it’s rejected" body={consequences.reject.body} />
        </div>
      </section>

      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="reason" className="font-sans text-xs text-chalk-dim">
            Say what actually happened — the admin reads this
          </label>
          <textarea
            id="reason"
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (fieldError) setFieldError(null);
            }}
            rows={4}
            placeholder="What did the criteria say, and what actually happened?"
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={fieldError ? "reason-error" : undefined}
            disabled={submitting}
            className="w-full resize-none rounded-md border border-input bg-panel-high px-3 py-2 font-sans text-sm text-bone outline-none placeholder:text-chalk-dim focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40"
          />
          {fieldError && (
            <p id="reason-error" role="alert" className="font-sans text-xs text-sindoor">
              {fieldError}
            </p>
          )}
        </div>

        {error && (
          <div className="flex flex-col gap-2 rounded-md border border-sindoor/40 bg-sindoor/[0.06] p-3">
            <p role="alert" className="font-sans text-sm text-bone">
              {error}
            </p>
            <Link href={backHref} className="font-sans text-xs text-chalk underline underline-offset-2 hover:text-bone">
              Back to the bet
            </Link>
          </div>
        )}

        <Button
          type="submit"
          variant="destructive"
          size="touch"
          className="w-full"
          disabled={submitting || reason.trim() === ""}
        >
          {submitting ? "Freezing…" : "Freeze the pot"}
        </Button>
      </form>
    </div>
  );
}

function ConsequenceLine({ tone, label, body }: { tone: "moss" | "sindoor"; label: string; body: string }) {
  return (
    <p className="font-sans text-xs leading-relaxed text-chalk">
      <span className={tone === "moss" ? "font-medium text-moss" : "font-medium text-sindoor"}>{label}: </span>
      {body}
    </p>
  );
}

function BackLink({ backHref, title }: { backHref: string; title: string }) {
  return (
    <Link
      href={backHref}
      className="-ml-1 inline-flex w-fit items-center gap-1 rounded-sm font-sans text-xs text-chalk hover:text-bone"
    >
      <ArrowLeft aria-hidden="true" className="size-3.5" />
      {title}
    </Link>
  );
}
