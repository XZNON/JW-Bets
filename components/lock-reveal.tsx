"use client";

import { useEffect, useRef, useState } from "react";
import type { BetStatus } from "@/components/status-badge";

/**
 * The payoff for the whole reconciliation phase (IDEA.md), and the thing F3
 * exists to get right. `<Odds>` already goes chalk → brass the instant
 * `provisional` flips false — the data swap is free. This is only about making
 * that instant land as a moment rather than a layout jump.
 *
 * Fires on either of the two ways a real person actually encounters a lock:
 *
 * 1. **A live transition** — the client was already looking at the bet CLOSED,
 *    and a refetch comes back LOCKED. Nobody's staring at the screen at the
 *    literal millisecond of lock, so the page has to be polling for this while
 *    CLOSED (see the bet screen's poll effect) for there to be a transition to
 *    observe at all.
 * 2. **First view of an already-LOCKED bet this session** — someone opens a
 *    link to a bet that locked while they weren't looking. `sessionStorage`,
 *    keyed by betId, so it plays once and never again for the rest of the
 *    session — reopening the same bet a minute later shouldn't replay it.
 */
export function useLockReveal(betId: string, status: BetStatus | undefined) {
  const prevStatus = useRef<BetStatus | undefined>(undefined);
  const [revealing, setRevealing] = useState(false);
  const [announce, setAnnounce] = useState(false);

  useEffect(() => {
    if (status === undefined) return;

    const key = `jwbets:lock-reveal:${betId}`;
    const seen = typeof window !== "undefined" && window.sessionStorage.getItem(key) === "1";

    const justLocked = prevStatus.current === "CLOSED" && status === "LOCKED";
    const freshlyOpenedLocked = prevStatus.current === undefined && status === "LOCKED" && !seen;

    if (justLocked || freshlyOpenedLocked) {
      setRevealing(true);
      setAnnounce(true);
      if (typeof window !== "undefined") window.sessionStorage.setItem(key, "1");
      // The sweep is ~1s of staggered rows at most; clearing the flag after
      // lets a genuinely later CLOSED→LOCKED transition (a different bet
      // re-using the hook, or a retry) replay cleanly rather than getting
      // stuck "on" forever.
      const id = window.setTimeout(() => setRevealing(false), 1400);
      prevStatus.current = status;
      return () => window.clearTimeout(id);
    }

    prevStatus.current = status;
  }, [betId, status]);

  return { revealing, announce };
}

/**
 * Per-row props for the sweep: a staggered settle-in (chalk-dust unfocusing
 * into sharp) plus a brass-tinted highlight that wipes left-to-right across
 * the row — "a cloth going across the slate". Spread onto whatever element
 * wraps each `<OutcomeRow>`.
 *
 * Both keyframes are `animation-fill-mode: both` starting from a valid
 * "before" frame and ending on the valid "after" one (globals.css), so under
 * `prefers-reduced-motion` — which zeroes every duration globally — this snaps
 * straight to the correct end state instead of getting stuck mid-wipe.
 */
export function revealRowProps(index: number, revealing: boolean): React.HTMLAttributes<HTMLDivElement> {
  if (!revealing) return {};
  return {
    className: "lock-reveal-row",
    "data-sweeping": "true",
    style: { "--lock-reveal-i": index } as React.CSSProperties,
  } as React.HTMLAttributes<HTMLDivElement>;
}

/** One-shot "Odds are final" — the reveal is information, not just decoration. */
export function LockRevealAnnouncement({ announce }: { announce: boolean }) {
  return (
    <p aria-live="polite" className="sr-only">
      {announce ? "Odds are final." : ""}
    </p>
  );
}
