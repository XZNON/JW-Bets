import Link from "next/link";
import { cn } from "@/lib/utils";
import type { LeaderboardRow } from "@/types/api";
import { Money } from "./money";
import { Figure } from "./provisional";

/**
 * The leaderboard pieces. Everything here reads SETTLED-only P&L (docs/API.md), so
 * every figure is final — no chalk, no dashes.
 *
 * The brass discipline (docs/DESIGN.md): the ONE brass figure on the leaderboard is
 * the leader's net on the podium. The ladder's signed nets are moss (up) / sindoor
 * (down) — a P&L colour, not "the number" — and the callouts are moss/sindoor too.
 * Brass stays reserved for the single most-your-money figure on the screen, and on a
 * table about everyone's money, that's the one at the top.
 */

function betHref(roomSlug: string, betId: string, mockQuery: string): string {
  return `/rooms/${roomSlug}/bets/${betId}${mockQuery}`;
}

/* -------------------------------------------------------------------------- */
/* Podium — rank 1                                                            */
/* -------------------------------------------------------------------------- */

export interface PodiumCardProps {
  row: LeaderboardRow;
  roomSlug: string;
  mockQuery?: string;
  isYou?: boolean;
}

export function PodiumCard({ row, roomSlug, mockQuery = "", isYou = false }: PodiumCardProps) {
  return (
    <section className="flex flex-col gap-3 rounded-md border border-brass/35 bg-brass/[0.06] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-baseline gap-2">
          <span aria-hidden="true" className="font-display text-3xl font-bold leading-none text-brass">
            1
          </span>
          <div className="flex min-w-0 flex-col">
            <span className="min-w-0 truncate font-display text-2xl font-bold leading-none tracking-wide text-bone">
              {row.user.name}
            </span>
            {isYou && (
              <span className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-brass">
                That’s you — top of the pile
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-0.5">
        <span className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim">
          Net
        </span>
        {/* The one brass figure on the screen. */}
        <Money paise={row.netPaise} signed tone="brass" size="xl" />
      </div>

      <dl className="flex flex-wrap gap-x-5 gap-y-1 border-t border-brass/20 pt-3 font-sans text-xs text-chalk-dim">
        <Stat label="Won">
          <Figure size="xs" tone="bone">
            {row.betsWon}/{row.betsPlaced}
          </Figure>{" "}
          · {row.winRatePct}%
        </Stat>
        <Stat label="Staked">
          <Money paise={row.stakedPaise} size="xs" tone="chalk" />
        </Stat>
        <Stat label="Back">
          <Money paise={row.returnedPaise} size="xs" tone="chalk" />
        </Stat>
      </dl>

      {row.biggestWin && (
        <p className="font-sans text-xs text-chalk-dim">
          Biggest haul:{" "}
          <Money paise={row.biggestWinPaise} size="xs" tone="moss" /> on{" "}
          <Link
            href={betHref(roomSlug, row.biggestWin.betId, mockQuery)}
            className="text-chalk underline decoration-rule-strong underline-offset-2 hover:text-bone"
          >
            {row.biggestWin.title}
          </Link>
        </p>
      )}
    </section>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dt className="text-chalk-dim">{label}</dt>
      <dd className="inline-flex items-baseline gap-1 text-bone">{children}</dd>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Ladder row — rank 2+                                                       */
/* -------------------------------------------------------------------------- */

export interface LeaderRowProps {
  row: LeaderboardRow;
  isYou?: boolean;
}

export function LeaderRow({ row, isYou = false }: LeaderRowProps) {
  const up = BigInt(row.netPaise) >= 0n;

  return (
    <div
      className={cn(
        "flex items-center gap-3 px-3 py-3",
        isYou && "rounded-md bg-panel-high ring-1 ring-brass/30",
      )}
    >
      <span className="w-6 shrink-0 text-right font-mono text-sm text-chalk-dim">{row.rank}</span>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-center gap-2 min-w-0">
          <span className="min-w-0 truncate font-sans text-sm text-bone">{row.user.name}</span>
          {isYou && (
            <span className="shrink-0 rounded-sm border border-brass/45 px-1 py-0.5 font-sans text-[9px] font-medium uppercase tracking-[0.1em] text-brass">
              You
            </span>
          )}
        </span>
        <span className="font-sans text-[11px] text-chalk-dim">
          <Figure size="xs" tone="chalk">
            {row.betsWon}/{row.betsPlaced}
          </Figure>{" "}
          won · {row.winRatePct}%
        </span>
      </div>
      <Money paise={row.netPaise} signed size="sm" tone={up ? "moss" : "sindoor"} />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Callouts — biggest win / worst call                                       */
/* -------------------------------------------------------------------------- */

export interface CalloutCardProps {
  kind: "biggestWin" | "worstCall";
  row: LeaderboardRow;
  roomSlug: string;
  mockQuery?: string;
}

export function CalloutCard({ kind, row, roomSlug, mockQuery = "" }: CalloutCardProps) {
  const win = kind === "biggestWin";
  const pointer = win ? row.biggestWin : row.worstCall;
  const amountPaise = win ? row.biggestWinPaise : row.worstCallPaise;
  if (!pointer) return null;

  return (
    <section
      className={cn(
        "flex flex-col gap-2 rounded-md border p-4",
        win ? "border-moss/35 bg-moss/[0.06]" : "border-sindoor/35 bg-sindoor/[0.06]",
      )}
    >
      <span
        className={cn(
          "font-sans text-[10px] font-medium uppercase tracking-[0.12em]",
          win ? "text-moss" : "text-sindoor",
        )}
      >
        {win ? "Biggest win" : "Worst call"}
      </span>
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate font-display text-xl font-semibold tracking-wide text-bone">
          {row.user.name}
        </span>
        <Money paise={amountPaise} signed size="lg" tone={win ? "moss" : "sindoor"} />
      </div>
      <p className="font-sans text-xs text-chalk-dim">
        {win ? "cleaned up on" : "took the hit on"}{" "}
        <Link
          href={betHref(roomSlug, pointer.betId, mockQuery)}
          className="text-chalk underline decoration-rule-strong underline-offset-2 hover:text-bone"
        >
          {pointer.title}
        </Link>
      </p>
    </section>
  );
}
