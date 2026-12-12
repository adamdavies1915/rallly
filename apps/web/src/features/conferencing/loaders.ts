import "server-only";

import { cache } from "react";
import { loadOptionalUser, loadUser } from "@/features/user/loaders";
import { canHostMeet } from "@/lib/oauth/meet-client";
import { getAvailableConferencingProviders } from "./constants";
import {
  getConferencingConnections,
  getConnectedConferencingProviders,
} from "./data";

export const loadAvailableConferencingProviders = cache(async () => {
  await loadUser();
  const user = await loadOptionalUser();
  return getAvailableConferencingProviders().filter(
    (p) => p !== "meet" || canHostMeet(user),
  );
});

export const loadConferencingConnections = cache(async () => {
  const user = await loadUser();
  return getConferencingConnections(user.id);
});

// What the poll form needs: the providers this instance offers and the ones
// the organizer has already linked. Guests have nothing to link; a pasted
// link needs no provider, so the options always exist.
export const loadConferencingOptions = cache(
  async ({ userId }: { userId: string | null }) => {
    const providers = getAvailableConferencingProviders();
    const user =
      providers.includes("meet") && userId ? await loadOptionalUser() : null;
    const available = providers.filter(
      (p) => p !== "meet" || canHostMeet(user?.id === userId ? user : null),
    );
    // A provider the user linked before the instance stopped offering it is
    // not offered either.
    const connected = userId
      ? (await getConnectedConferencingProviders(userId)).filter((provider) =>
          available.includes(provider),
        )
      : [];
    return { available, connected };
  },
);
