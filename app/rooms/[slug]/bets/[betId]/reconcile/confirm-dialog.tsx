"use client";

import { useState } from "react";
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
import { Button } from "@/components/ui/button";
import { isApiError } from "@/types/api";

/**
 * The one thin `<AlertDialog>` wrapper every destructive/irreversible action on
 * this console shares (F5's brief): title, a body that says what this does to
 * OTHER PEOPLE'S money, an optional required reason, async submit, and an
 * in-dialog error that doesn't close the dialog out from under a failure.
 *
 * Controlled (`open` state owned here, not left to Radix's default) —
 * `AlertDialogAction`'s default behaviour closes on click before an async
 * submit resolves, which would hide a rejection instead of showing it.
 */
export interface ConfirmDialogProps {
  trigger: React.ReactNode;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  pendingLabel?: string;
  variant?: "default" | "destructive";
  /** A reason input renders under the description when set; empty submits are blocked client-side too. */
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  onConfirm: (reason: string) => Promise<void>;
  /** Runs after a successful submit, once the dialog has closed. */
  onSuccess?: () => void;
  disabled?: boolean;
}

export function ConfirmDialog({
  trigger,
  title,
  description,
  confirmLabel,
  pendingLabel,
  variant = "default",
  requireReason = false,
  reasonLabel = "Reason",
  reasonPlaceholder,
  onConfirm,
  onSuccess,
  disabled,
}: ConfirmDialogProps) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);

  const reasonMissing = requireReason && reason.trim() === "";

  async function handleConfirm() {
    if (reasonMissing) {
      setFieldError("A reason is required.");
      return;
    }
    setSubmitting(true);
    setError(null);
    setFieldError(null);
    try {
      await onConfirm(reason.trim());
      setOpen(false);
      setReason("");
      onSuccess?.();
    } catch (err) {
      if (isApiError(err)) {
        setFieldError(err.fields.reason ?? null);
        setError(err.fields.reason ? null : err.message);
      } else {
        setError("Something went wrong. Try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setError(null);
          setFieldError(null);
          setReason("");
        }
      }}
    >
      <AlertDialogTrigger asChild disabled={disabled}>
        {trigger}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="flex flex-col gap-3">{description}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>

        {requireReason && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="confirm-dialog-reason" className="font-sans text-xs text-chalk-dim">
              {reasonLabel}
            </label>
            <textarea
              id="confirm-dialog-reason"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (fieldError) setFieldError(null);
              }}
              placeholder={reasonPlaceholder}
              rows={3}
              aria-invalid={fieldError ? true : undefined}
              className="w-full resize-none rounded-md border border-input bg-panel-high px-3 py-2 font-sans text-sm text-bone outline-none placeholder:text-chalk-dim focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40"
            />
            {fieldError && (
              <p role="alert" className="font-sans text-xs text-sindoor">
                {fieldError}
              </p>
            )}
          </div>
        )}

        {error && (
          <p role="alert" className="font-sans text-xs text-sindoor">
            {error}
          </p>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={submitting}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            variant={variant}
            size="touch"
            className="w-full sm:w-auto"
            disabled={submitting || (requireReason && reasonMissing)}
            onClick={handleConfirm}
          >
            {submitting ? (pendingLabel ?? "Working…") : confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
