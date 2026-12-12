import "server-only";
import { OAuthConnectionRefusedError } from "@/lib/oauth/errors";
import type { OAuthTokens } from "@/lib/oauth/types";

export const meetScope =
  "https://www.googleapis.com/auth/meetings.space.created";

// A dedicated Workspace grant must never replace the Calendar credential.
export function meetConfig() {
  const {
    GOOGLE_MEET_CLIENT_ID,
    GOOGLE_MEET_CLIENT_SECRET,
    GOOGLE_MEET_DOMAIN,
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
  } = process.env;
  if (
    GOOGLE_MEET_CLIENT_ID ||
    GOOGLE_MEET_CLIENT_SECRET ||
    GOOGLE_MEET_DOMAIN
  ) {
    if (
      !GOOGLE_MEET_CLIENT_ID ||
      !GOOGLE_MEET_CLIENT_SECRET ||
      !GOOGLE_MEET_DOMAIN ||
      GOOGLE_MEET_CLIENT_ID === GOOGLE_CLIENT_ID
    )
      return null;
    return {
      clientId: GOOGLE_MEET_CLIENT_ID,
      clientSecret: GOOGLE_MEET_CLIENT_SECRET,
      workspaceDomain: GOOGLE_MEET_DOMAIN.toLowerCase(),
      provider: "google-meet-internal",
    };
  }
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) return null;
  return {
    clientId: GOOGLE_CLIENT_ID,
    clientSecret: GOOGLE_CLIENT_SECRET,
    workspaceDomain: undefined,
    provider: "google",
  };
}

export function canHostMeet(
  user?: { email: string; emailVerified?: boolean } | null,
) {
  const config = meetConfig();
  if (!config) return false;
  return (
    !config.workspaceDomain ||
    Boolean(
      user?.emailVerified &&
        user.email.toLowerCase().endsWith(`@${config.workspaceDomain}`),
    )
  );
}

export function checkMeetGrant(
  email: string,
  googleEmail: string,
  tokens: OAuthTokens,
) {
  if (
    email.toLowerCase() !== googleEmail.toLowerCase() ||
    !tokens.refreshToken ||
    !tokens.scopes.includes(meetScope)
  ) {
    throw new OAuthConnectionRefusedError("connection_failed");
  }
}
