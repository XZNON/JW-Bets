"use client";

import { Suspense, use } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { RoleBadge } from "@/components/role-badge";
import { ErrorState, Skeleton, SkeletonRows } from "@/components/states";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useAsync } from "@/hooks/use-async";
import { asScenario, getInvite, getRoom, listMembers } from "@/mocks/api";
import { CURRENT_USER } from "@/mocks/data";
import type { RoomMember } from "@/types/api";

/**
 * Who's in, and how to get someone else in.
 *
 * The invite panel is above the list rather than buried under it, because the
 * reason anyone opens this screen is almost always "add someone", not "audit the
 * membership".
 */
export default function MembersPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return (
    <Suspense fallback={<SkeletonRows rows={5} />}>
      <Members slug={slug} />
    </Suspense>
  );
}

function Members({ slug }: { slug: string }) {
  const scenario = asScenario(useSearchParams().get("mock"));

  const { state: room } = useAsync(() => getRoom(slug, scenario), `room:${slug}:${scenario}`);
  const { state: members, retry } = useAsync(() => listMembers(slug, scenario), `members:${slug}:${scenario}`);

  const isAdmin = room.data?.role === "ADMIN";

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <Link
          href={`/rooms/${slug}`}
          className="-ml-1 inline-flex w-fit items-center gap-1 rounded-sm font-sans text-xs text-chalk hover:text-bone"
        >
          <ArrowLeft aria-hidden="true" className="size-3.5" />
          {room.data?.name ?? "Back"}
        </Link>

        <h1 className="font-display text-3xl font-bold leading-none tracking-wide text-bone">
          People
        </h1>
      </div>

      {/* Admin-only by contract — GET .../invite returns NOT_ADMIN otherwise. The
          panel is hidden rather than shown-and-disabled: a disabled button is a
          promise that tapping it would work if only you were someone else. */}
      {isAdmin && <InvitePanel slug={slug} />}

      {members.status === "loading" && <SkeletonRows rows={5} />}

      {members.status === "error" && <ErrorState message={members.error.message} onRetry={retry} />}

      {members.status === "ready" && (
        <ul className="flex flex-col divide-y divide-rule rounded-md border border-rule bg-panel">
          {members.data.members.map((member) => (
            <li key={member.user.id}>
              <MemberRow member={member} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * The link you'd paste into WhatsApp.
 *
 * It's the room's opaque `inviteToken`, not the bare slug — PLAN.md is explicit
 * that "a member list, once someone's in, is worth protecting from a guessed URL,
 * even inside a friend group".
 *
 * The URL is shown, not just copied. A link you're about to send to eighteen people
 * is one you want to see before you send it, and a bare "Copied!" with nothing on
 * screen is a thing you have to trust rather than check.
 */
function InvitePanel({ slug }: { slug: string }) {
  const { state, retry } = useAsync(() => getInvite(slug), `invite:${slug}`);

  if (state.status === "loading") {
    return (
      <div className="flex flex-col gap-3 rounded-md border border-rule bg-panel p-4">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }

  if (state.status === "error") {
    return <ErrorState message={state.error.message} onRetry={state.error.code === "NOT_ADMIN" ? undefined : retry} />;
  }

  return (
    <div className="flex flex-col gap-3 rounded-md border border-rule bg-panel p-4">
      <div className="flex flex-col gap-1">
        <span className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim">
          Invite link
        </span>
        <p className="font-sans text-xs leading-relaxed text-chalk">
          Anyone with this link can join and see every bet, amount and name in here. Send it to
          people you’d lend money to.
        </p>
      </div>

      {/* break-all, not truncate: a token you can't see all of is one you can't
          check, and this box is 390px wide. It scrolls inside itself — the page
          never scrolls sideways. */}
      <code className="block overflow-x-auto rounded-sm border border-rule bg-board px-2.5 py-2 font-mono text-xs leading-relaxed break-all text-chalk">
        {state.data.url}
      </code>

      <CopyButton value={state.data.url} label="Copy invite link" className="w-full" />
    </div>
  );
}

function MemberRow({ member }: { member: RoomMember }) {
  const isYou = member.user.id === CURRENT_USER.id;
  const initials = member.user.name.trim().slice(0, 2).toUpperCase();

  return (
    <div className="flex items-center gap-3 p-3">
      <Avatar className="size-9 shrink-0 border border-rule-strong">
        {member.user.image && <AvatarImage src={member.user.image} alt="" />}
        <AvatarFallback className="bg-panel-high font-mono text-[11px] font-medium text-chalk">
          {initials}
        </AvatarFallback>
      </Avatar>

      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-sans text-sm font-medium text-bone">
            {member.user.name}
          </span>
          {isYou && <span className="shrink-0 font-sans text-xs text-chalk-dim">you</span>}
        </span>
        {/* Everyone in the room can see everyone's address (API.md includes email
            in member lists). That's the deal in a room where you're all paying each
            other over UPI. */}
        <span className="truncate font-mono text-xs text-chalk-dim">{member.user.email}</span>
      </div>

      <RoleBadge role={member.role} />
    </div>
  );
}
