import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  member: vi.fn(),
  read: vi.fn(),
  invite: vi.fn(),
  close: vi.fn(),
}));
vi.mock("@/features/space/member/data", () => ({
  findConnectorMember: mocks.member,
}));
vi.mock("@/features/poll/data", () => ({ getSchedulingResponses: mocks.read }));
vi.mock("@/features/poll/invite/mutations", () => ({
  sendPollInvite: mocks.invite,
}));
vi.mock("@/features/poll/mutations", () => ({ closePoll: mocks.close }));
vi.mock("../../middleware/rate-limit", () => ({
  rateLimit: async (_c: unknown, next: () => Promise<void>) => next(),
}));
vi.mock("../../middleware/api-key", () => ({
  spaceApiKeyAuth: async (c: any, next: () => Promise<void>) => {
    if (c.req.header("authorization") !== "Bearer test")
      return c.json({ error: "Unauthorized" }, 401);
    c.set("apiAuth", { spaceId: "owned-space", spaceOwnerId: "owner" });
    await next();
  },
}));

import { app } from "./handlers";

beforeEach(() => {
  vi.resetAllMocks();
});
it("rejects unauthenticated requests without touching data", async () => {
  for (const suffix of ["invite", "close"]) {
    expect(
      (await app.request(`/api/bikeeasy/polls/p/${suffix}`, { method: "POST" }))
        .status,
    ).toBe(401);
  }
  expect((await app.request("/api/bikeeasy/polls/p/responses")).status).toBe(
    401,
  );
  expect(mocks.read).not.toHaveBeenCalled();
  expect(mocks.invite).not.toHaveBeenCalled();
  expect(mocks.close).not.toHaveBeenCalled();
});
it("does not invite into an inaccessible poll", async () => {
  mocks.read.mockResolvedValue(null);
  const r = await app.request("/api/bikeeasy/polls/foreign/invite", {
    method: "POST",
    headers: {
      authorization: "Bearer test",
      "content-type": "application/json",
    },
    body: JSON.stringify({ email: "guest@example.org" }),
  });
  expect(r.status).toBe(404);
  expect(mocks.read).toHaveBeenCalledWith({
    pollId: "foreign",
    spaceId: "owned-space",
  });
  expect(mocks.invite).not.toHaveBeenCalled();
});
it("closes only within the authenticated space", async () => {
  mocks.close.mockResolvedValue(null);
  expect(
    (
      await app.request("/api/bikeeasy/polls/foreign/close", {
        method: "POST",
        headers: { authorization: "Bearer test" },
      })
    ).status,
  ).toBe(404);
  expect(mocks.close).toHaveBeenCalledWith({
    pollId: "foreign",
    spaceId: "owned-space",
  });
});

it("only returns the membership handle for a linked Google account in this space", async () => {
  const identity = { email: "member@example.org", sub: "google-id" };
  const lookup = (authorization: string) =>
    app.request("/api/bikeeasy/member", {
      method: "POST",
      headers: { authorization, "content-type": "application/json" },
      body: JSON.stringify(identity),
    });
  expect((await lookup("")).status).toBe(401);
  expect(mocks.member).not.toHaveBeenCalled();
  expect((await lookup("Bearer test")).status).toBe(403);
  expect(mocks.member).toHaveBeenCalledWith("owned-space", identity);
  mocks.member.mockResolvedValue({ id: "membership", userId: "internal" });
  expect(await (await lookup("Bearer test")).json()).toEqual({
    id: "membership",
  });
});
it("does not fall back to the space owner for a removed member", async () => {
  const r = await app.request("/api/bikeeasy/polls/p/close", {
    method: "POST",
    headers: { authorization: "Bearer test", "X-Rallly-Member": "removed" },
  });
  expect(r.status).toBe(403);
  expect(mocks.close).not.toHaveBeenCalled();
});
