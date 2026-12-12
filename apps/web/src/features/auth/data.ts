import "server-only";
import { prisma } from "@rallly/database";
import { isSelfHosted } from "@/lib/constants";
import { isEmailBlocked } from "./utils";

// Bike Easy fork: a pending invite permits sign-in, never membership.
// Only the initial administrator's spaces can extend the instance allowlist.
// An invitee creating a personal space cannot grant further instance access.
export async function canUseAccount(
  email: string,
  verified: boolean | "preflight",
) {
  if (!isEmailBlocked(email)) return true;
  const ownerEmail = process.env.INITIAL_ADMIN_EMAIL;
  if (
    !isSelfHosted ||
    !ownerEmail ||
    (verified !== true && verified !== "preflight")
  )
    return false;
  const address = email.toLowerCase();
  const space = {
    owner: {
      email: ownerEmail,
      emailVerified: true,
      banned: false,
      deletedAt: null,
      isAnonymous: false,
    },
  };
  const member = await prisma.spaceMember.findFirst({
    where: {
      space,
      user: {
        email: address,
        emailVerified: true,
        banned: false,
        deletedAt: null,
        isAnonymous: false,
      },
    },
    select: { id: true },
  });
  if (member) return true;
  const invite = await prisma.spaceMemberInvite.findFirst({
    where: { space, email: address },
    select: { id: true },
  });
  return !!invite;
}
