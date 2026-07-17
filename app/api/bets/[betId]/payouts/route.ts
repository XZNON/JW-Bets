// POST+GET /api/bets/{betId}/payouts — docs/API.md "Resolve & payouts — B6". POST
// generates payouts (creator only, once the dispute window has closed); GET is
// readable by any room member — everything is visible to everyone.
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomMember } from "@/lib/authz";
import { withRoute } from "@/lib/errors";
import { effectiveStatus, type LifecycleBet } from "@/lib/lifecycle";
import { getBetOrThrow, buildBetDetail } from "@/lib/bets";
import { generatePayouts, getBetPayouts, toPayoutDto, type GeneratePayoutsBet } from "@/lib/payouts";
import { finalizePendingVoid, type FinalizePendingVoidBet } from "@/lib/disputes";

export const GET = withRoute(async (_req: Request, { params }: { params: Promise<{ betId: string }> }) => {
  const { betId } = await params;
  const user = await requireUser();
  const bet = await getBetOrThrow(betId);
  await assertRoomMember(prisma, user.id, bet.roomId);

  const payouts = await getBetPayouts(bet.id);
  const distributablePaise = payouts.reduce((sum, p) => sum + p.amountPaise, 0n);

  return NextResponse.json({
    payouts: payouts.map(toPayoutDto),
    distributablePaise: distributablePaise.toString(),
    sumPayoutsPaise: distributablePaise.toString(),
  });
});

export const POST = withRoute(async (_req: Request, { params }: { params: Promise<{ betId: string }> }) => {
  const { betId } = await params;
  const user = await requireUser();
  const bet = await getBetOrThrow(betId);
  const membership = await assertRoomMember(prisma, user.id, bet.roomId);

  const now = new Date();
  const { payouts, distributablePaise, sumPayoutsPaise } =
    effectiveStatus(bet as unknown as LifecycleBet, now) === "VOID"
      ? await finalizePendingVoid(bet as unknown as FinalizePendingVoidBet, user.id, now)
      : await generatePayouts(bet as unknown as GeneratePayoutsBet, user.id, now);

  const updated = await getBetOrThrow(bet.id);
  const detail = await buildBetDetail(updated, user.id, membership.role === "ADMIN", now);

  return NextResponse.json({
    bet: detail,
    payouts: payouts.map(toPayoutDto),
    distributablePaise: distributablePaise.toString(),
    sumPayoutsPaise: sumPayoutsPaise.toString(),
  });
});
