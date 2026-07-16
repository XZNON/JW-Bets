"use client";

import { useState } from "react";
import { LockRevealAnnouncement, revealRowProps } from "@/components/lock-reveal";
import { Money } from "@/components/money";
import { Odds } from "@/components/odds";
import { Button } from "@/components/ui/button";

/**
 * A standalone rehearsal of the lock reveal, since the real one only fires on
 * a live CLOSED→LOCKED transition (or once per session on first view) — a
 * state you can only reach by commenting out a line is a state nobody
 * reviews. On the real bet screen, `?mock=locking` does the same job against
 * live data; this is the always-available version for a design review.
 */
const ROWS = [
  { label: "Arsenal", before: "2.35", after: "2.11" },
  { label: "Chelsea", before: "4.10", after: "3.95" },
  { label: "Spurs", before: "6.60", after: "7.20" },
];

export function LockRevealDemo() {
  const [phase, setPhase] = useState<"before" | "revealing" | "after">("before");

  function play() {
    setPhase("before");
    // One tick so React actually paints the "before" frame before the sweep
    // starts — without it the state changes so close together that there's
    // nothing to sweep from.
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        setPhase("revealing");
        window.setTimeout(() => setPhase("after"), 1400);
      }, 30);
    });
  }

  const locked = phase !== "before";
  const revealing = phase === "revealing";

  return (
    <div className="flex flex-col gap-3">
      <LockRevealAnnouncement announce={phase === "after"} />
      <div className="flex flex-col gap-2">
        {ROWS.map((row, i) => (
          <div
            key={row.label}
            {...revealRowProps(i, revealing)}
            className={`flex items-center justify-between gap-3 rounded-md border border-rule bg-panel p-3 ${revealRowProps(i, revealing).className ?? ""}`}
          >
            <span className="font-sans text-sm text-bone">{row.label}</span>
            <div className="flex items-center gap-3">
              <Money paise={locked ? "3000000" : "2750000"} provisional={!locked} size="xs" tone="chalk" />
              <Odds value={locked ? row.after : row.before} provisional={!locked} tone="brass" size="lg" />
            </div>
          </div>
        ))}
      </div>
      <Button size="touch" variant="outline" onClick={play} className="self-start">
        Play the reveal
      </Button>
    </div>
  );
}
