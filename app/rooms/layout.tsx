"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useSyncExternalStore } from "react";
import { AppShell } from "@/components/app-shell";
import { useAsync } from "@/hooks/use-async";
import {
  asScenario,
  getRoomsRevision,
  getRoomsRevisionServer,
  getSession,
  listRooms,
  subscribeRooms,
} from "@/mocks/api";

/**
 * The shell for every room screen. **F2 owns this file outright** (TASKS.md), so
 * F3–F6 add screens under `app/rooms/` without touching the chrome.
 *
 * It loads the session and the room list once, here, rather than on each screen —
 * the switcher is on every one of them, and three screens each fetching their own
 * copy is three chances for them to disagree about which room you're in.
 *
 * The shell renders immediately with whatever it has: a slow room list must not
 * hold back the page's actual content. `<AppShell>` already handles `rooms=[]` and
 * `user=null` by hiding the switcher, so there's no skeleton to design here.
 */
export default function RoomsLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<AppShell>{children}</AppShell>}>
      <RoomsShell>{children}</RoomsShell>
    </Suspense>
  );
}

function RoomsShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const scenario = asScenario(useSearchParams().get("mock"));

  const { state: session } = useAsync(() => getSession(), "session");

  // Creating or joining a room changes this list from a screen that isn't this one,
  // so the switcher subscribes rather than reading once on mount.
  const revision = useSyncExternalStore(subscribeRooms, getRoomsRevision, getRoomsRevisionServer);

  // The switcher is chrome: it must not inherit the page's `?mock=error`, or every
  // screen's error state would come with a broken header attached and you'd never
  // see the state you were trying to look at.
  const { state: rooms } = useAsync(
    () => listRooms(scenario === "empty" ? "empty" : "ok"),
    `rooms:${scenario}:${revision}`
  );

  // `/rooms/euros-2028/members` → `euros-2028`. `/rooms` and `/rooms/new` → undefined,
  // which is what puts the switcher in its "Pick a room" state.
  const segment = pathname.split("/")[2];
  const currentRoomSlug = segment && segment !== "new" ? segment : undefined;

  return (
    <AppShell
      user={session.data?.user ?? undefined}
      rooms={rooms.data?.rooms.map((r) => ({ slug: r.slug, name: r.name })) ?? []}
      currentRoomSlug={currentRoomSlug}
    >
      {children}
    </AppShell>
  );
}
