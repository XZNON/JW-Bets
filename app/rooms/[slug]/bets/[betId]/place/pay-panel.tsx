"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { CopyButton } from "@/components/copy-button";
import { CreatorRep } from "@/components/creator-rep";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { formatPaise } from "@/lib/money";
import { cn } from "@/lib/utils";
import { markContributionSent, type MockScenario } from "@/mocks/api";
import { isApiError, type BetDetail, type Contribution, type Position } from "@/types/api";

/**
 * Phase "pay" — everything after the contribution is created. Keeps items 1–3 of
 * the compose screen visible (F4 brief §7's page.tsx keeps them mounted above
 * this); this component is items 4–8, swapped in in place.
 *
 * Consciously not sharing a `<ClaimNotProof>` with F5's reconcile screen: F5
 * will say something different ("Dave says he sent ₹2,000 — did it land?").
 * Sharing a component whose only common part is a dashed border is worse than
 * two paragraphs (F4 brief §9).
 */

function rupeesForClipboard(paise: string): string {
  return formatPaise(BigInt(paise), { symbol: false, grouping: false });
}

function contributionsSummary(position: Position): string {
  const count = position.contributions.length;
  const confirmed = BigInt(position.confirmedPaise);
  const waiting = BigInt(position.outstandingPaise);
  const parts = [`${count} contribution${count === 1 ? "" : "s"}`];
  if (confirmed > 0n) parts.push(`${formatPaise(confirmed)} confirmed`);
  if (waiting > 0n) parts.push(`${formatPaise(waiting)} waiting`);
  return parts.join(" · ");
}

export interface PayPanelProps {
  bet: BetDetail;
  outcomeLabel: string;
  contribution: Contribution;
  position: Position;
  backHref: string;
  /** Threaded so reputation honours `?mock=` (and hides on `?mock=error`). */
  scenario?: MockScenario;
  /** Resets the parent back to phase "compose" — the top-up loop. */
  onPlaceMore: () => void;
}

export function PayPanel({ bet, outcomeLabel, contribution, position, backHref, scenario = "ok", onPlaceMore }: PayPanelProps) {
  const [sent, setSent] = useState(contribution.status !== "PENDING");
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState<{ tone: "moss" | "bone"; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onMarkSent() {
    setSending(true);
    setError(null);
    try {
      await markContributionSent(contribution.id);
      setSent(true);
      setNote({ tone: "bone", message: `Marked as sent. Waiting on ${bet.creator.name} to confirm.` });
    } catch (err) {
      if (isApiError(err) && err.code === "IMMUTABLE") {
        // Good news dressed as a rejection — the creator got there first.
        setSent(true);
        setNote({ tone: "moss", message: `${bet.creator.name} already confirmed this one. Nothing to do.` });
      } else if (isApiError(err)) {
        setError(err.message);
      } else {
        setError("Couldn’t mark that sent. Try again.");
      }
    } finally {
      setSending(false);
    }
  }

  if (sent) {
    return (
      <div className="flex flex-col gap-4">
        <p className={cn("font-sans text-sm", note?.tone === "moss" ? "text-moss" : "text-bone")}>
          {note?.message ?? `Marked as sent. Waiting on ${bet.creator.name} to confirm.`}
        </p>

        <div className="flex flex-col gap-1.5 rounded-md border border-rule bg-panel p-4">
          <span className="font-sans text-xs text-chalk-dim">Your position on {outcomeLabel}</span>
          <Money paise={position.totalPaise} size="lg" tone="bone" />
          <span className="font-sans text-xs text-chalk-dim">{contributionsSummary(position)}</span>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button asChild size="touch" variant="outline">
            <Link href={backHref}>Back to the bet</Link>
          </Button>
          <Button type="button" size="touch" variant="ghost" onClick={onPlaceMore}>
            Put more in
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <section className="flex items-center justify-between gap-3 rounded-md border border-rule bg-panel p-4">
        <span className="font-sans text-xs uppercase tracking-[0.1em] text-chalk-dim">What you just did</span>
        <span className="inline-flex items-baseline gap-1.5 font-sans text-sm text-bone">
          {outcomeLabel} <Money paise={contribution.amountPaise} tone="bone" size="sm" />
        </span>
      </section>

      <div className="flex flex-col gap-1">
        <h2 className="inline-flex flex-wrap items-baseline gap-1.5 font-display text-lg font-semibold tracking-wide text-bone">
          Send <Money paise={contribution.amountPaise} tone="bone" size="lg" /> to {bet.creator.name}
        </h2>
        {/* Reputation at the point of payment — who you're trusting to pay you back.
            Non-blocking: renders nothing on loading or error. */}
        <CreatorRep slug={bet.roomSlug} userId={bet.creator.id} scenario={scenario} />
      </div>

      {bet.upiQrUrl ? (
        <>
          <div className="flex flex-col items-center gap-3 rounded-md border border-rule-strong bg-bone p-4">
            <Image
              src={bet.upiQrUrl}
              alt={`${bet.creator.name}’s UPI QR code`}
              width={240}
              height={240}
              unoptimized
              className="h-[240px] w-[240px] object-contain"
            />
            <p className="text-center font-sans text-xs text-board">
              Scan it from your UPI app, then type{" "}
              <span className="font-mono font-medium">{formatPaise(BigInt(contribution.amountPaise))}</span>{" "}
              yourself — a photographed QR doesn’t carry an amount.
            </p>
            <div className="flex items-center gap-2">
              <Money paise={contribution.amountPaise} size="lg" className="text-board" />
              <CopyButton
                value={rupeesForClipboard(contribution.amountPaise)}
                label="Copy amount"
                variant="ghost"
                className="text-board hover:bg-board/10"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-md border border-rule bg-panel p-4">
            <span className="select-all font-mono text-sm text-bone">{bet.upiId}</span>
            <CopyButton value={bet.upiId} label="Copy" variant="outline" />
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-2 rounded-md border border-rule bg-panel p-4">
          <p className="font-sans text-xs text-chalk-dim">
            {bet.creator.name} hasn’t put a QR up. Paste this into your UPI app.
          </p>
          <div className="flex items-center justify-between gap-3">
            <span className="select-all font-mono text-sm text-bone">{bet.upiId}</span>
            <CopyButton value={bet.upiId} label="Copy" variant="outline" />
          </div>
        </div>
      )}

      <div className="rounded-md border border-dashed border-chalk/50 p-3">
        <p className="font-sans text-xs leading-relaxed text-chalk-dim">
          This tells {bet.creator.name} you’ve paid. It’s your word, not proof — the money is in your
          UPI app, not here. {bet.creator.name} confirms it landed.
        </p>
      </div>

      {error && (
        <p role="alert" className="font-sans text-xs text-sindoor">
          {error}
        </p>
      )}

      <Button type="button" size="touch" className="w-full" disabled={sending} onClick={onMarkSent}>
        {sending ? "Marking…" : "I’ve sent it"}
      </Button>
    </div>
  );
}
