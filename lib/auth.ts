/**
 * Auth.js (NextAuth v5) config. Magic link, no passwords, sessions in the DB —
 * see docs/API.md "Auth — B3".
 *
 * Sessions are DB-backed (`session.strategy: "database"`, implied by supplying an
 * adapter with no `strategy` override) rather than JWT: a session row is something
 * you can look up and revoke; a JWT isn't. Twenty users is not a scale problem.
 *
 * `lib/generated/prisma` is our OWN generated client (Prisma 7's custom `output`
 * path, see schema.prisma), not the `@prisma/client` package `@auth/prisma-adapter`
 * types itself against. Its `.d.ts` resolves to `any` here as a result — harmless,
 * since the adapter is plain JS underneath and only touches `prisma.account`,
 * `.session`, `.user`, `.verificationToken`, all of which exist on our client.
 */

import NextAuth from "next-auth";
import Nodemailer from "next-auth/providers/nodemailer";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "./db";

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(prisma),
  providers: [
    Nodemailer({
      // docs/API.md fixes the wire path as `/api/auth/signin/email` (and the
      // frontend calls `signIn("email", …)`) — Auth.js v5's default provider id
      // for this is "nodemailer", so it's overridden here rather than drifting
      // the contract to match the library's naming.
      id: "email",
      name: "Email",
      // Auth.js's Nodemailer provider throws AT CONSTRUCTION (not at send time) if
      // `server` is falsy — which runs the instant anything imports this module,
      // including `next build`'s page-data collection. A placeholder keeps every
      // environment importable; a real deploy without EMAIL_SERVER set still fails
      // loudly, just at the first actual sign-in attempt instead of at build time.
      server: process.env.EMAIL_SERVER || "smtp://localhost:1025",
      from: process.env.EMAIL_FROM || "JW Bets <no-reply@localhost>",
    }),
  ],
  pages: {
    // The UI is one field, one button, and a "check your email" state (F2's job).
    // Pointing sign-in at the room list keeps a signed-out visitor from landing on
    // Auth.js's unstyled default page.
    signIn: "/",
    verifyRequest: "/",
  },
  callbacks: {
    // Reshapes the row Auth.js reads back from the DB into the `UserRef`-plus-email
    // shape docs/API.md promises from `GET /api/auth/session` — id included, which
    // the default callback drops.
    session({ session, user }) {
      return {
        ...session,
        user: {
          id: user.id,
          name: user.name ?? null,
          email: user.email,
          image: user.image ?? null,
        },
      };
    },
  },
});
