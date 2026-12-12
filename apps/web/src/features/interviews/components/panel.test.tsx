import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { manageInterview } from "../actions";
import { InterviewPanel } from "./panel";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("../actions", () => ({
  manageInterview: vi.fn(async () => ({ ok: true })),
}));
vi.mock("@/lib/datetime/time", () => ({ Time: () => <span>Jan 1</span> }));
vi.mock("@rallly/ui/sonner", () => ({ toast: { error: vi.fn() } }));
const props = {
  id: "week",
  zone: "America/Chicago",
  boardLink: "https://example.org/invite/week",
  open: true,
  slots: [{ id: "a", start: "2099-01-01T16:00:00Z" }],
  voters: ["a@example.org", "b@example.org"].map((email) => ({
    name: email,
    email,
    yes: ["a"],
  })),
  data: {
    shared: "https://example.org/interview/common",
    automatic: false,
    connected: true,
    rows: [],
  },
};
test("only a complete panel can prepare private links, without sending", async () => {
  const user = userEvent.setup();
  render(<InterviewPanel {...props} />);
  await user.type(
    screen.getByLabelText("Candidate emails"),
    "guest@example.net",
  );
  const submit = screen.getByRole("button", { name: "Create booking links" });
  await user.click(screen.getAllByRole("checkbox")[0]);
  expect(submit).toBeDisabled();
  await user.click(screen.getAllByRole("checkbox")[1]);
  await user.click(submit);
  await waitFor(() =>
    expect(manageInterview).toHaveBeenCalledWith({
      poll: "week",
      action: "issue",
      panel: ["a@example.org", "b@example.org"],
      candidates: ["guest@example.net"],
      automatic: false,
    }),
  );
});
test("booking links appear only after they are issued", () => {
  render(
    <InterviewPanel
      {...props}
      data={{
        ...props.data,
        rows: [
          {
            id: "r",
            email: "guest@example.net",
            status: "waiting",
            automatic: false,
            expires: "2099-01-01T16:00:00Z",
            url: "https://example.org/book#private",
          },
        ],
      }}
    />,
  );
  expect(screen.getByLabelText("Shared candidate link")).toHaveValue(
    props.data.shared,
  );
  expect(
    screen.getByLabelText("Private link for guest@example.net"),
  ).toHaveValue("https://example.org/book#private");
  expect(screen.queryByText("Send with Workspace")).toBeNull();
});
