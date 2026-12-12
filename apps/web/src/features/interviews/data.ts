import "server-only";
import { prisma } from "@rallly/database";
import type { SpaceContentScope } from "@/lib/tenant-scope";
export function getInterviewMember(scope: SpaceContentScope, userId: string) {
  return prisma.spaceMember.findUnique({
    where: { spaceId_userId: { spaceId: scope.spaceId, userId } },
    select: {
      id: true,
      user: {
        select: {
          email: true,
          emailVerified: true,
          accounts: {
            where: { provider: "google" },
            select: { providerAccountId: true },
            take: 1,
          },
        },
      },
    },
  });
}
export function getInterviewPolls(scope: SpaceContentScope) {
  return prisma.poll.findMany({
    where: {
      spaceId: scope.spaceId,
      ...(scope.createdBy ? { userId: scope.createdBy } : {}),
      deleted: false,
      deletedAt: null,
      kind: "time",
      timeZone: { not: null },
      options: { some: { duration: 60 } },
    },
    select: {
      id: true,
      title: true,
      status: true,
      timeZone: true,
      options: {
        where: { duration: 60 },
        orderBy: { startTime: "asc" },
        select: { startTime: true },
      },
      _count: { select: { participants: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}
