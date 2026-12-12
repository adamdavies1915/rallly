import { beforeEach, expect, it, vi } from "vitest";
import { getTotalSeatsForSpace } from "@/features/space/data";
import { acceptInvite, inviteMember } from "./mutations";

const mock = vi.hoisted(() => ({
  license: vi.fn(),
  send: vi.fn(),
  flags: vi.fn(),
  db: {
    user: { findUnique: vi.fn() },
    spaceMember: { count: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
    spaceMemberInvite: {
      findUnique: vi.fn(),
      create: vi.fn(),
      delete: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));
vi.mock("@rallly/database", () => ({ prisma: mock.db }));
vi.mock("@rallly/emails/templates/space-invite", () => ({
  sendSpaceInviteEmail: mock.send,
}));
vi.mock("@rallly/utils/absolute-url", () => ({
  absoluteUrl: (s: string) => `https://example.org${s}`,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
vi.mock("@/lib/constants", () => ({ isSelfHosted: true }));
vi.mock("@/lib/feature-flags/server", () => ({ isFeatureEnabled: mock.flags }));
vi.mock("@/features/licensing/data", () => ({
  cached_getInstanceLicense: mock.license,
}));
vi.mock("@/features/billing/constants", () => ({ isBillingEnabled: false }));
vi.mock("@/features/billing/data", () => ({ getSpaceSubscription: vi.fn() }));
vi.mock("@/features/instance-policy/data", () => ({
  getInstancePolicy: vi.fn(),
}));
vi.mock("@/emails/branding", () => ({ getInstanceBranding: vi.fn() }));
vi.mock("@/features/activity/mutations", () => ({
  recordPollActivities: vi.fn(),
}));
vi.mock("@/features/scheduled-event/mutations", () => ({
  sendScheduledEventCanceledEmails: vi.fn(),
}));

const request = {
  spaceId: "board",
  spaceName: "Board",
  email: "Member@Example.net",
  role: "member" as const,
  inviter: { id: "owner", name: "Owner" },
};
beforeEach(() => {
  vi.resetAllMocks();
  mock.db.spaceMember.count.mockResolvedValue(1);
  mock.db.spaceMemberInvite.create.mockResolvedValue({ id: "invitation" });
  mock.db.$transaction.mockImplementation((fn) => fn(mock.db));
  mock.db.spaceMember.updateMany.mockResolvedValue({ count: 1 });
});
it("shares a private invite link for an external address without mail or automatic membership", async () => {
  expect(await getTotalSeatsForSpace("board")).toBe(100);
  expect(await inviteMember(request)).toEqual({
    ok: true,
    code: "INVITE_LINK",
    url: "https://example.org/accept-invite/invitation",
    email: "member@example.net",
  });
  expect(mock.db.spaceMemberInvite.create).toHaveBeenCalledWith({
    data: {
      spaceId: "board",
      email: "member@example.net",
      role: "MEMBER",
      inviterId: "owner",
    },
  });
  expect(mock.db.spaceMember.create).not.toHaveBeenCalled();
  expect(mock.send).not.toHaveBeenCalled();
});
it("requires a matching invitation and adopts only its stored role", async () => {
  const input = { spaceId: "board", user: { id: "u", email: request.email } };
  expect(await acceptInvite(input)).toEqual({
    ok: false,
    reason: "INVITE_NOT_FOUND",
  });
  expect(mock.db.spaceMember.create).not.toHaveBeenCalled();
  mock.db.spaceMemberInvite.findUnique.mockResolvedValue({
    id: "invitation",
    role: "MEMBER",
  });
  expect(await acceptInvite(input)).toEqual({ ok: true, memberCount: 2 });
  expect(mock.db.spaceMemberInvite.findUnique).toHaveBeenCalledWith({
    where: { spaceId_email: { spaceId: "board", email: "member@example.net" } },
  });
  expect(mock.db.spaceMember.create).toHaveBeenCalledWith({
    data: { spaceId: "board", userId: "u", role: "MEMBER" },
  });
  expect(mock.db.spaceMemberInvite.delete).toHaveBeenCalledWith({
    where: { id: "invitation" },
  });
});
it("keeps configured commercial seat counts and the existing mail path", async () => {
  mock.license.mockResolvedValue({ seats: 5, type: "PLUS" });
  expect(await getTotalSeatsForSpace("board")).toBe(5);
  mock.flags.mockReturnValue(true);
  expect(await inviteMember(request)).toEqual({
    ok: true,
    code: "INVITE_SENT",
  });
  expect(mock.send).toHaveBeenCalledOnce();
});
