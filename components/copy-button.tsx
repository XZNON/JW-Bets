"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Copy to clipboard, with the only feedback that matters: proof it worked.
 *
 * The invite link is the app's front door — it gets pasted into WhatsApp, and if
 * the copy silently failed, the person on the other end never gets in and nobody
 * finds out why. So the failure path is real here, not swallowed: `navigator.clipboard`
 * is unavailable on an insecure origin and can be denied outright, and both end with
 * the text selected so it can be copied by hand.
 *
 * F4 needs exactly this for the creator's UPI ID (tap-to-copy), which is why it's a
 * shared component and lives in the kitchen sink.
 */

export interface CopyButtonProps {
  /** What lands on the clipboard. */
  value: string;
  /** Resting label. Becomes "Copied" for a beat on success. */
  label?: string;
  variant?: "default" | "outline" | "ghost" | "secondary";
  className?: string;
}

type CopyState = "idle" | "copied" | "failed";

export function CopyButton({ value, label = "Copy", variant = "default", className }: CopyButtonProps) {
  const [state, setState] = useState<CopyState>("idle");
  const timer = useRef<number | null>(null);

  // Without this, a copy on an unmounting screen sets state on a dead component.
  useEffect(() => () => void (timer.current && window.clearTimeout(timer.current)), []);

  async function copy() {
    try {
      // Throws on an insecure origin, where the API simply isn't there.
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      setState("failed");
    }
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("idle"), 2000);
  }

  return (
    <Button
      type="button"
      size="touch"
      variant={variant}
      onClick={copy}
      className={cn(state === "copied" && "bg-moss text-board hover:bg-moss/90", className)}
    >
      {state === "copied" ? (
        <Check aria-hidden="true" />
      ) : (
        <Copy aria-hidden="true" />
      )}
      {state === "copied" ? "Copied" : state === "failed" ? "Press and hold to copy" : label}
      {/* Announced, not just shown — the icon swap is invisible to a screen reader. */}
      <span aria-live="polite" className="sr-only">
        {state === "copied" ? "Copied to clipboard" : state === "failed" ? "Couldn’t copy — select the text and copy it by hand" : ""}
      </span>
    </Button>
  );
}
