import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import * as z from "zod";
import { getSchedulingResponses } from "@/features/poll/data";
import { sendPollInvite } from "@/features/poll/invite/mutations";
import { closePoll } from "@/features/poll/mutations";
import { findConnectorMember } from "@/features/space/member/data";
import type { ApiKeyAuthEnv } from "../../middleware/api-key";
import { spaceApiKeyAuth } from "../../middleware/api-key";
import { rateLimit } from "../../middleware/rate-limit";

export const app = new Hono<ApiKeyAuthEnv>().basePath("/api/bikeeasy");
app.use("*", async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
});
app.onError((err, c) =>
  err instanceof HTTPException
    ? err.getResponse()
    : c.json({ error: "Request failed" }, 500),
);

app.post("/member", spaceApiKeyAuth, rateLimit, async (c) => {
  const input = z
    .object({ email: z.email(), sub: z.string().min(1).max(255) })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ error: "Invalid identity" }, 400);
  const member = await findConnectorMember(
    c.get("apiAuth").spaceId,
    input.data,
  );
  return member
    ? c.json({ id: member.id })
    : c.json({ error: "Membership required" }, 403);
});

app.get("/polls/:pollId/responses", spaceApiKeyAuth, rateLimit, async (c) => {
  const { spaceId } = c.get("apiAuth");
  const poll = await getSchedulingResponses({
    pollId: c.req.param("pollId"),
    spaceId,
  });
  return poll
    ? c.json({ data: poll })
    : c.json({ error: "Poll not found" }, 404);
});

app.post("/polls/:pollId/close", spaceApiKeyAuth, rateLimit, async (c) => {
  const { spaceId } = c.get("apiAuth");
  const id = c.req.header("X-Rallly-Member");
  const actor = id ? await findConnectorMember(spaceId, { id }) : null;
  if (id && !actor) return c.json({ error: "Membership required" }, 403);
  const poll = await closePoll({
    pollId: c.req.param("pollId"),
    spaceId,
    userId: actor?.userId,
  });
  return poll
    ? c.json({ data: { id: poll.id, status: poll.status } })
    : c.json({ error: "Poll not found" }, 404);
});

app.post("/polls/:pollId/invite", spaceApiKeyAuth, rateLimit, async (c) => {
  const parsed = z
    .object({ email: z.email() })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Valid email required" }, 400);
  const { spaceId, spaceOwnerId } = c.get("apiAuth");
  const pollId = c.req.param("pollId");
  // sendPollInvite is a core mutation: the transport must prove tenant scope first.
  if (!(await getSchedulingResponses({ pollId, spaceId })))
    return c.json({ error: "Poll not found" }, 404);
  const id = c.req.header("X-Rallly-Member");
  const actor = id ? await findConnectorMember(spaceId, { id }) : null;
  if (id && !actor) return c.json({ error: "Membership required" }, 403);
  const result = await sendPollInvite({
    pollId,
    userId: actor?.userId ?? spaceOwnerId,
    email: parsed.data.email,
  });
  return c.json(result, result.ok ? 200 : 409);
});
