"use client";

import { Suspense, use, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Money } from "@/components/money";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { useAsync } from "@/hooks/use-async";
import { disputeConsequences } from "@/lib/dispute-consequences";
import { cn } from "@/lib/utils";
import { asScenario, getRoom, getSession, listRoomDisputes, resolveDispute } from "@/mocks/api";
import type { Dispute, DisputeDecision, DisputeQueueRow } from "@/types/api";
import { ConfirmDialog } from "../bets/[betId]/reconcile/confirm-dialog";

/**
 * The admin dispute queue (F6). Every frozen bet in the room, with the criteria the
 * admin is judging against shipped alongside each one, and the two verdicts spelled
 * out in the money terms they actually have — the same `disputeConsequences` copy the
 * raise screen shows the bettor.
 *
 * The one rule that shapes this screen: a creator can never rule on their own bet,
 * even as an admin (docs/API.md). So a row on the admin's OWN bet is pre-disabled
 * with the honest reason, rather than letting them tap and eat a `BET_DISPUTED`.
 */

type Filter = "OPEN" | "UPHELD" | "REJECTED" | "all";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "OPEN", label: "Open" },
  { value: "UPHELD", label: "Upheld" },
  { value: "REJECTED", label: "Rejected" },
  { value: "all", label: "All" },
];

export default function DisputeQueuePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return (
    <Suspense fallback={<SkeletonRows rows={4} />}>
      <QueueScreen slug={slug} />
    </Suspense>
  );
}

function QueueScreen({ slug }: { slug: string }) {
  const rawMock = useSearchParams().get("mock");
  const scenario = asScenario(rawMock);
  const mockQuery = rawMock ? `?mock=${rawMock}` : "";

  const [filter, setFilter] = useState<Filter>("OPEN");

  const { state: room } = useAsync(() => getRoom(slug, scenario), `disputes-room:${slug}:${scenario}`);
  const { state: session } = useAsync(() => getSession(scenario), `disputes-session:${scenario}`);
  const { state: queue, retry } = useAsync(
    () => listRoomDisputes(slug, filter, scenario),
    `disputes:${slug}:${filter}:${scenario}`,
  );

  // Patched in place by dispute id from each resolve response (the use-reconcile
  // pattern); frozen per (filter, load), never re-sorted here.
  const [rows, setRows] = useState<DisputeQueueRow[] | null>(null);
  useEffect(() => {
    if (queue.status === "ready") setRows(queue.data.disputes);
  }, [queue.status, queue.data]);

  const currentUserId = session.status === "ready" ? (session.data.user?.id ?? null) : null;

  // Non-member / not-found — same screen, no retry (a retry can't grant access).
  if (room.status === "error") {
    // FORBIDDEN / NOT_FOUND don't fix themselves on a retry — the way out is a link.
    return (
      <ErrorState
        message={room.error.message}
        action={{ label: "Back to the room", href: `/rooms/${slug}${mockQuery}` }}
      />
    );
  }

  // Admin-only. A plain member gets the honest wall, no retry.
  if (room.status === "ready" && room.data.role !== "ADMIN") {
    return (
      <div className="flex flex-col gap-6">
        <BackLink slug={slug} mockQuery={mockQuery} />
        <ErrorState
          message="Only a room admin can settle disputes. Ask an admin to take a look."
          action={{ label: "Back to the room", href: `/rooms/${slug}${mockQuery}` }}
        />
      </div>
    );
  }

  function onResolved(disputeId: string, updated: Dispute) {
    setRows((prev) => {
      if (!prev) return prev;
      const patched = prev.map((r) => (r.dispute.id === disputeId ? { ...r, dispute: updated } : r));
      // A resolved dispute leaves a status-scoped filter.
      if (filter === "all") return patched;
      return patched.filter((r) => r.dispute.status === filter);
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <BackLink slug={slug} mockQuery={mockQuery} />

      <header className="flex flex-col gap-3">
        <h1 className="font-display text-3xl font-bold leading-none tracking-wide text-bone">Disputes</h1>
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              onClick={() => setFilter(f.value)}
              aria-pressed={filter === f.value}
              className={cn(
                "min-h-9 rounded-sm border px-3 py-1 font-sans text-xs font-medium transition-colors",
                filter === f.value
                  ? "border-bone bg-panel-high text-bone"
                  : "border-rule bg-panel text-chalk hover:border-rule-strong",
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </header>

      {queue.status === "loading" && <SkeletonRows rows={3} />}

      {queue.status === "error" && (
        <ErrorState
          message={queue.error.message}
          onRetry={queue.error.code === "NOT_ADMIN" || queue.error.code === "FORBIDDEN" ? undefined : retry}
        />
      )}

      {queue.status === "ready" &&
        (rows && rows.length > 0 ? (
          <div className="flex flex-col gap-4">
            {rows.map((row) => (
              <DisputeCard
                key={row.dispute.id}
                row={row}
                currentUserId={currentUserId}
                mockQuery={mockQuery}
                slug={slug}
                onResolved={onResolved}
              />
            ))}
          </div>
        ) : (
          <EmptyState
            title={filter === "OPEN" ? "Nothing frozen" : "Nothing here"}
            body={
              filter === "OPEN"
                ? "No open disputes. Good sign — the money’s moving the way it should."
                : "No disputes match this filter yet."
            }
            action={{ label: "Back to the room", href: `/rooms/${slug}${mockQuery}` }}
          />
        ))}
    </div>
  );
}

function BackLink({ slug, mockQuery }: { slug: string; mockQuery: string }) {
  return (
    <Link
      href={`/rooms/${slug}${mockQuery}`}
      className="-ml-1 inline-flex w-fit items-center gap-1 rounded-sm font-sans text-xs text-chalk hover:text-bone"
    >
      <ArrowLeft aria-hidden="true" className="size-3.5" />
      Back to the room
    </Link>
  );
}

function DisputeCard({
  row,
  currentUserId,
  mockQuery,
  slug,
  onResolved,
}: {
  row: DisputeQueueRow;
  currentUserId: string | null;
  mockQuery: string;
  slug: string;
  onResolved: (disputeId: string, updated: Dispute) => void;
}) {
  const { dispute, bet } = row;
  const consequences = disputeConsequences(dispute.raisedAgainst, bet.winningOutcome?.label ?? null);
  const isOpen = dispute.status === "OPEN";
  const barred = currentUserId !== null && bet.creator.id === currentUserId;

  return (
    <section
      className={cn(
        "flex flex-col gap-3 rounded-md border p-4",
        isOpen ? "border-sindoor/45 bg-sindoor/[0.07]" : "border-rule bg-panel/60",
      )}
    >
      {/* Bet title + frozen pool + creator. */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <Link
            href={`/rooms/${slug}/bets/${bet.id}${mockQuery}`}
            className="min-w-0 font-display text-xl font-semibold leading-tight tracking-wide text-bone hover:text-brass"
          >
            {bet.title}
          </Link>
          <span className="font-sans text-xs text-chalk-dim">by {bet.creator.name}</span>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-0.5">
          <span className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim">
            {isOpen ? "Frozen pool" : "Pool"}
          </span>
          <Money
            paise={bet.poolPaise}
            size="sm"
            tone={isOpen ? "sindoor" : "bone"}
            className={isOpen ? "rule-dashed chalk-dust font-normal" : undefined}
          />
        </div>
      </div>

      {/* What's challenged. */}
      <p className="font-sans text-sm text-chalk">
        {dispute.raisedAgainst === "VOID" ? (
          <>Challenging {bet.creator.name}’s call-off.</>
        ) : (
          <>
            Challenging the result:{" "}
            <span className="text-bone">{bet.winningOutcome?.label ?? "the called result"}</span>.
          </>
        )}
      </p>

      {/* The reason — a block quote. */}
      <blockquote className="border-l-2 border-sindoor/40 pl-3.5">
        <p className="font-sans text-sm leading-relaxed text-bone">{dispute.reason}</p>
        <footer className="mt-1 font-sans text-xs text-chalk-dim">Raised by {dispute.raisedBy.name}</footer>
      </blockquote>

      {/* The criteria — the document being judged against, visually distinct. */}
      <div className="flex flex-col gap-1 rounded-md border border-rule-strong bg-board/60 p-3">
        <span className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim">
          What counts as the answer
        </span>
        <p className="font-sans text-sm leading-relaxed text-bone">{bet.resolutionCriteria}</p>
      </div>

      {isOpen ? (
        barred ? (
          <div className="rounded-md border border-dashed border-rule-strong bg-panel/40 px-3 py-2.5">
            <p className="font-sans text-xs text-chalk-dim">
              You created this bet — someone other than you has to settle it.
            </p>
          </div>
        ) : (
          <ResolveActions row={row} consequences={consequences} onResolved={onResolved} />
        )
      ) : (
        <ResolvedFooter dispute={dispute} />
      )}
    </section>
  );
}

function ResolveActions({
  row,
  consequences,
  onResolved,
}: {
  row: DisputeQueueRow;
  consequences: ReturnType<typeof disputeConsequences>;
  onResolved: (disputeId: string, updated: Dispute) => void;
}) {
  const { dispute, bet } = row;
  // Which verdict ends in a VOID/refund is the destructive one.
  const upholdVoids = dispute.raisedAgainst === "RESOLVED";

  async function resolve(decision: DisputeDecision, note: string) {
    const res = await resolveDispute(dispute.id, decision, note);
    onResolved(dispute.id, res.dispute);
  }

  return (
    <div className="flex flex-wrap gap-2 border-t border-sindoor/20 pt-3">
      <ConfirmDialog
        trigger={
          <Button type="button" size="touch" variant={upholdVoids ? "destructive" : "default"}>
            Uphold
          </Button>
        }
        title="Uphold this dispute?"
        description={<ConsequenceBody cell={consequences.uphold} poolPaise={bet.poolPaise} creator={bet.creator.name} />}
        confirmLabel={consequences.uphold.label}
        pendingLabel="Ruling…"
        variant={upholdVoids ? "destructive" : "default"}
        requireReason
        reasonLabel="Your reasoning — everyone sees this."
        reasonPlaceholder="Say how you read the criteria against what happened."
        onConfirm={(note) => resolve("UPHELD", note)}
      />
      <ConfirmDialog
        trigger={
          <Button type="button" size="touch" variant={upholdVoids ? "default" : "destructive"}>
            Reject
          </Button>
        }
        title="Reject this dispute?"
        description={<ConsequenceBody cell={consequences.reject} poolPaise={bet.poolPaise} creator={bet.creator.name} />}
        confirmLabel={consequences.reject.label}
        pendingLabel="Ruling…"
        variant={upholdVoids ? "default" : "destructive"}
        requireReason
        reasonLabel="Your reasoning — everyone sees this."
        reasonPlaceholder="Say how you read the criteria against what happened."
        onConfirm={(note) => resolve("REJECTED", note)}
      />
    </div>
  );
}

function ConsequenceBody({
  cell,
  poolPaise,
  creator,
}: {
  cell: { label: string; body: string };
  poolPaise: string;
  creator: string;
}) {
  return (
    <>
      <p className="font-sans text-sm leading-relaxed text-bone">{cell.body}</p>
      <p className="inline-flex flex-wrap items-baseline gap-1.5 font-sans text-xs text-chalk-dim">
        The pool is
        <Money paise={poolPaise} size="xs" tone="bone" />— {creator}’s bet.
      </p>
    </>
  );
}

function ResolvedFooter({ dispute }: { dispute: Dispute }) {
  const upheld = dispute.status === "UPHELD";
  return (
    <div className="flex flex-col gap-1.5 border-t border-rule pt-3">
      <div className="flex items-center gap-2">
        <span
          className={cn(
            "rounded-sm border px-1.5 py-0.5 font-sans text-[10px] font-medium uppercase tracking-[0.09em]",
            upheld ? "border-sindoor/50 text-sindoor" : "border-moss/50 text-moss",
          )}
        >
          {upheld ? "Upheld" : "Rejected"}
        </span>
        {dispute.resolvedBy && (
          <span className="font-sans text-xs text-chalk-dim">settled by {dispute.resolvedBy.name}</span>
        )}
      </div>
      {dispute.resolutionNote && (
        <p className="font-sans text-sm leading-relaxed text-chalk">{dispute.resolutionNote}</p>
      )}
    </div>
  );
}
