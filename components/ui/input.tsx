import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * The shadcn input, on the board's terms. Themed via the tokens in globals.css
 * (`--color-input`, `--color-ring`), not restyled here — see docs/DESIGN.md.
 *
 * h-11 to match the `touch` button: this app has one device, and it's a phone.
 * text-base, not text-sm, because iOS Safari zooms the viewport on focus for
 * anything under 16px — which on a 390px screen is a horizontal scroll the design
 * floor says must never happen.
 */
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "flex h-11 w-full min-w-0 rounded-md border border-input bg-panel-high px-3 py-1",
        "font-sans text-base text-bone shadow-xs transition-[color,box-shadow] outline-none",
        "placeholder:text-chalk-dim",
        "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40",
        "aria-invalid:border-destructive aria-invalid:ring-[3px] aria-invalid:ring-destructive/25",
        "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
        "file:inline-flex file:border-0 file:bg-transparent file:text-sm file:font-medium",
        className
      )}
      {...props}
    />
  );
}

export { Input };
