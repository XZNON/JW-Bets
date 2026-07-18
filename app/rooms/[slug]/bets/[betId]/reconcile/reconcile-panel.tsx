"use client";

import { useState } from "react";
import { Check, MoreHorizontal } from "lucide-react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Countdown } from "@/components/countdown";
import { Money } from "@/components/money";
import { ErrorState, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { formatPaise } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { ReconcileRow } from "@/types/api";
import { useReconcile } from "./use-reconcile";
import type { MockScenario } from "@/mocks/api";

/**
 * The reconcile console (F5): a frozen, server-sorted list, one thumb, one
 * pass. Selection stages a bulk confirm — the staging list IS the review, so
 * there is no confirmation dialog on the routine path. Per-row void is the
 * one destructive act on this surface, and it's deliberately off the main tap
 * target (a quiet trailing disclosure), because keeping it off the main
 * surface is what makes the main surface safe to hammer.
 */
export interface ReconcilePanelProps {
  betId: string;
  scenario: MockScenario;
  reconcileBy: string;
  serverTime: string;
  status: "OPEN" | "CLOSED";
  onAllFailed: () => void;
}

export function ReconcilePanel({ betId, scenario, reconcileBy, serverTime, status, onAllFailed }: ReconcilePanelProps) {
  const {
    state,
    retry,
    reload,
    loadedAt,
    rows,
    totals,
    selected,
    toggleSelect,
    clearSelection,
    selectAllSent,
    failures,
    confirming,
    confirmSelected,
    voidOne,
    allFailed,
  } = useReconcile(betId, scenario);

  if (state.status === "loading" || !rows || !totals) return <SkeletonRows rows={6} />;

  if (state.status === "error") {
    return <ErrorState message={state.error.message} onRetry={retry} />;
  }

  const sentCount = rows.filter((r) => r.status === "SENT").length;
  const selectedTotal = rows
    .filter((r) => selected.has(r.contributionId))
    .reduce((sum, r) => sum + BigInt(r.amountPaise), 0n);

  async function onConfirm() {
    await confirmSelected();
    if (allFailed) onAllFailed();
  }

  return (
    <div className="flex flex-col gap-3 pb-24">
      <div className="sticky top-14 z-10 flex flex-col gap-2 rounded-md border border-rule bg-panel-high/95 p-3 backdrop-blur">
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex items-baseline gap-1.5 font-sans text-sm">
            <Money paise={totals.outstandingPaise} tone="sindoor" size="sm" />
            <span className="text-chalk-dim">
              outstanding · {totals.outstandingBettorCount} {totals.outstandingBettorCount === 1 ? "person" : "people"}
            </span>
          </span>
          {status === "CLOSED" && (
            <Countdown to={reconcileBy} serverTime={serverTime} label="Reconcile" layout="inline" pastLabel="Overdue" />
          )}
        </div>
        <div className="flex items-center justify-between gap-3 font-sans text-xs text-chalk-dim">
          <span className="inline-flex items-baseline gap-1.5">
            <Money paise={totals.confirmedPaise} tone="moss" size="xs" symbol={false} /> confirmed ·
            <Money paise={totals.committedPaise} tone="chalk" size="xs" symbol={false} /> committed
          </span>
          <button
            type="button"
            onClick={reload}
            className="rounded-sm font-sans text-xs text-chalk underline decoration-dotted underline-offset-2 hover:text-bone"
          >
            {loadedAt ? `Updated ${elapsed(loadedAt)} ago` : "Updated just now"} · Refresh
          </button>
        </div>
        {sentCount > 0 && (
          <Button type="button" size="sm" variant="outline" onClick={selectAllSent} className="self-start">
            Select all sent ({sentCount})
          </Button>
        )}
      </div>

      <div className="flex flex-col divide-y divide-rule rounded-md border border-rule bg-panel">
        {rows.length === 0 ? (
          <p className="p-4 text-center font-sans text-sm text-chalk-dim">Nothing to reconcile yet.</p>
        ) : (
          rows.map((row) => (
            <ReconcileRowItem
              key={row.contributionId}
              row={row}
              rows={rows}
              selected={selected.has(row.contributionId)}
              onToggle={() => toggleSelect(row.contributionId)}
              failureMessage={failures.get(row.contributionId)}
              allowVoid={status === "CLOSED"}
              onVoid={() => voidOne(row.contributionId)}
            />
          ))
        )}
      </div>

      {selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 flex flex-col gap-2 border-t border-rule-strong bg-panel-high p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
          <div className="flex items-center justify-between gap-3">
            <span className="font-sans text-sm text-bone">
              {selected.size} selected · <Money paise={selectedTotal.toString()} size="sm" symbol={false} />
            </span>
            <button
              type="button"
              onClick={clearSelection}
              className="font-sans text-xs text-chalk-dim underline decoration-dotted underline-offset-2 hover:text-bone"
            >
              Clear
            </button>
          </div>
          <Button type="button" size="touch" className="w-full" disabled={confirming} onClick={onConfirm}>
            {confirming
              ? "Confirming…"
              : `Confirm ${selected.size} · ${formatPaise(selectedTotal)}`}
          </Button>
          <p className="text-center font-sans text-xs text-chalk-dim">No undo. Confirmed money is final.</p>
        </div>
      )}
    </div>
  );
}

function elapsed(since: number): string {
  const ms = Date.now() - since;
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h`;
}

function siblingSubtext(row: ReconcileRow, rows: ReconcileRow[]): string | null {
  const siblings = rows.filter(
    (r) => r.contributionId !== row.contributionId && r.user.id === row.user.id && r.outcome.id === row.outcome.id,
  );
  if (siblings.length === 0) return null;

  const parts = siblings.map((s) => {
    const amt = formatPaise(BigInt(s.amountPaise));
    const state = s.status === "CONFIRMED" ? "already confirmed" : s.status === "VOID" ? "voided" : "still pending";
    return `${amt} ${state}`;
  });

  return row.isTopUp ? `Top-up · ${parts.join(", ")}` : `Also ${parts.join(", ")}`;
}

function statusLabel(row: ReconcileRow): string {
  if (row.status === "CONFIRMED") return "Confirmed";
  if (row.status === "VOID") return "Voided";
  if (row.status === "SENT") return `Sent ${row.sentAt ? new Date(row.sentAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : ""}`;
  return "Not sent yet";
}

function ReconcileRowItem({
  row,
  rows,
  selected,
  onToggle,
  failureMessage,
  allowVoid,
  onVoid,
}: {
  row: ReconcileRow;
  rows: ReconcileRow[];
  selected: boolean;
  onToggle: () => void;
  failureMessage?: string;
  allowVoid: boolean;
  onVoid: () => Promise<void>;
}) {
  const selectable = row.status === "SENT" || row.status === "PENDING";
  const settled = row.status === "CONFIRMED";
  const voided = row.status === "VOID";
  const subtext = siblingSubtext(row, rows);

  return (
    <div
      className={cn(
        "flex min-h-16 items-center gap-3 p-3 transition-colors",
        selected && "border-bone bg-panel-high",
        settled && "opacity-90",
        voided && "opacity-50",
      )}
    >
      <button
        type="button"
        onClick={selectable ? onToggle : undefined}
        disabled={!selectable}
        className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-default"
      >
        {selectable ? (
          // Decorative, not a second interactive element — the row `<button>`
          // this sits inside IS the tap target and the checkbox, together
          // (F5's brief: "the whole row is the tap target, the checkbox is
          // the indicator"). A real `<Checkbox>` here would nest a button
          // inside a button.
          <span
            aria-hidden="true"
            className={cn(
              "flex size-5 shrink-0 items-center justify-center rounded-[4px] border transition-colors",
              selected ? "border-bone bg-panel-high" : "border-chalk-dim bg-panel-high",
            )}
          >
            {selected && <Check className="size-3.5 text-bone" />}
          </span>
        ) : (
          <span
            aria-hidden="true"
            className={cn(
              "flex size-5 shrink-0 items-center justify-center rounded-[4px] text-xs",
              settled ? "text-moss" : "text-chalk-dim",
            )}
          >
            {settled ? "✓" : "—"}
          </span>
        )}

        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-baseline gap-1.5">
            <span className="min-w-0 truncate font-sans text-sm text-bone">{row.user.name}</span>
            <span className="shrink-0 font-sans text-xs text-chalk-dim">{row.outcome.label}</span>
          </span>
          {subtext && <span className="truncate font-sans text-xs text-chalk-dim">{subtext}</span>}
          {failureMessage && (
            <span role="alert" className="truncate font-sans text-xs text-sindoor">
              {failureMessage}
            </span>
          )}
        </span>

        <span className="flex shrink-0 flex-col items-end gap-0.5">
          <Money paise={row.amountPaise} size="sm" tone={settled ? "moss" : voided ? "chalk" : "bone"} />
          <span
            className={cn(
              "font-sans text-[10px] font-medium uppercase tracking-[0.06em]",
              settled ? "text-moss" : voided ? "text-chalk-dim" : "text-chalk-dim",
            )}
          >
            {statusLabel(row)}
          </span>
        </span>
      </button>

      {allowVoid && selectable && <VoidDisclosure row={row} rows={rows} onVoid={onVoid} />}
    </div>
  );
}

/**
 * Three deliberate acts, off the main tap surface (F5's brief): a quiet
 * trailing disclosure → row detail (implicit — the dialog IS the detail) →
 * `variant="destructive"` → `AlertDialog`. No swipe: this app has no swipe
 * affordance anywhere, and a swipe that destroys money in a pub is a rage
 * generator.
 */
function VoidDisclosure({
  row,
  rows,
  onVoid,
}: {
  row: ReconcileRow;
  rows: ReconcileRow[];
  onVoid: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [voiding, setVoiding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const siblings = rows.filter(
    (r) => r.contributionId !== row.contributionId && r.user.id === row.user.id && r.outcome.id === row.outcome.id,
  );

  async function handleVoid() {
    setVoiding(true);
    setError(null);
    try {
      await onVoid();
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t void that. Try again.");
    } finally {
      setVoiding(false);
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setError(null);
      }}
    >
      <AlertDialogTrigger asChild>
        <button
          type="button"
          aria-label={`Void ${row.user.name}'s ${row.outcome.label} transfer`}
          className="flex size-11 shrink-0 items-center justify-center rounded-sm text-chalk-dim hover:text-bone"
        >
          <MoreHorizontal aria-hidden="true" className="size-4" />
        </button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Void this transfer?</AlertDialogTitle>
          <AlertDialogDescription>
            {row.user.name}’s <Money paise={row.amountPaise} size="sm" /> on {row.outcome.label} will be marked as
            never sent. This is for “they said they’d paid and didn’t” — not a mistake to be corrected later.
            There’s no undo.
            {siblings.length > 0 && (
              <>
                {" "}
                {row.user.name}’s other <Money paise={siblings[0].amountPaise} size="sm" /> on {row.outcome.label} is
                unaffected.
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <p role="alert" className="font-sans text-xs text-sindoor">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={voiding}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            size="touch"
            className="w-full sm:w-auto"
            disabled={voiding}
            onClick={handleVoid}
          >
            {voiding ? "Voiding…" : "Void it"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
