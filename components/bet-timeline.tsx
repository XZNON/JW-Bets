import type { BetStatus } from "@/components/status-badge";
import { Countdown } from "@/components/countdown";
import { Figure } from "@/components/provisional";
import { formatAbsoluteIST } from "@/lib/ist";
import { cn } from "@/lib/utils";

/**
 * The four timestamps that govern a bet, as a compact horizontal rail — plus a
 * fifth, `reconcileBy`, that only matters while `CLOSED`.
 *
 * One mark is "active" and gets a live, ticking `<Countdown size="lg">`: to
 * `closesAt` while `OPEN`, to `reconcileBy` while `CLOSED`, to `eventAt` while
 * `LOCKED`, to `disputeWindowEndsAt` while `RESOLVED`. Every other mark is a
 * plain date — no relative time, no ticking, because a countdown to something
 * that isn't the thing happening next is noise.
 *
 * The signature applies to *time* here exactly like it applies to money: a
 * passed mark is solid bone (true — it happened), a future one is dashed chalk
 * (not true yet). Same rule, so it needs no separate explanation on screen.
 */
export interface BetTimelineProps {
  status: BetStatus;
  serverTime: string;
  opensAt: string;
  closesAt: string;
  reconcileBy: string;
  eventAt: string | null;
  disputeWindowEndsAt: string | null;
  className?: string;
}

interface Mark {
  key: string;
  label: string;
  at: string;
  active: boolean;
  pastLabel?: string;
}

export function BetTimeline({
  status,
  serverTime,
  opensAt,
  closesAt,
  reconcileBy,
  eventAt,
  disputeWindowEndsAt,
  className,
}: BetTimelineProps) {
  const now = Date.parse(serverTime);

  const marks: Mark[] = [{ key: "opens", label: "Opens", at: opensAt, active: false }];

  marks.push({
    key: "closes",
    label: "Closes",
    at: closesAt,
    active: status === "OPEN",
    pastLabel: "Closed",
  });

  if (status === "CLOSED") {
    marks.push({
      key: "reconcile",
      label: "Reconcile by",
      at: reconcileBy,
      active: true,
      pastLabel: "Reconcile overdue",
    });
  }

  if (eventAt) {
    marks.push({ key: "event", label: "Event", at: eventAt, active: status === "LOCKED" });
  }

  if (disputeWindowEndsAt) {
    marks.push({
      key: "dispute",
      label: "Dispute window",
      at: disputeWindowEndsAt,
      active: status === "RESOLVED",
      pastLabel: "Dispute window closed",
    });
  }

  return (
    <div className={cn("flex gap-5 overflow-x-auto pb-1", className)}>
      {marks.map((mark) =>
        mark.active ? (
          <Countdown
            key={mark.key}
            to={mark.at}
            serverTime={serverTime}
            label={mark.label}
            pastLabel={mark.pastLabel}
            className="shrink-0"
          />
        ) : (
          <StaticMark key={mark.key} label={mark.label} at={mark.at} now={now} />
        )
      )}
    </div>
  );
}

function StaticMark({ label, at, now }: { label: string; at: string; now: number }) {
  const epoch = Date.parse(at);
  const passed = epoch <= now;

  return (
    <div className="flex shrink-0 flex-col gap-0.5">
      <span className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim">
        {label}
      </span>
      {/* `approx={false}`: this isn't an amount, so no "~" before a date. The
          dashed/solid split alone is the cue, same as everywhere else. */}
      <Figure tone={passed ? "bone" : "chalk"} provisional={!passed} approx={false} size="sm">
        {formatAbsoluteIST(epoch)}
      </Figure>
    </div>
  );
}
