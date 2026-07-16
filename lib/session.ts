/**
 * The "who is asking" half of every route handler. `requireUser` is the first line
 * of every non-auth route — see docs/API.md "Every route below is member-gated"
 * (room membership is `assertRoomMember`'s job; this is the layer below it: is
 * anyone signed in at all).
 */

import { auth } from "./auth";
import { ApiError } from "./errors";

export interface SessionUser {
  id: string;
  name: string | null;
  email: string;
  image: string | null;
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const session = await auth();
  return (session?.user as SessionUser | undefined) ?? null;
}

/** Throws `UNAUTHENTICATED` (401) rather than returning null — send them to sign-in. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) {
    throw new ApiError("UNAUTHENTICATED", "Sign in to continue.");
  }
  return user;
}
