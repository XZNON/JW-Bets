"use client";

import Link from "next/link";
import { Check, ChevronDown, LogOut, Plus } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/**
 * The chrome. A thin bar: which book you're in, and who you are. That's all the
 * navigation this app has — there is no landing page and never will be (IDEA.md),
 * and nobody here needs persuading, so the shell's job is to get out of the way.
 *
 * Takes plain data props rather than reading a session itself, so F2 can hand it
 * real auth state from a server component and the kitchen sink can hand it fakes.
 */

export interface ShellRoom {
  slug: string;
  name: string;
}

export interface ShellUser {
  name: string;
  image?: string | null;
}

export interface AppShellProps {
  rooms?: ShellRoom[];
  currentRoomSlug?: string;
  /** `null` when signed out. */
  user?: ShellUser | null;
  /**
   * Signed-out only: show the header's "Sign in" link. Off for the sign-in screen
   * itself, where it would be a button linking to the page you're already on.
   * (Added by F2.)
   */
  signInAction?: boolean;
  children: React.ReactNode;
}

export function AppShell({
  rooms = [],
  currentRoomSlug,
  user,
  signInAction = true,
  children,
}: AppShellProps) {
  const currentRoom = rooms.find((r) => r.slug === currentRoomSlug);

  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-0 z-40 border-b border-rule bg-board/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-3xl items-center gap-3 px-4">
          <Wordmark />

          {/* Gated on `user`, not just on `rooms`: rooms are private (a non-member
              gets 403 on every room route), so a signed-out visitor must never be
              shown the names of rooms they're not in — even if a caller passes some. */}
          {user && rooms.length > 0 && (
            <>
              <span aria-hidden="true" className="h-4 w-px shrink-0 bg-rule-strong" />
              <RoomSwitcher rooms={rooms} currentRoom={currentRoom} />
            </>
          )}

          <div className="ml-auto shrink-0">
            {user ? (
              <UserMenu user={user} />
            ) : (
              signInAction && (
                <Link
                  href="/signin"
                  className="rounded-sm font-sans text-sm font-medium text-chalk hover:text-bone"
                >
                  Sign in
                </Link>
              )
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-5">{children}</main>
    </div>
  );
}

/** Chalked on the slate, in the board face. Small — it's a book, not a brand. */
function Wordmark() {
  return (
    <Link
      href="/"
      className="shrink-0 rounded-sm font-display text-xl font-bold leading-none tracking-wide text-bone"
    >
      JW
      <span className="text-brass">.</span>
    </Link>
  );
}

function RoomSwitcher({
  rooms,
  currentRoom,
}: {
  rooms: ShellRoom[];
  currentRoom: ShellRoom | undefined;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "flex min-w-0 items-center gap-1 rounded-sm py-1 text-left",
          "font-display text-lg font-semibold leading-none text-bone",
          "hover:text-brass data-[state=open]:text-brass"
        )}
      >
        <span className="truncate">{currentRoom?.name ?? "Pick a room"}</span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-chalk-dim" />
      </DropdownMenuTrigger>

      <DropdownMenuContent align="start" className="min-w-56">
        <DropdownMenuLabel className="font-sans text-[10px] uppercase tracking-[0.12em] text-chalk-dim">
          Rooms
        </DropdownMenuLabel>

        {rooms.map((room) => {
          const isCurrent = room.slug === currentRoom?.slug;
          return (
            <DropdownMenuItem key={room.slug} asChild>
              <Link href={`/rooms/${room.slug}`} className="justify-between font-sans">
                <span className="truncate">{room.name}</span>
                {isCurrent && <Check aria-hidden="true" className="size-3.5 text-brass" />}
              </Link>
            </DropdownMenuItem>
          );
        })}

        <DropdownMenuSeparator />

        <DropdownMenuItem asChild>
          <Link href="/rooms/new" className="font-sans text-chalk">
            <Plus aria-hidden="true" className="size-3.5" />
            New room
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserMenu({ user }: { user: ShellUser }) {
  const initials = user.name.trim().slice(0, 2).toUpperCase();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex items-center rounded-full">
        <Avatar className="size-8 border border-rule-strong">
          {user.image && <AvatarImage src={user.image} alt="" />}
          <AvatarFallback className="bg-panel-high font-mono text-[11px] font-medium text-chalk">
            {initials}
          </AvatarFallback>
        </Avatar>
        <span className="sr-only">Account — {user.name}</span>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuLabel className="font-sans text-sm font-medium text-bone">
          {user.name}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="font-sans text-chalk">
          <LogOut aria-hidden="true" className="size-3.5" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
