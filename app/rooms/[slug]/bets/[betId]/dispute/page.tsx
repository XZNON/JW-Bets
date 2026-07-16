import { EmptyState } from "@/components/states";

/**
 * PLACEHOLDER — **F6 owns this route.** Raising a dispute: a reason, and a
 * plain explanation that it freezes payout and goes to the room admin
 * (TASKS.md).
 *
 * Exists so F3's "Raise a dispute" CTA doesn't dead-end. Replace wholesale.
 */
export default async function DisputePlaceholder({
  params,
}: {
  params: Promise<{ slug: string; betId: string }>;
}) {
  const { slug, betId } = await params;

  return (
    <EmptyState
      title="Raising a dispute"
      body="F6 builds this one — a reason, and a plain warning that it freezes payout until the room admin rules on it."
      action={{ label: "Back to the bet", href: `/rooms/${slug}/bets/${betId}` }}
      secondary={{ label: "Kitchen sink", href: "/kitchen-sink" }}
    />
  );
}
