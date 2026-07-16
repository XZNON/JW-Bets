import { cn } from "@/lib/utils";
import type { RoomRole } from "@/types/api";

/**
 * Admin, on a member row.
 *
 * Deliberately quiet, and deliberately not brass. Admin is a *job*, not a rank —
 * they hand out invites and settle disputes (IDEA.md) — and brass is reserved for
 * a number that's actually true. A room full of gold badges would spend the app's
 * single loudest colour on org chart.
 *
 * MEMBER renders nothing. Everyone in the room is a member; saying so on eighteen
 * rows is noise, and it'd make the one row that matters harder to spot, not easier.
 */
export function RoleBadge({ role, className }: { role: RoomRole; className?: string }) {
  if (role !== "ADMIN") return null;

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-sm border border-rule-strong bg-panel-high",
        "px-1.5 py-0.5 font-sans text-[10px] font-medium uppercase tracking-[0.09em] text-chalk",
        className
      )}
    >
      Admin
    </span>
  );
}
