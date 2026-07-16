/**
 * IST formatting. Pure — no framework, no client/server split of its own — so
 * both a `"use client"` component (`components/countdown.tsx`) and a plain
 * server component (`components/bet-timeline.tsx`, rendered from the kitchen
 * sink's server component) can call it directly. A function exported from a
 * `"use client"` module can only be *rendered*, never *called*, from server
 * code — this file exists so that boundary never has to be worked around.
 *
 * India is UTC+5:30 with no DST, so the whole timezone problem is one
 * constant. Formatted by hand rather than via `Intl`, same call `lib/money.ts`
 * makes: it can't drift with the host's ICU data, and server and client can't
 * disagree — no hydration mismatch to suppress.
 */

const HOUR = 60 * 60 * 1000;
export const IST_OFFSET_MS = 5.5 * HOUR;

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Fri 18 Jul, 11:59 pm" — IST, deterministic on both sides of the wire. */
export function formatAbsoluteIST(epochMs: number): string {
  const d = new Date(epochMs + IST_OFFSET_MS);
  const hours24 = d.getUTCHours();
  const hours12 = hours24 % 12 || 12;
  const minutes = String(d.getUTCMinutes()).padStart(2, "0");
  const meridiem = hours24 < 12 ? "am" : "pm";

  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${hours12}:${minutes} ${meridiem}`;
}
