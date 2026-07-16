import { redirect } from "next/navigation";

/**
 * There is no landing page and never will be (IDEA.md) — nobody here needs
 * persuading, and everyone who opens this app is either already in a room or has
 * been sent a link to one. So `/` isn't a screen, it's a signpost to the only two
 * things it could mean: your rooms, or the sign-in.
 *
 * `/rooms` makes that call itself once it knows whether there's a session, which
 * keeps the decision in one place instead of two.
 */
export default function Home() {
  redirect("/rooms");
}
