import type { Metadata, Viewport } from "next";
import { Big_Shoulders, IBM_Plex_Mono, Instrument_Sans } from "next/font/google";
import "./globals.css";

/**
 * Three faces, three jobs: the board shouts, the voice explains, the ledger records.
 * See docs/DESIGN.md — don't add a fourth without a reason you can write down.
 */

/**
 * The board. Condensed signage — and it fits long bet titles at 390px.
 * (Google renamed this from "Big Shoulders Display"; `Big_Shoulders` is the same face.)
 */
const bigShoulders = Big_Shoulders({
  variable: "--font-big-shoulders",
  subsets: ["latin"],
  weight: ["600", "700"],
  display: "swap",
});

/** The voice. A warm neutral grotesk that isn't Inter. */
const instrumentSans = Instrument_Sans({
  variable: "--font-instrument-sans",
  subsets: ["latin"],
  display: "swap",
});

/** The ledger. Every number, amount and timestamp in the app. */
const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "JW Bets",
  description: "The book. Who's in, for how much, and whether it's real yet.",
};

export const viewport: Viewport = {
  themeColor: "#171b1c",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      // Dark-only by design — a slate has one side. See docs/DESIGN.md.
      className={`dark ${bigShoulders.variable} ${instrumentSans.variable} ${plexMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
