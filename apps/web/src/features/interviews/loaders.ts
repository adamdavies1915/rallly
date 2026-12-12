import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { getSchedulingResponses } from "@/features/poll/data";
import { loadPoll } from "@/features/poll/loaders";
import { loadActiveSpaceContentScope } from "@/features/space/loaders";
import { loadUser } from "@/features/user/loaders";
import { getInterviewMember, getInterviewPolls } from "./data";

const host = "https://rallly-mcp.bikeeasy.org";
const status = z.enum(["waiting", "pending", "executing", "failed", "sent"]);
const summary = z.object({
  rows: z.array(
    z.object({
      poll: z.string(),
      status,
      start: z.string().optional(),
      end: z.string().optional(),
    }),
  ),
});
const privateUrl = z.string().startsWith(`${host}/book#`);
export const details = z.object({
  connected: z.boolean(),
  automatic: z.boolean(),
  shared: z.string().startsWith(`${host}/interview/`),
  rows: z.array(
    z.object({
      id: z.string().regex(/^[\w-]{43}$/),
      email: z.email(),
      expires: z.string(),
      automatic: z.boolean(),
      status,
      url: privateUrl.optional(),
      start: z.string().optional(),
      end: z.string().optional(),
      board: z.array(z.email()).optional(),
      manualReview: z.boolean().optional(),
    }),
  ),
});
export type Reservations = z.infer<typeof details>;

const context = cache(async () => {
  const [scope, user] = await Promise.all([
    loadActiveSpaceContentScope(),
    loadUser(),
  ]);
  if (scope.spaceId !== process.env.BIKEEASY_INTERVIEW_SPACE_ID) notFound();
  const member = await getInterviewMember(scope, user.id);
  if (!member?.user.emailVerified) notFound();
  const sub = member.user.accounts[0]?.providerAccountId;
  return {
    scope,
    actor: sub
      ? { id: member.id, email: member.user.email.toLowerCase(), sub }
      : null,
  };
});

export async function interviewRequest(
  command: Record<string, unknown>,
): Promise<unknown> {
  const { actor } = await context();
  const secret = process.env.INTERVIEW_DASHBOARD_SECRET;
  if (!actor || !secret) return null;
  try {
    const response = await fetch(`${host}/internal/interviews`, {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(command.action === "send" ? 75000 : 20000),
      headers: {
        authorization: `Bearer ${secret}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ actor, command }),
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

export async function weeks() {
  const { scope } = await context();
  const [polls, res] = await Promise.all([
    getInterviewPolls(scope),
    interviewRequest({ action: "summary" }),
  ]);
  const parsed = summary.safeParse(res);
  return {
    available: parsed.success,
    items: polls.map((p) => ({
      ...p,
      bookings: parsed.data?.rows.filter((b) => b.poll === p.id) ?? [],
    })),
  };
}
export async function week(id: string) {
  const { scope } = await context();
  await loadPoll(id);
  const poll = await getSchedulingResponses({
    pollId: id,
    spaceId: scope.spaceId,
  });
  if (!poll) notFound();
  const slots = poll.options.filter(
    (o) => o.duration === 60 && o.startTime.getTime() > Date.now(),
  );
  const voters = poll.participants.flatMap((p) => {
    const email = p.email?.toLowerCase();
    if (
      !email ||
      !z.email().safeParse(email).success ||
      poll.participants.filter((o) => o.email?.toLowerCase() === email)
        .length !== 1
    )
      return [];
    const yes = slots
      .filter((o) =>
        p.votes.some((v) => v.optionId === o.id && v.type === "yes"),
      )
      .map((o) => o.id);
    return yes.length ? [{ name: p.name, email, yes }] : [];
  });
  return { poll, slots, voters };
}
