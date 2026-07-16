"use client";

import { Suspense, use, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ErrorState, Skeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { useAsync } from "@/hooks/use-async";
import { getRoom, getSession, hasJoined, joinRoom } from "@/mocks/api";
import { isApiError } from "@/types/api";

/**
 * The other end of the WhatsApp link.
 *
 * This is the app's actual front door — for most people it's the *first* screen
 * they ever see, arriving from a group chat with no idea what this is. So it says
 * what the room is and what joining means, then gets out of the way.
 *
 * Joining is **idempotent** (docs/API.md): tapping the link twice is a no-op, not
 * an error, so the second tap just opens the room.
 *
 * Signed out, it bounces to /signin carrying a callbackUrl back to here — the whole
 * point of magic-link auth is one tap from WhatsApp, and losing the invite on the
 * way through the login screen would break exactly that.
 */
export default function JoinPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return (
    <Suspense fallback={<Skeleton className="h-40 w-full" />}>
      <Join slug={slug} />
    </Suspense>
  );
}

function Join({ slug }: { slug: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token");

  const { state: session } = useAsync(() => getSession(), "session");
  const { state: room } = useAsync(() => getRoom(slug), `room:${slug}`);

  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A link with no token can't be honoured — the token IS the invite, the slug
  // isn't. Say so plainly: the usual cause is a chat app mangling the URL, and the
  // fix is "ask for it again", not anything this person can do here.
  if (!token) {
    return (
      <ErrorState
        message="This invite link is missing its code — chat apps sometimes chop the end off. Ask whoever sent it to paste it again."
        action={{ label: "Your rooms", href: "/rooms" }}
      />
    );
  }

  if (room.status === "error") {
    return (
      <ErrorState message={room.error.message} action={{ label: "Your rooms", href: "/rooms" }} />
    );
  }

  if (session.status === "loading" || room.status === "loading") {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-4 w-40" />
        <Skeleton className="mt-2 h-11 w-full max-w-sm" />
      </div>
    );
  }

  if (session.status === "error") {
    return <ErrorState message={session.error.message} action={{ label: "Sign in", href: "/signin" }} />;
  }

  const signedIn = session.data.user !== null;
  const alreadyIn = hasJoined(slug);

  async function onJoin() {
    setError(null);
    setJoining(true);
    try {
      await joinRoom(slug, token!);
      router.push(`/rooms/${slug}`);
    } catch (err) {
      setError(isApiError(err) ? err.message : "Couldn’t join. Try again.");
      setJoining(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-sm flex-col gap-6 py-6">
      <header className="flex flex-col gap-2">
        <span className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim">
          You’ve been invited to
        </span>
        <h1 className="font-display text-4xl font-bold leading-none tracking-wide text-bone">
          {room.data.name}
        </h1>
        <p className="font-sans text-sm leading-relaxed text-chalk">
          {/* One expression, not a count and a ternary spliced into prose: JSX
              collapses the whitespace around an expression at a line break, and
              this sentence read "7 people arein here" until it didn't. */}
          {`${room.data.memberCount} ${room.data.memberCount === 1 ? "person is" : "people are"} in here, betting against each other and paying up over UPI. Every bet, every amount and everyone’s name is visible to everyone in the room.`}
        </p>
        <p className="font-sans text-xs leading-relaxed text-chalk-dim">
          The site keeps the book. It never touches the money.
        </p>
      </header>

      {error && <ErrorState message={error} />}

      {!signedIn ? (
        <div className="flex flex-col gap-2">
          <Button
            size="touch"
            onClick={() =>
              router.push(`/signin?callbackUrl=${encodeURIComponent(`/rooms/${slug}/join?token=${token}`)}`)
            }
          >
            Sign in to join
          </Button>
          <p className="font-sans text-xs text-chalk-dim">
            No password — we’ll email you a link.
          </p>
        </div>
      ) : alreadyIn ? (
        // Idempotent: they're already in, so there's nothing to do but open it.
        <div className="flex flex-col gap-2">
          <Button size="touch" onClick={() => router.push(`/rooms/${slug}`)}>
            You’re already in — open it
          </Button>
        </div>
      ) : (
        <Button size="touch" onClick={onJoin} disabled={joining}>
          {joining ? "Joining…" : `Join ${room.data.name}`}
        </Button>
      )}
    </div>
  );
}
