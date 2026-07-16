import { EmptyState } from "@/components/states";

/**
 * PLACEHOLDER — **F3 owns this route.** Replace this file wholesale; there is
 * nothing here worth keeping.
 *
 * It exists only so F2's click-through doesn't dead-end in a 404 when you tap a bet
 * row. F2 owns the room list and the rows that link here (TASKS.md: "F2 and F3 both
 * live under app/rooms/. Mild. F2 owns the room layout file outright"), so the link
 * is F2's and the destination is F3's.
 */
export default async function BetPagePlaceholder({
  params,
}: {
  params: Promise<{ slug: string; betId: string }>;
}) {
  const { slug } = await params;

  return (
    <div className="flex flex-col gap-4">
      <EmptyState
        title="The bet screen"
        body="F3 builds this one — the outcome table, the odds, and whether they’re real yet. The room and the rows that got you here are F2’s."
        action={{ label: "Back to the room", href: `/rooms/${slug}` }}
        secondary={{ label: "Kitchen sink", href: "/kitchen-sink" }}
      />
      <p className="text-center font-sans text-xs text-chalk-dim">
        Replace{" "}
        <code className="font-mono text-chalk">app/rooms/[slug]/bets/[betId]/page.tsx</code>.
      </p>
    </div>
  );
}
