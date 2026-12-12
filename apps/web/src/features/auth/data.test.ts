import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canUseAccount } from "./data";

const db = vi.hoisted(() => ({
  spaceMember: { findFirst: vi.fn() },
  spaceMemberInvite: { findFirst: vi.fn() },
}));
vi.mock("@rallly/database", () => ({ prisma: db }));
vi.mock("@/lib/constants", () => ({ isSelfHosted: true }));

describe("invite-only external sign-in", () => {
  const owner = "owner@example.org";
  const email = "member@example.net";
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("ALLOWED_EMAILS", owner);
    vi.stubEnv("INITIAL_ADMIN_EMAIL", owner);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("keeps the allowlist and refuses uninvited addresses even on the same domain", async () => {
    expect(await canUseAccount(owner, true)).toBe(true);
    expect(db.spaceMember.findFirst).not.toHaveBeenCalled();
    expect(await canUseAccount("other@example.org", true)).toBe(false);
    expect(await canUseAccount(email, true)).toBe(false);
  });

  it("admits an invited address for verification and verified login only while invited", async () => {
    db.spaceMemberInvite.findFirst.mockResolvedValue({ id: "invite" });
    expect(await canUseAccount(email, "preflight")).toBe(true);
    expect(await canUseAccount(email.toUpperCase(), true)).toBe(true);
    expect(db.spaceMemberInvite.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          email,
          space: {
            owner: {
              email: owner,
              emailVerified: true,
              banned: false,
              deletedAt: null,
              isAnonymous: false,
            },
          },
        },
      }),
    );
    expect(await canUseAccount(email, false)).toBe(false);
    db.spaceMemberInvite.findFirst.mockResolvedValue(null);
    expect(await canUseAccount(email, true)).toBe(false);
  });

  it("keeps access through verified membership, without trusting an invitee's own space", async () => {
    db.spaceMember.findFirst.mockResolvedValue({ id: "member" });
    expect(await canUseAccount(email, true)).toBe(true);
    expect(db.spaceMember.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          space: {
            owner: {
              email: owner,
              emailVerified: true,
              banned: false,
              deletedAt: null,
              isAnonymous: false,
            },
          },
          user: {
            email,
            emailVerified: true,
            banned: false,
            deletedAt: null,
            isAnonymous: false,
          },
        },
      }),
    );
    db.spaceMember.findFirst.mockResolvedValue(null);
    expect(await canUseAccount(email, true)).toBe(false);
    vi.stubEnv("INITIAL_ADMIN_EMAIL", "");
    db.spaceMemberInvite.findFirst.mockResolvedValue({ id: "untrusted" });
    expect(await canUseAccount(email, true)).toBe(false);
  });
});
