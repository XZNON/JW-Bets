import { EmptyState } from "@/components/states";

/**
 * PLACEHOLDER — **F4 owns this route.** Place-a-bet / top-up, the live odds
 * preview, UPI ID + QR, "I've sent it" (TASKS.md).
 *
 * Exists so F3's "Place a bet" / "Top up" CTA doesn't dead-end. Replace wholesale.
 */
export default async function PlaceBetPlaceholder({
  params,
}: {
  params: Promise<{ slug: string; betId: string }>;
}) {
  const { slug, betId } = await params;

  return (
    <EmptyState
      title="Putting money in"
      body="F4 builds this one — pick an outcome, live odds preview as you type, the creator's UPI ID and QR, then “I've sent it”."
      action={{ label: "Back to the bet", href: `/rooms/${slug}/bets/${betId}` }}
      secondary={{ label: "Kitchen sink", href: "/kitchen-sink" }}
    />
  );
}
