"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronRight, Plus } from "lucide-react";
import { Money } from "@/components/money";
import { Figure } from "@/components/provisional";
import { RoleBadge } from "@/components/role-badge";
import { EmptyState, ErrorState, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { useAsync } from "@/hooks/use-async";
import { asScenario, listRooms } from "@/mocks/api";
import type { RoomSummary } from "@/types/api";

/**
 * Finding your room.
 *
 * The row's job, in priority order: **do I owe anyone money**, then what's live,
 * then everything else. Outstanding money is the only thing on this screen that
 * needs an action from you today — IDEA.md is explicit that the red dot does the
 * chasing so nobody has to nag in the group chat, and this is the first place it
 * gets to do that.
 */
export default function RoomsPage() {
  return (
    <Suspense fallback={<SkeletonRows rows={3} />}>
      <Rooms />
    </Suspense>
  );
}

function Rooms() {
  const scenario = asScenario(useSearchParams().get("mock"));
  const { state, retry } = useAsync(() => listRooms(scenario), `rooms:${scenario}`);

  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-bold leading-none tracking-wide text-bone">
          Your rooms
        </h1>
        <Button asChild size="touch" variant="outline">
          <Link href="/rooms/new">
            <Plus aria-hidden="true" />
            New room
          </Link>
        </Button>
      </header>

      {state.status === "loading" && <SkeletonRows rows={3} />}

      {state.status === "error" && <ErrorState message={state.error.message} onRetry={retry} />}

      {state.status === "ready" &&
        (state.data.rooms.length === 0 ? (
          <EmptyState
            title="No rooms yet"
            body="A room is just a group and its bets — Euros, Office, Random. Start one and send the link round, or wait for someone to send you theirs."
            action={{ label: "Start a room", href: "/rooms/new" }}
          />
        ) : (
          <ul className="flex flex-col divide-y divide-rule rounded-md border border-rule bg-panel">
            {state.data.rooms.map((room) => (
              <li key={room.id}>
                <RoomRow room={room} />
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}

function RoomRow({ room }: { room: RoomSummary }) {
  // A string of paise, straight off the wire — BigInt at the edge, never Number().
  // "0" and "000" both have to read as nothing owed, so compare the value, not the
  // string.
  const outstanding = BigInt(room.myOutstandingPaise);
  const owes = outstanding > 0n;

  return (
    <Link
      href={`/rooms/${room.slug}`}
      className="flex items-center gap-3 p-3 hover:bg-panel-high focus-visible:bg-panel-high"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-display text-xl font-semibold leading-none tracking-wide text-bone">
            {room.name}
          </span>
          <RoleBadge role={room.role} />
        </span>

        <span className="flex items-center gap-1.5 font-sans text-xs text-chalk-dim">
          <Figure size="xs" tone="chalk">
            {room.memberCount}
          </Figure>
          {room.memberCount === 1 ? "member" : "members"}
          <Dot />
          {room.openBetCount > 0 ? (
            <>
              <Figure size="xs" tone="chalk">
                {room.openBetCount}
              </Figure>
              open
            </>
          ) : (
            "nothing open"
          )}
        </span>
      </span>

      {owes ? (
        // The loudest thing on the row, on purpose. Not provisional: what you owe
        // is a number you committed to, and it doesn't move with the pool.
        <span className="flex shrink-0 flex-col items-end gap-0.5">
          <Money paise={room.myOutstandingPaise} tone="sindoor" size="sm" />
          <span className="font-sans text-[10px] font-medium uppercase tracking-[0.09em] text-sindoor">
            You owe
          </span>
        </span>
      ) : null}

      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-chalk-dim" />
    </Link>
  );
}

function Dot() {
  return (
    <span aria-hidden="true" className="text-rule-strong">
      ·
    </span>
  );
}
