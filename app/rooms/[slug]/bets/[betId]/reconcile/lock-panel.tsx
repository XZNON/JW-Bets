"use client";

import { useState } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { LockSummaryView } from "@/components/lock-summary";
import { Button } from "@/components/ui/button";
import { getReconcile, lockBet, type MockScenario } from "@/mocks/api";
import { isApiError, type BetDetail, type LockResponse } from "@/types/api";
import { buildLockPreview } from "./lock-preview";

/**
 * The lock dialog IS the before/after (F5's brief) — there is no separate
 * "are you sure", because the numbers themselves are the confirmation. Once
 * locked, this renders the server's own `lockSummary` in place (never the
 * client's preview copy) with the reveal sweep, and hands control back to the
 * dispatcher only when the creator taps through — never `useLockReveal`
 * itself, which is gated to fire once per session and belongs to the read
 * screen, not this console.
 */
export interface LockPanelProps {
  bet: BetDetail;
  scenario: MockScenario;
  onLocked: (bet: BetDetail) => void;
}

export function LockPanel({ bet, scenario, onLocked }: LockPanelProps) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<ReturnType<typeof buildLockPreview> | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<LockResponse | null>(null);
  const [justLocked, setJustLocked] = useState(false);

  const outcomes = bet.outcomes.map((o) => ({ id: o.id, label: o.label }));

  async function openDialog() {
    setOpen(true);
    setLoadingPreview(true);
    setPreviewError(null);
    try {
      const reconcile = await getReconcile(bet.id, scenario);
      setPreview(buildLockPreview(reconcile.rows, outcomes, bet.rakeEnabled ? bet.rakeBps : 0));
    } catch (err) {
      setPreviewError(isApiError(err) ? err.message : "Couldn’t load a preview. Try again.");
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleLock() {
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await lockBet(bet.id);
      setResult(res);
      setOpen(false);
      // One tick so React paints the "not revealing" frame before the sweep
      // starts — otherwise there's nothing for the reveal to sweep from
      // (lock-reveal-demo.tsx's precedent).
      window.requestAnimationFrame(() => window.setTimeout(() => setJustLocked(true), 30));
    } catch (err) {
      setSubmitError(isApiError(err) ? err.message : "Couldn’t lock the pool. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (result) {
    return (
      <section className="flex flex-col gap-3">
        <h2 className="font-display text-lg font-semibold tracking-wide text-bone">
          {result.lockSummary.voided ? "This bet is now void" : "Locked"}
        </h2>
        <LockSummaryView summary={result.lockSummary} outcomes={outcomes} mode="result" revealing={justLocked} />
        <Button size="touch" className="w-full" onClick={() => onLocked(result.bet)}>
          {result.lockSummary.voided ? "Continue →" : "Now resolve it →"}
        </Button>
      </section>
    );
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button type="button" size="touch" onClick={openDialog}>
          Lock the pool
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{preview?.voided ? "This will void the bet" : "Lock this pool?"}</AlertDialogTitle>
        </AlertDialogHeader>

        {loadingPreview && <p className="font-sans text-sm text-chalk-dim">Working out the final odds…</p>}
        {previewError && (
          <p role="alert" className="font-sans text-sm text-sindoor">
            {previewError}
          </p>
        )}
        {preview && !preview.voided && (
          <p className="font-sans text-sm leading-relaxed text-bone">
            Every unconfirmed transfer voids and these odds become real — everyone gets paid off them, not
            whatever they were a minute ago.
          </p>
        )}
        {preview && <LockSummaryView summary={preview} outcomes={outcomes} mode="preview" />}

        {submitError && (
          <p role="alert" className="font-sans text-xs text-sindoor">
            {submitError}
          </p>
        )}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <AlertDialogCancel disabled={submitting}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            variant={preview?.voided ? "destructive" : "default"}
            size="touch"
            className="w-full sm:w-auto"
            disabled={submitting || loadingPreview || !preview}
            onClick={handleLock}
          >
            {submitting ? "Locking…" : preview?.voided ? "Lock it and refund everyone" : "Lock it"}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
