import { EmptyState } from "@/components/states";

/**
 * PLACEHOLDER — the create-bet form belongs to the creator's track (F5, per
 * `.agent/TASKS.md`'s "creator's own timeline controls"; B4 is its backend).
 * Replace this file wholesale.
 *
 * It exists because F2's empty room state invites you to put a bet up, and an
 * invitation that 404s is worse than no invitation. A static segment, so it wins
 * over the sibling `[betId]` route rather than being swallowed by it.
 */
export default async function NewBetPlaceholder({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  return (
    <div className="flex flex-col gap-4">
      <EmptyState
        title="Putting a bet up"
        body="Title, two or more outcomes, the timeline, and — the one that stops the argument — what counts as the answer. Not built yet."
        action={{ label: "Back to the room", href: `/rooms/${slug}` }}
      />
      <p className="text-center font-sans text-xs text-chalk-dim">
        Replace <code className="font-mono text-chalk">app/rooms/[slug]/bets/new/page.tsx</code>.
      </p>
    </div>
  );
}
