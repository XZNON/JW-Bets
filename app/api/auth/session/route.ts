// GET /api/auth/session — docs/API.md "Auth — B3".
//
// A literal route segment beats the `[...nextauth]` catch-all for this exact path
// (Next.js prefers the more specific match), so this is the response the frontend
// actually gets — not Auth.js's default `{ user, expires }` shape. Always 200, even
// signed out: "who am I" is always a legal question to ask.
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";

export async function GET() {
  const user = await getCurrentUser();
  return NextResponse.json({
    user,
    serverTime: new Date().toISOString(),
  });
}
