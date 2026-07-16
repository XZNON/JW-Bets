// GET/POST /api/rooms/{slug}/bets — docs/API.md "Bets — B4".
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { assertRoomMember } from "@/lib/authz";
import { withRoute } from "@/lib/errors";
import { getRoomBySlugOrThrow } from "@/lib/rooms";
import { effectiveStatus, isTerminal, type LifecycleBet } from "@/lib/lifecycle";
import {
  buildBetDetail,
  buildBetSummary,
  decodeCursor,
  encodeCursor,
  getBetOrThrow,
  parseBetFields,
  parseOutcomes,
  validateStatusFilter,
} from "@/lib/bets";

export const GET = withRoute(async (req: NextRequest, { params }: { params: Promise<{ slug: string }> }) => {
  const { slug } = await params;
  const user = await requireUser();
  const room = await getRoomBySlugOrThrow(slug);
  await assertRoomMember(prisma, user.id, room.id);

  const now = new Date();
  const searchParams = req.nextUrl.searchParams;

  const statusParams = searchParams.getAll("status");
  const statusFilter = statusParams.length ? validateStatusFilter(statusParams) : null;

  const limitRaw = Number(searchParams.get("limit") ?? "20");
  const limit = Number.isFinite(limitRaw) ? Math.min(50, Math.max(1, Math.floor(limitRaw))) : 20;
  const offset = decodeCursor(searchParams.get("cursor"));

  const bets = await prisma.bet.findMany({
    where: { roomId: room.id },
    include: { creator: { select: { id: true, name: true, image: true } }, outcomes: { select: { id: true } } },
  });

  // A DRAFT's terms aren't public until publish (docs/API.md: "After this, the
  // terms are public and binding") — nobody but the creator sees it in the list.
  const visible = bets.filter((bet) => bet.status !== "DRAFT" || bet.creatorId === user.id);

  const withStatus = visible.map((bet) => ({ bet, status: effectiveStatus(bet as LifecycleBet, now) }));
  const filtered = statusFilter ? withStatus.filter((row) => statusFilter.includes(row.status)) : withStatus;

  // Live bets (closing next first), then finished ones (most recently resolved first).
  filtered.sort((a, b) => {
    const aLive = !isTerminal(a.status);
    const bLive = !isTerminal(b.status);
    if (aLive !== bLive) return aLive ? -1 : 1;
    if (aLive) return a.bet.closesAt.getTime() - b.bet.closesAt.getTime();
    const aTime = (a.bet.resolvedAt ?? a.bet.voidedAt ?? a.bet.createdAt).getTime();
    const bTime = (b.bet.resolvedAt ?? b.bet.voidedAt ?? b.bet.createdAt).getTime();
    return bTime - aTime;
  });

  const page = filtered.slice(offset, offset + limit);
  const nextCursor = offset + limit < filtered.length ? encodeCursor(offset + limit) : null;

  const summaries = await Promise.all(page.map((row) => buildBetSummary(row.bet, room.slug, user.id, now)));

  return NextResponse.json({ bets: summaries, nextCursor, serverTime: now.toISOString() });
});

export const POST = withRoute(async (req: NextRequest, { params }: { params: Promise<{ slug: string }> }) => {
  const { slug } = await params;
  const user = await requireUser();
  const room = await getRoomBySlugOrThrow(slug);
  const membership = await assertRoomMember(prisma, user.id, room.id);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const fields = parseBetFields(body);
  const outcomes = parseOutcomes(body.outcomes);

  const created = await prisma.$transaction(async (tx) => {
    const bet = await tx.bet.create({
      data: {
        roomId: room.id,
        creatorId: user.id,
        title: fields.title,
        description: fields.description,
        resolutionCriteria: fields.resolutionCriteria,
        upiId: fields.upiId,
        upiQrUrl: fields.upiQrUrl,
        rakeEnabled: fields.rakeEnabled,
        rakeBps: fields.rakeBps,
        opensAt: fields.opensAt,
        closesAt: fields.closesAt,
        reconcileBy: fields.reconcileBy,
        eventAt: fields.eventAt,
      },
    });

    for (const outcome of outcomes) {
      await tx.outcome.create({ data: { betId: bet.id, label: outcome.label, sortOrder: outcome.sortOrder } });
    }

    await tx.auditLog.create({
      data: {
        betId: bet.id,
        actorId: user.id,
        action: "BET_CREATED",
        payload: { title: fields.title, outcomeCount: outcomes.length },
      },
    });

    return bet;
  });

  const full = await getBetOrThrow(created.id);
  const detail = await buildBetDetail(full, user.id, membership.role === "ADMIN", new Date());
  return NextResponse.json(detail, { status: 201 });
});
