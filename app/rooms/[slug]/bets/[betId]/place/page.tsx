"use client";

import { Suspense, use, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Countdown } from "@/components/countdown";
import { Money } from "@/components/money";
import { Odds } from "@/components/odds";
import { ProvisionalNote } from "@/components/provisional";
import { EmptyState, ErrorState, Skeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAsync } from "@/hooks/use-async";
import { formatPaise, tryParseRupeesToPaise } from "@/lib/money";
import { cn } from "@/lib/utils";
import { asBetScenario, createContribution, getBet, type BetMockScenario } from "@/mocks/api";
import {
  betClosedDetails,
  isApiError,
  type ApiError,
  type BetDetail,
  type Outcome,
  type PlaceContributionResponse,
  type Position,
} from "@/types/api";
import { PayPanel } from "./pay-panel";
import { usePreview, type PreviewState } from "./use-preview";

/**
 * F4 — putting money in, from a phone, in a pub, in under 20 seconds. Replaces
 * the placeholder wholesale (TASKS.md).
 *
 * One route, two phases in local state (`compose` | `pay`) — not a wizard, not
 * a dialog (there's no dialog primitive in components/ui/, and adding one to
 * ship a bet form would be scope theft). The phase boundary is real: `pay` only
 * renders once the server has created the contribution and handed back its id.
 */

const CHIP_AMOUNTS_PAISE = [50_000n, 100_000n, 200_000n, 500_000n]; // ₹500 · ₹1,000 · ₹2,000 · ₹5,000

export default function PlaceBetPage({
  params,
}: {
  params: Promise<{ slug: string; betId: string }>;
}) {
  const { slug, betId } = use(params);
  return (
    <Suspense fallback={<PlaceScreenSkeleton />}>
      <PlaceScreen slug={slug} betId={betId} />
    </Suspense>
  );
}

function PlaceScreen({ slug, betId }: { slug: string; betId: string }) {
  const rawMock = useSearchParams().get("mock");
  const scenario = asBetScenario(rawMock);
  const backHref = `/rooms/${slug}/bets/${betId}${rawMock ? `?mock=${rawMock}` : ""}`;

  const { state: bet, retry } = useAsync(() => getBet(betId, scenario), `place-bet:${betId}:${scenario}`);

  if (bet.status === "loading") return <PlaceScreenSkeleton />;

  if (bet.status === "error") {
    return (
      <ErrorState
        message={bet.error.message}
        onRetry={bet.error.code === "NOT_FOUND" || bet.error.code === "FORBIDDEN" ? undefined : retry}
        action={{ label: "Back to the bet", href: backHref }}
      />
    );
  }

  // Server's hint, for rendering only — arrived by URL with no F3 CTA to have
  // gated it. The mutations re-check regardless (API.md: "hints for rendering,
  // not security").
  if (!bet.data.canPlaceBet) {
    return (
      <EmptyState
        title="No new money in this one"
        body="This bet isn’t taking new positions right now."
        action={{ label: "Back to the bet", href: backHref }}
      />
    );
  }

  return <PlaceForm bet={bet.data} scenario={scenario} backHref={backHref} />;
}

function PlaceScreenSkeleton() {
  return (
    <div className="flex flex-col gap-5">
      <Skeleton className="h-4 w-32" />
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-5 w-24" />
      </div>
      <Skeleton className="h-14 w-full" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-32 w-full" />
    </div>
  );
}

function PlaceForm({
  bet,
  scenario,
  backHref,
}: {
  bet: BetDetail;
  scenario: BetMockScenario;
  backHref: string;
}) {
  const searchParams = useSearchParams();
  const outcomes = [...bet.outcomes].sort((a, b) => a.sortOrder - b.sortOrder);

  const initialOutcomeId = (() => {
    // ?outcome= is one line in F3 later to make "tap Chelsea → land here armed"
    // a one-tap path. Nothing passes it today, so this is dead code until then.
    const fromUrl = searchParams.get("outcome");
    if (fromUrl && outcomes.some((o) => o.id === fromUrl)) return fromUrl;
    // The top-up case: one existing position, default to it. Two (a hedge) —
    // guessing between someone's hedged sides is worse than asking.
    if (bet.myPositions.length === 1) return bet.myPositions[0].outcomeId;
    return null;
  })();

  const [outcomeId, setOutcomeId] = useState<string | null>(initialOutcomeId);
  const [amountInput, setAmountInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // (c) below writes here on a rejected submit. (b) — the preview rejecting
  // with BET_CLOSED — is folded in as a derived value right below, rather than
  // synced into this state via an effect: one `closedError`, whichever source
  // fires first wins, no extra render from an effect doing the syncing.
  const [submitClosedError, setSubmitClosedError] = useState<ApiError | null>(null);
  const [phase, setPhase] = useState<"compose" | "pay">("compose");
  const [payResult, setPayResult] = useState<PlaceContributionResponse | null>(null);

  const amountInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Autofocus the amount only when an outcome is preselected — otherwise the
    // keyboard covers the picker.
    if (initialOutcomeId) amountInputRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const trimmed = amountInput.trim();
  const parsedAmount = trimmed === "" ? null : tryParseRupeesToPaise(trimmed);
  const invalidAmount = trimmed !== "" && (parsedAmount === null || parsedAmount <= 0n);
  const amountPaise = invalidAmount ? null : parsedAmount;

  const preview = usePreview(bet.id, outcomeId, amountPaise, scenario);

  // (a) UI hard-stop — advisory, drift-corrected off `bet.serverTime`, same
  // pattern as components/countdown.tsx. A courtesy, not a gate: (b) and (c)
  // below are what actually stop late money.
  const [hardClosed, setHardClosed] = useState(() => Date.parse(bet.closesAt) <= Date.parse(bet.serverTime));
  useEffect(() => {
    const skew = Date.parse(bet.serverTime) - Date.now();
    const tick = () => setHardClosed(Date.parse(bet.closesAt) <= Date.now() + skew);
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [bet.serverTime, bet.closesAt]);

  // (b) Server rejects the preview with BET_CLOSED — treated identically to
  // (c), the submit rejection: whichever arrives first wins, one path.
  const closedError = preview.error?.code === "BET_CLOSED" ? preview.error : submitClosedError;

  const myPosition = outcomeId ? (bet.myPositions.find((p) => p.outcomeId === outcomeId) ?? null) : null;
  const selectedOutcome = outcomeId ? (outcomes.find((o) => o.id === outcomeId) ?? null) : null;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!outcomeId || amountPaise === null || amountPaise <= 0n || hardClosed) return;
    setError(null);
    setSubmitting(true);
    try {
      const result = await createContribution(bet.id, outcomeId, amountPaise.toString(), scenario);
      setPayResult(result);
      setPhase("pay");
    } catch (err) {
      // (c) Server rejects the placement — the important one.
      if (isApiError(err) && (err.code === "BET_CLOSED" || err.code === "INVALID_TRANSITION")) {
        setSubmitClosedError(err);
        return;
      }
      setError(isApiError(err) ? (err.fields.amountPaise ?? err.message) : "Couldn’t put that in. Try again.");
      setSubmitting(false);
    }
  }

  if (closedError) {
    return (
      <div className="flex flex-col gap-6">
        <BackLink backHref={backHref} title={bet.title} />
        <ClosedPanel error={closedError} backHref={backHref} />
      </div>
    );
  }

  if (phase === "pay" && payResult) {
    const outcomeLabel = outcomes.find((o) => o.id === payResult.position.outcomeId)?.label ?? "—";
    return (
      <div className="flex flex-col gap-6">
        <BackLink backHref={backHref} title={bet.title} />
        <Header bet={bet} />
        <PayPanel
          bet={payResult.bet}
          outcomeLabel={outcomeLabel}
          contribution={payResult.contribution}
          position={payResult.position}
          backHref={backHref}
          scenario={scenario === "closing" || scenario === "locking" ? "ok" : scenario}
          onPlaceMore={() => {
            setPhase("compose");
            setPayResult(null);
            setAmountInput("");
            setOutcomeId(null);
          }}
        />
      </div>
    );
  }

  const submitLabel =
    outcomeId && amountPaise !== null && amountPaise > 0n
      ? `Put ${formatPaise(amountPaise)} on ${selectedOutcome?.label ?? "…"}`
      : "Place a bet";

  return (
    <div className="flex flex-col gap-6">
      <BackLink backHref={backHref} title={bet.title} />
      <Header bet={bet} />

      {bet.myPositions.length > 0 && (
        <section className="flex flex-col gap-2 rounded-md border border-rule bg-panel p-4">
          <span className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim">
            Your position so far
          </span>
          <div className="flex flex-col gap-1">
            {bet.myPositions.map((p) => {
              const o = bet.outcomes.find((oo) => oo.id === p.outcomeId);
              return (
                <div key={p.id} className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate font-sans text-sm text-bone">{o?.label ?? "—"}</span>
                  <Money paise={p.totalPaise} size="sm" tone="bone" />
                </div>
              );
            })}
          </div>
        </section>
      )}

      <form onSubmit={onSubmit} className="flex flex-col gap-5" noValidate>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim">
            Outcome
          </legend>
          {outcomes.map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => setOutcomeId(o.id)}
              aria-pressed={outcomeId === o.id}
              className={cn(
                "flex min-h-11 items-center justify-between gap-3 rounded-md border px-3 py-2 text-left transition-colors",
                outcomeId === o.id ? "border-bone bg-panel-high" : "border-rule bg-panel"
              )}
            >
              <span className="min-w-0 truncate font-sans text-sm text-bone">{o.label}</span>
              <Odds value={o.odds} provisional size="sm" />
            </button>
          ))}
        </fieldset>

        <div className="flex flex-col gap-2">
          <label
            htmlFor="amount"
            className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim"
          >
            Amount
          </label>
          <Input
            id="amount"
            ref={amountInputRef}
            inputMode="decimal"
            enterKeyHint="done"
            placeholder="₹0"
            value={amountInput}
            onChange={(e) => {
              setAmountInput(e.target.value);
              if (error) setError(null);
            }}
            aria-invalid={error || invalidAmount ? true : undefined}
            aria-describedby={error || invalidAmount ? "amount-error" : undefined}
            disabled={submitting}
          />
          <div className="flex flex-wrap gap-2">
            {CHIP_AMOUNTS_PAISE.map((chip) => (
              <Button
                key={chip.toString()}
                type="button"
                variant="outline"
                size="touch"
                onClick={() => {
                  setAmountInput((chip / 100n).toString());
                  if (error) setError(null);
                }}
              >
                {formatPaise(chip)}
              </Button>
            ))}
          </div>
        </div>

        <PreviewPanel
          bet={bet}
          outcome={selectedOutcome}
          myPosition={myPosition}
          preview={preview}
          invalidAmount={invalidAmount}
        />

        {(error || invalidAmount) && (
          <p id="amount-error" role="alert" className="font-sans text-xs text-sindoor">
            {error ?? "That has to be more than zero."}
          </p>
        )}

        {hardClosed && (
          <p role="status" className="font-sans text-xs text-sindoor">
            That’s time. This closed while you were deciding.
          </p>
        )}

        <Button
          type="submit"
          size="touch"
          className="w-full"
          disabled={submitting || amountPaise === null || amountPaise <= 0n || !outcomeId || hardClosed}
        >
          {hardClosed ? "Closed" : submitting ? "Placing…" : submitLabel}
        </Button>
      </form>
    </div>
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

function Header({ bet }: { bet: BetDetail }) {
  return (
    <header className="flex items-center justify-between gap-3">
      <h1 className="font-display text-2xl font-bold leading-tight tracking-wide text-bone">Putting money in</h1>
      <Countdown to={bet.closesAt} serverTime={bet.serverTime} layout="inline" label="Closes" />
    </header>
  );
}

/**
 * The preview panel — the reason this screen exists. Render contract lives in
 * F4's brief §3; every branch below is one row of that table.
 */
function PreviewPanel({
  bet,
  outcome,
  myPosition,
  preview,
  invalidAmount,
}: {
  bet: BetDetail;
  outcome: Outcome | null;
  myPosition: Position | null;
  preview: PreviewState;
  invalidAmount: boolean;
}) {
  // Negative/unparseable amount: no request fires (usePreview's `wanted` is
  // null), and the inline error above the button already says why.
  if (invalidAmount) return null;

  // No outcome / no valid amount yet — never an empty box. The board is known,
  // so show it: "₹27,500 in the pot" is the invitation.
  if (!preview.data && !preview.pending) {
    return (
      <section className="flex flex-col gap-2 rounded-md border border-dashed border-rule-strong bg-panel/30 p-4">
        <span className="font-sans text-xs text-chalk-dim">Pool now</span>
        <Money paise={bet.pool.totalPaise} provisional={bet.provisional} tone="chalk" size="lg" />
        {outcome && (
          <div className="flex items-center gap-2 font-sans text-xs text-chalk-dim">
            <span>{outcome.label} odds</span>
            <Odds value={outcome.odds} provisional={bet.provisional} size="sm" />
          </div>
        )}
        {outcome && myPosition && (
          <div className="flex items-baseline gap-1.5 font-sans text-xs text-chalk-dim">
            <span>Your position on {outcome.label}</span>
            <Money paise={myPosition.totalPaise} size="sm" tone="bone" />
            <span>so far</span>
          </div>
        )}
      </section>
    );
  }

  // First request in flight, nothing to show yet — once, ~240ms in the real
  // mock (LATENCY_MS), 90ms here.
  if (!preview.data && preview.pending) {
    return (
      <section className="flex flex-col gap-3 rounded-md border border-rule bg-panel p-4">
        <Skeleton className="h-10 w-40" />
      </section>
    );
  }

  const data = preview.data!;
  const networkError = preview.error && preview.error.code !== "BET_CLOSED";

  return (
    <section
      className={cn(
        "flex flex-col gap-3 rounded-md border border-rule bg-panel p-4 transition-opacity",
        preview.stale && "opacity-60"
      )}
    >
      <div className="flex items-center gap-2 font-sans text-sm">
        <Odds value={data.oddsBefore} provisional size="sm" />
        <span aria-hidden="true" className="text-chalk-dim">
          →
        </span>
        <Odds value={data.oddsAfter} provisional size="sm" />
      </div>

      <div className="flex items-center gap-2 font-sans text-xs text-chalk-dim">
        <span>Pool</span>
        <Money paise={data.poolBeforePaise} provisional tone="chalk" size="sm" />
        <span aria-hidden="true">→</span>
        <Money paise={data.poolAfterPaise} provisional size="sm" />
      </div>

      {outcome && (
        <div className="flex flex-col gap-1 border-t border-rule pt-3">
          <span className="font-sans text-xs text-chalk-dim">Your position on {outcome.label}</span>
          <div className="flex flex-wrap items-baseline gap-1.5 font-sans text-sm">
            {myPosition && (
              <>
                <Money paise={myPosition.totalPaise} size="sm" tone="bone" />
                <span className="text-chalk-dim">+</span>
              </>
            )}
            <Money paise={data.yourStakePaise} size="sm" tone="bone" />
            <span className="text-chalk-dim">=</span>
            <Money paise={data.yourTotalOnOutcomePaise} size="sm" tone="bone" />
          </div>
          <span className="font-sans text-xs text-chalk-dim">One position, not a second bet.</span>
        </div>
      )}

      <div className="flex flex-col gap-1 border-t border-rule pt-3">
        <span className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim">
          You’d get back
        </span>
        <Money paise={data.projectedReturnPaise} provisional size="xl" />
      </div>

      <ProvisionalNote>
        An estimate, not a quote. It moves every time anyone else bets — including after you’ve paid.
      </ProvisionalNote>

      {networkError && (
        <p className="font-sans text-xs text-chalk-dim">
          Couldn’t refresh the estimate — this is from a moment ago.
        </p>
      )}
    </section>
  );
}

/**
 * The late-bet path's third layer, and the one that matters: the server's own
 * rejection, rendered instead of the compose form (F4 brief §6c). The form is
 * dead once this shows — leaving it up invites a second, equally doomed attempt.
 */
function ClosedPanel({ error, backHref }: { error: ApiError; backHref: string }) {
  const details = betClosedDetails(error);

  return (
    <div className="flex flex-col gap-4 rounded-md border border-sindoor/40 bg-sindoor/[0.06] p-5">
      <h2 className="font-display text-xl font-semibold tracking-wide text-sindoor">
        {details ? "Too late" : "Not yet"}
      </h2>
      {details && (
        <Countdown to={details.closesAt} serverTime={details.serverTime} pastLabel="Closed" layout="inline" />
      )}
      <p className="font-sans text-sm text-bone">{error.message}</p>
      <p className="font-sans text-sm text-chalk-dim">
        Your money didn’t go in — nothing was taken, and there’s nothing to undo.
      </p>
      <Button asChild size="touch">
        <Link href={backHref}>Back to the bet</Link>
      </Button>
    </div>
  );
}
