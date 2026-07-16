"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createRoom } from "@/mocks/api";
import { isApiError } from "@/types/api";

/**
 * One field. A room is a name and the people in it — everything else (bets,
 * leaderboard, disputes) accretes later, and asking for any of it up front would be
 * a form standing between someone and the thing they came to do.
 *
 * The client does not send a slug: the server derives it, keeps it unique, and
 * suffixes collisions (docs/API.md). So there's no "your URL will be…" preview here
 * — it'd be a guess, and a guess about a URL people are about to paste into WhatsApp
 * is worse than saying nothing.
 */
const MAX_NAME = 60;

export default function NewRoomPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const room = await createRoom(name);
      // Straight into the room you just made — the next thing you want is the
      // invite link, and it's one tap from there.
      router.push(`/rooms/${room.slug}`);
    } catch (err) {
      setError(
        isApiError(err) ? (err.fields.name ?? err.message) : "Couldn’t create that room. Try again."
      );
      setSubmitting(false);
    }
  }

  const tooLong = name.trim().length > MAX_NAME;

  return (
    <div className="flex max-w-sm flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Link
          href="/rooms"
          className="-ml-1 inline-flex w-fit items-center gap-1 rounded-sm font-sans text-xs text-chalk hover:text-bone"
        >
          <ArrowLeft aria-hidden="true" className="size-3.5" />
          Your rooms
        </Link>

        <header className="flex flex-col gap-2">
          <h1 className="font-display text-3xl font-bold leading-none tracking-wide text-bone">
            Start a room
          </h1>
          <p className="font-sans text-sm leading-relaxed text-chalk">
            Name it after the thing you’re betting on — Euros 2028, Office, Random. You’ll
            be its admin, and you can invite everyone else once it exists.
          </p>
        </header>
      </div>

      <form onSubmit={onSubmit} className="flex flex-col gap-3" noValidate>
        <label
          htmlFor="name"
          className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim"
        >
          Room name
        </label>
        <Input
          id="name"
          name="name"
          autoFocus
          required
          maxLength={120}
          placeholder="Euros 2028"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (error) setError(null);
          }}
          aria-invalid={error || tooLong ? true : undefined}
          aria-describedby={error || tooLong ? "name-error" : undefined}
          disabled={submitting}
        />

        {/* Client-side because the server enforces it regardless (API.md), and
            finding out about a 60-character cap after a round trip is a worse way
            to learn it. */}
        {(error || tooLong) && (
          <p id="name-error" role="alert" className="font-sans text-xs text-sindoor">
            {error ?? `That's ${name.trim().length} characters — ${MAX_NAME} is the limit.`}
          </p>
        )}

        <Button
          type="submit"
          size="touch"
          disabled={submitting || name.trim().length === 0 || tooLong}
        >
          {submitting ? "Creating…" : "Create room"}
        </Button>
      </form>
    </div>
  );
}
