import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GoogleOAuthClient } from "@/lib/oauth/providers/google";
import {
  canHostMeet,
  checkMeetGrant,
  meetConfig,
  meetScope,
} from "./meet-client";

beforeEach(() => {
  vi.stubEnv("GOOGLE_CLIENT_ID", "login");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "external");
  vi.stubEnv("GOOGLE_MEET_CLIENT_ID", "meet");
  vi.stubEnv("GOOGLE_MEET_CLIENT_SECRET", "internal");
  vi.stubEnv("GOOGLE_MEET_DOMAIN", "example.org");
});
afterEach(() => vi.unstubAllEnvs());
it("isolates Workspace consent from external Calendar grants", () => {
  const config = meetConfig();
  if (!config) throw new Error("Missing config");
  expect(config.provider).not.toBe("google");
  const url = new GoogleOAuthClient({
    ...config,
    scopes: [meetScope],
  }).getAuthorizationUrl("state", "verifier");
  expect(url.searchParams.get("client_id")).toBe("meet");
  expect(url.searchParams.get("hd")).toBe("example.org");
  expect(url.searchParams.has("include_granted_scopes")).toBe(false);
  expect(url.searchParams.get("scope")).toBe(meetScope);
});
it("keeps upstream shared grants only when the override is absent", () => {
  vi.stubEnv("GOOGLE_MEET_CLIENT_SECRET", undefined);
  expect(meetConfig()).toBeNull();
  vi.stubEnv("GOOGLE_MEET_CLIENT_ID", undefined);
  vi.stubEnv("GOOGLE_MEET_DOMAIN", undefined);
  const config = meetConfig();
  if (!config) throw new Error("Missing config");
  expect(config.provider).toBe("google");
  expect(
    new GoogleOAuthClient({ ...config, scopes: [] })
      .getAuthorizationUrl("state", "verifier")
      .searchParams.get("include_granted_scopes"),
  ).toBe("true");
});
it("only offers automatic hosting to verified Workspace users", () => {
  expect(canHostMeet(null)).toBe(false);
  expect(canHostMeet({ email: "user@example.org" })).toBe(false);
  expect(
    canHostMeet({ email: "user@example.org.other", emailVerified: true }),
  ).toBe(false);
  expect(canHostMeet({ email: "user@EXAMPLE.org", emailVerified: true })).toBe(
    true,
  );
});
it("requires the same Google account and a durable Meet grant", () => {
  const tokens = {
    accessToken: "test",
    refreshToken: "test",
    scopes: [meetScope],
  };
  const email = "a@example.org";
  expect(() => checkMeetGrant(email, "b@example.org", tokens)).toThrow();
  expect(() =>
    checkMeetGrant(email, email, { ...tokens, scopes: [] }),
  ).toThrow();
  expect(() =>
    checkMeetGrant(email, email, { ...tokens, refreshToken: undefined }),
  ).toThrow();
  expect(() => checkMeetGrant(email, email, tokens)).not.toThrow();
});
