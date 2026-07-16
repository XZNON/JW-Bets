"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { Figure, type FigureTone } from "./provisional";

/**
 * A live countdown that shows both the relative time ("in 4h 12m") and the absolute
 * one ("Fri 18 Jul, 11:59 pm"). Both, always: the relative answers "do I have time
 * for another pint" and the absolute answers "what time do I need to be back".
 *
 * Two rules from the docs shape this, and neither is optional:
 *
 * 1. It ticks off `serverTime`, never the device clock. API.md: the device clock is
 *    "wrong, in another timezone, or being cheated with". We capture the skew once
 *    on mount and tick against the corrected clock.
 *
 * 2. It is NOT authoritative. PLAN.md invariant 4 — server time decides whether a
 *    bet is late, and the server rejects late money regardless of what this said.
 *    The offset we capture includes network latency, so this reads very slightly
 *    generous (by the response's flight time). Handling the resulting `BET_CLOSED`
 *    gracefully is F4's job. Do not use this component to gate a mutation.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * India is UTC+5:30 and has no DST, so the whole timezone problem is one constant.
 *
 * Formatting by hand rather than with `Intl` is the same call `lib/money.ts` makes
 * ("so it can't drift with the host's ICU data") and it buys a second thing here:
 * server and client cannot disagree, so there's no hydration mismatch to suppress.
 */
const IST_OFFSET_MS = 5.5 * HOUR;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Fri 18 Jul, 11:59 pm" — IST, deterministic on both sides of the wire. */
function formatAbsoluteIST(epochMs: number): string {
  const d = new Date(epochMs + IST_OFFSET_MS);
  const hours24 = d.getUTCHours();
  const hours12 = hours24 % 12 || 12;
  const minutes = String(d.getUTCMinutes()).padStart(2, "0");
  const meridiem = hours24 < 12 ? "am" : "pm";

  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${hours12}:${minutes} ${meridiem}`;
}

/**
 * "3d 4h" · "4h 12m" · "45m 12s" · "8s"
 *
 * Seconds only appear under an hour. Watching a seconds digit tick for three days
 * is noise; watching it in the last minute is the entire point.
 */
function formatDuration(ms: number): string {
  const abs = Math.abs(ms);
  const days = Math.floor(abs / DAY);
  const hours = Math.floor((abs % DAY) / HOUR);
  const minutes = Math.floor((abs % HOUR) / MINUTE);
  const seconds = Math.floor((abs % MINUTE) / 1000);

  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

function toneFor(remainingMs: number): FigureTone {
  if (remainingMs <= 0) return "chalk";
  if (remainingMs < HOUR) return "sindoor"; // last orders
  if (remainingMs < 6 * HOUR) return "ember"; // today
  return "bone";
}

export interface CountdownProps extends Omit<React.ComponentPropsWithoutRef<"div">, "children"> {
  /** The moment being counted to. ISO-8601 UTC, per API.md. */
  to: string;
  /** The anchor — `serverTime` from the same response that gave you `to`. */
  serverTime: string;
  /** e.g. "Closes", "Opens", "Reconcile by", "Event". */
  label?: string;
  /** Shown once `to` has passed. Defaults to `label`. */
  pastLabel?: string;
  /** `stacked` for the bet screen; `inline` for a dense list row. */
  layout?: "stacked" | "inline";
}

export function Countdown({
  to,
  serverTime,
  label = "Closes",
  pastLabel,
  layout = "stacked",
  className,
  ...props
}: CountdownProps) {
  const target = Date.parse(to);

  // Seeded from `serverTime` alone, so server and client render identically and
  // hydration is clean — and the first paint already shows a real value rather than
  // a dash that pops a second later.
  const [now, setNow] = useState(() => Date.parse(serverTime));

  useEffect(() => {
    // Captured once: how far this device's clock is from the server's.
    const skew = Date.parse(serverTime) - Date.now();
    const tick = () => setNow(Date.now() + skew);

    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [serverTime]);

  const remaining = target - now;
  const past = remaining <= 0;
  const tone = toneFor(remaining);
  const shownLabel = past ? (pastLabel ?? label) : label;
  const relative = past ? `${formatDuration(remaining)} ago` : `in ${formatDuration(remaining)}`;
  const absolute = formatAbsoluteIST(target);

  if (layout === "inline") {
    return (
      <div className={cn("inline-flex items-baseline gap-1.5", className)} {...props}>
        <Label>{shownLabel}</Label>
        <Figure tone={tone} size="sm">
          {relative}
        </Figure>
        <time dateTime={to} className="font-mono text-xs text-chalk-dim">
          {absolute}
        </time>
      </div>
    );
  }

  return (
    <div className={cn("flex flex-col gap-0.5", className)} {...props}>
      <Label>{shownLabel}</Label>
      <Figure tone={tone} size="lg">
        {relative}
      </Figure>
      <time dateTime={to} className="font-mono text-xs text-chalk-dim">
        {absolute}
      </time>
    </div>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return (
    <span className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim">
      {children}
    </span>
  );
}
