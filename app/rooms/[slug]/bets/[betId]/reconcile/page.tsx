import { EmptyState } from "@/components/states";

/**
 * PLACEHOLDER — **F5 owns this route.** The creator's console: reconcile,
 * lock (with the before/after), resolve, payouts, void/refund, reopen, manual
 * close, and publishing a `DRAFT` (TASKS.md).
 *
 * Exists so F3's "Creator tools" / "Publish" CTA doesn't dead-end. Replace wholesale.
 */
export default async function ReconcilePlaceholder({
  params,
}: {
  params: Promise<{ slug: string; betId: string }>;
}) {
  const { slug, betId } = await params;

  return (
    <EmptyState
      title="The creator's console"
      body="F5 builds this one — reconciling ~20 confirmations, locking the pool, resolving the winner, and paying out."
      action={{ label: "Back to the bet", href: `/rooms/${slug}/bets/${betId}` }}
      secondary={{ label: "Kitchen sink", href: "/kitchen-sink" }}
    />
  );
}
