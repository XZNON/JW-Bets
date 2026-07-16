// Auth.js's own catch-all: signin/email, callback, signout, csrf, providers,
// verify-request, error. The frontend calls these through the Auth.js client
// helpers (`signIn("nodemailer", …)`, `signOut()`) rather than hitting them
// directly — see docs/API.md "Auth — B3".
//
// `/session` is intentionally NOT served by this catch-all: Next.js resolves the
// more specific `app/api/auth/session/route.ts` for that exact path instead, which
// returns the contract's `{ user, serverTime }` shape rather than Auth.js's default.
import { handlers } from "@/lib/auth";

export const { GET, POST } = handlers;
