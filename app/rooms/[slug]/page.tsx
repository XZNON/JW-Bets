"use client";

import { Suspense, use } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Trophy, Users } from "lucide-react";
import { Countdown } from "@/components/countdown";
import { Money } from "@/components/money";
import { Figure } from "@/components/provisional";
import { RoleBadge } from "@/components/role-badge";
import { StatusBadge } from "@/components/status-badge";
import { EmptyState, ErrorState, Skeleton, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { useAsync } from "@/hooks/use-async";
import { asScenario, getRoom, listBets } from "@/mocks/api";
import type { BetSummary } from "@/types/api";

/**
 * A room, and the bets in it.
 *
 * The header and the list load independently. That's deliberate: the room name is
 * cheap and the bet list isn't, and blocking the whole screen on the slower of two
 * reads is how a phone on pub wifi ends up staring at a skeleton with nothing on it.
 *
 * Bets arrive server-ordered — live by `closesAt` ascending, then finished by
 * `resolvedAt` descending (docs/API.md). **The client does not re-sort.** The thing
 * closing next is the thing you care about, and the server already knows what time
 * it is; re-deciding that here with the device clock is exactly the mistake PLAN.md's
 * fourth invariant exists to prevent.
 */
export default function RoomPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return (
    <Suspense fallback={<SkeletonRows rows={4} />}>
      <Room slug={slug} />
    </Suspense>
  );
}

function Room({ slug }: { slug: string }) {
  const rawMock = useSearchParams().get("mock");
  const scenario = asScenario(rawMock);
  const mockQuery = rawMock ? `?mock=${rawMock}` : "";

  const { state: room, retry: retryRoom } = useAsync(() => getRoom(slug, scenario), `room:${slug}:${scenario}`);
  const { state: bets, retry: retryBets } = useAsync(() => listBets(slug, scenario), `bets:${slug}:${scenario}`);

  // FORBIDDEN and NOT_FOUND are the same screen on purpose: API.md hides a room
  // from a non-member, and "that room exists but you're not in it" would hand a
  // stranger the one bit we're withholding.
  if (room.status === "error") {
    return (
      <ErrorState
        message={room.error.message}
        onRetry={room.error.code === "NOT_FOUND" || room.error.code === "FORBIDDEN" ? undefined : retryRoom}
        action={{ label: "Back to your rooms", href: "/rooms" }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {room.status === "loading" ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-4 w-32" />
        </div>
      ) : (
        <header className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1.5">
              <h1 className="font-display text-3xl font-bold leading-none tracking-wide text-bone">
                {room.data.name}
              </h1>
              <div className="flex items-center gap-2">
                <span className="font-sans text-xs text-chalk-dim">
                  <Figure size="xs" tone="chalk">
                    {room.data.memberCount}
                  </Figure>{" "}
                  {room.data.memberCount === 1 ? "member" : "members"}
                </span>
                <RoleBadge role={room.data.role} />
              </div>
            </div>

            <div className="flex shrink-0 flex-col gap-2">
              <Button asChild size="touch" variant="outline">
                <Link href={`/rooms/${slug}/members`}>
                  <Users aria-hidden="true" />
                  People
                </Link>
              </Button>
              <Button asChild size="touch" variant="outline">
                <Link href={`/rooms/${slug}/leaderboard${mockQuery}`}>
                  <Trophy aria-hidden="true" />
                  Leaderboard
                </Link>
              </Button>
            </div>
          </div>

          {/* Admin-only, and 0 for everyone else by contract — so this can key off
              the count alone without re-checking the role. Frozen money should be
              impossible to walk past. */}
          {room.data.openDisputeCount > 0 && (
            <Link
              href={`/rooms/${slug}/disputes${mockQuery}`}
              className="flex items-center justify-between gap-2 rounded-md border border-sindoor/40 bg-sindoor/[0.06] px-3 py-2 hover:bg-sindoor/10"
            >
              <span className="font-sans text-sm text-bone">
                <Figure size="sm" tone="sindoor">
                  {room.data.openDisputeCount}
                </Figure>{" "}
                {room.data.openDisputeCount === 1 ? "bet is" : "bets are"} frozen, waiting on you
              </span>
              <span className="shrink-0 font-sans text-xs font-medium text-sindoor">Settle it</span>
            </Link>
          )}
        </header>
      )}

      {bets.status === "loading" && <SkeletonRows rows={4} />}

      {bets.status === "error" && <ErrorState message={bets.error.message} onRetry={retryBets} />}

      {bets.status === "ready" &&
        (bets.data.bets.length === 0 ? (
          <EmptyState
            title="Nothing on the board"
            body="Quiet room. Put something up — two outcomes, a closing time, and what counts as the answer. It doesn’t have to be football."
            action={{ label: "Put a bet up", href: `/rooms/${slug}/bets/new` }}
            secondary={{ label: "Get people in", href: `/rooms/${slug}/members` }}
          />
        ) : (
          <ul className="flex flex-col gap-3">
            {bets.data.bets.map((bet) => (
              <li key={bet.id}>
                <BetRow bet={bet} serverTime={bets.data.serverTime} />
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}

/**
 * A bet, as a row. Three questions, in the order someone asks them: what is it,
 * how long have I got, and am I in.
 *
 * The pool figure inherits `bet.provisional` straight from the response rather than
 * being derived from the status here — the server owns that flag, and a list that
 * decides for itself when a number is real is the exact bug API.md calls out
 * ("a client that renders provisional odds as if they were final is a bug").
 */
function BetRow({ bet, serverTime }: { bet: BetSummary; serverTime: string }) {
  const stake = bet.myStakePaise === null ? null : BigInt(bet.myStakePaise);
  const outstanding = bet.myOutstandingPaise === null ? 0n : BigInt(bet.myOutstandingPaise);
  const owes = outstanding > 0n;

  // Only a live bet has a clock worth watching. On a settled one the countdown is
  // just a date nobody needs, and it'd compete with the result.
  const live = bet.status === "OPEN" || bet.status === "DRAFT";
  const reconciling = bet.status === "CLOSED";

  return (
    <Link
      href={`/rooms/${bet.roomSlug}/bets/${bet.id}`}
      className="flex flex-col gap-3 rounded-md border border-rule bg-panel p-4 hover:border-rule-strong focus-visible:border-rule-strong"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 className="min-w-0 font-display text-xl font-semibold leading-tight tracking-wide text-bone">
          {bet.title}
        </h2>
        <StatusBadge status={bet.status} size="sm" className="mt-0.5" />
      </div>

      <div className="flex items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim">
            Pool
          </span>
          <Money paise={bet.poolPaise} provisional={bet.provisional} size="lg" />
          <span className="font-sans text-xs text-chalk-dim">
            <Figure size="xs" tone="chalk">
              {bet.bettorCount}
            </Figure>{" "}
            in · <Figure size="xs" tone="chalk">{bet.outcomeCount}</Figure> outcomes · by{" "}
            {bet.creator.name}
          </span>
        </div>

        {live && (
          <Countdown
            to={bet.closesAt}
            serverTime={serverTime}
            label="Closes"
            pastLabel="Closed"
            className="shrink-0 items-end"
          />
        )}
        {reconciling && (
          <Countdown
            to={bet.reconcileBy}
            serverTime={serverTime}
            label="Reconcile by"
            pastLabel="Reconcile overdue"
            className="shrink-0 items-end"
          />
        )}
      </div>

      {/* Your line. `null` stake means no position at all — which is a different
          thing from ₹0 and has to read that way, or "I'm not in this" and "I'm in
          for nothing" become the same sentence. */}
      <div className="flex items-center justify-between gap-3 border-t border-rule pt-3">
        {stake === null ? (
          <span className="font-sans text-xs text-chalk-dim">You’re not in this one</span>
        ) : (
          <span className="flex items-baseline gap-1.5 font-sans text-xs text-chalk-dim">
            You’re in for <Money paise={bet.myStakePaise!} size="sm" tone="bone" />
          </span>
        )}

        {owes && (
          <span className="flex items-baseline gap-1.5">
            <span className="font-sans text-[10px] font-medium uppercase tracking-[0.09em] text-sindoor">
              Unpaid
            </span>
            <Money paise={bet.myOutstandingPaise!} tone="sindoor" size="sm" />
          </span>
        )}
      </div>
    </Link>
  );
}
