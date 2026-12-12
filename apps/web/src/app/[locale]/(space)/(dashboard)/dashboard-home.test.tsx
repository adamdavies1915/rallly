import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { DashboardHome } from "./dashboard-home";

vi.mock("@/i18n/server", () => ({ getTranslation: async () => ({}) }));
vi.mock("react-i18next/TransWithoutContext", () => ({
  Trans: ({ defaults }: { defaults: string }) => defaults,
}));
vi.mock("@/lib/feature-flags/server", () => ({
  isFeatureEnabled: () => false,
}));
vi.mock("./password-setup-alert", () => ({ PasswordSetupAlert: () => null }));
vi.mock("@/components/hover-prefetch-link", () => ({ HoverPrefetchLink: "a" }));
vi.mock("@/components/list-view", () => ({
  ListView: "main",
  ListViewContent: "section",
  ListViewHeader: "header",
  ListViewTitle: "h1",
  ListViewTitleBar: "div",
}));

test.each([
  true,
  false,
])("Interviews tile enabled = %s", async (showInterviews) => {
  const view = await DashboardHome({
    showInterviews,
    openPollCount: 0,
    openPollUsage: null,
    upcomingEventCount: 0,
    memberCount: 1,
    seatCount: 1,
    hasNoAccounts: false,
    canManageBilling: false,
    canManageMembers: false,
  });
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(view);
  const link = container.querySelector(
    'a[href="https://rallly-mcp.bikeeasy.org/organize"]',
  );
  expect(Boolean(link)).toBe(showInterviews);
  if (showInterviews) {
    expect(link?.textContent).toBe("Interviews");
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toContain("noopener");
  }
});
