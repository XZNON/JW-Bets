"use client";

import { Suspense, use } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { CalloutCard, LeaderRow, PodiumCard } from "@/components/leaderboard";
import { EmptyState, ErrorState, Skeleton, SkeletonRows } from "@/components/states";
import { useAsync } from "@/hooks/use-async";
import { formatAbsoluteIST } from "@/lib/ist";
import { asScenario, getLeaderboard, getSession } from "@/mocks/api";
import type { LeaderboardRow } from "@/types/api";

/**
 * The room leaderboard (F6) — the fun, and the one place the whole ledger becomes a
 * single number people screenshot into the group chat. Settled bets only: frozen and
 * refunded money never counts (docs/API.md), and the footer says so out loud.
 *
 * Brass discipline holds: the leader's net on the podium is the single brass figure;
 * every other net is moss/sindoor P&L, and the callouts are moss/sindoor too.
 */
export default function LeaderboardPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return (
    <Suspense fallback={<LeaderboardSkeleton />}>
      <LeaderboardScreen slug={slug} />
    </Suspense>
  );
}

function LeaderboardScreen({ slug }: { slug: string }) {
  const rawMock = useSearchParams().get("mock");
  const scenario = asScenario(rawMock);
  const mockQuery = rawMock ? `?mock=${rawMock}` : "";

  const { state, retry } = useAsync(() => getLeaderboard(slug, scenario), `leaderboard:${slug}:${scenario}`);
  const { state: session } = useAsync(() => getSession(scenario), `leaderboard-session:${scenario}`);
  const currentUserId = session.status === "ready" ? (session.data.user?.id ?? null) : null;

  return (
    <div className="flex flex-col gap-6">
      <Link
        href={`/rooms/${slug}${mockQuery}`}
        className="-ml-1 inline-flex w-fit items-center gap-1 rounded-sm font-sans text-xs text-chalk hover:text-bone"
      >
        <ArrowLeft aria-hidden="true" className="size-3.5" />
        Back to the room
      </Link>

      <h1 className="font-display text-3xl font-bold leading-none tracking-wide text-bone">Leaderboard</h1>

      {state.status === "loading" && <LeaderboardSkeleton bare />}

      {state.status === "error" && <ErrorState message={state.error.message} onRetry={retry} />}

      {state.status === "ready" &&
        (state.data.rows.length === 0 ? (
          <EmptyState
            title="Nothing settled yet"
            body="The ledger starts when the first pot pays out. Get a bet over the line and this fills up."
            action={{ label: "Back to the room", href: `/rooms/${slug}${mockQuery}` }}
          />
        ) : (
          <LeaderboardBody
            rows={state.data.rows}
            generatedAt={state.data.generatedAt}
            slug={slug}
            mockQuery={mockQuery}
            currentUserId={currentUserId}
          />
        ))}
    </div>
  );
}

function LeaderboardBody({
  rows,
  generatedAt,
  slug,
  mockQuery,
  currentUserId,
}: {
  rows: LeaderboardRow[];
  generatedAt: string;
  slug: string;
  mockQuery: string;
  currentUserId: string | null;
}) {
  const [leader, ...ladder] = rows;

  // The room-wide callouts: the single biggest win, and the single worst call.
  const biggestWinRow = rows.reduce((best, r) =>
    BigInt(r.biggestWinPaise) > BigInt(best.biggestWinPaise) ? r : best,
  );
  const worstCallRow = rows.reduce((worst, r) =>
    BigInt(r.worstCallPaise) < BigInt(worst.worstCallPaise) ? r : worst,
  );

  return (
    <div className="flex flex-col gap-4">
      <PodiumCard
        row={leader}
        roomSlug={slug}
        mockQuery={mockQuery}
        isYou={leader.user.id === currentUserId}
      />

      {ladder.length > 0 && (
        <div className="flex flex-col divide-y divide-rule rounded-md border border-rule bg-panel">
          {ladder.map((row) => (
            <LeaderRow key={row.user.id} row={row} isYou={row.user.id === currentUserId} />
          ))}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <CalloutCard kind="biggestWin" row={biggestWinRow} roomSlug={slug} mockQuery={mockQuery} />
        <CalloutCard kind="worstCall" row={worstCallRow} roomSlug={slug} mockQuery={mockQuery} />
      </div>

      <p className="font-sans text-xs leading-relaxed text-chalk-dim">
        Settled bets only — frozen and refunded money doesn’t count.{" "}
        <span className="font-mono">Updated {formatAbsoluteIST(Date.parse(generatedAt))}</span>
      </p>
    </div>
  );
}

function LeaderboardSkeleton({ bare = false }: { bare?: boolean }) {
  const body = (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-36 w-full" />
      <SkeletonRows rows={5} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    </div>
  );
  if (bare) return body;
  return (
    <div className="flex flex-col gap-6">
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-8 w-48" />
      {body}
    </div>
  );
}
