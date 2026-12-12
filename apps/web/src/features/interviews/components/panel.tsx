"use client";
import { Button } from "@rallly/ui/button";
import { Input } from "@rallly/ui/input";
import { toast } from "@rallly/ui/sonner";
import { CheckIcon, CopyIcon, RefreshCwIcon, VideoIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Time } from "@/lib/datetime/time";
import { manageInterview } from "../actions";
import type { Reservations } from "../loaders";

function CopyLink({ url, label }: { url: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <Input
        aria-label={label}
        readOnly
        value={url}
        onFocus={(event) => event.currentTarget.select()}
      />
      <Button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {
            toast.error("Select and copy the link in the field.");
          }
        }}
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}
type Props = {
  id: string;
  boardLink: string;
  zone: string;
  open: boolean;
  voters: { name: string; email: string; yes: string[] }[];
  slots: { id: string; start: string }[];
  data: Reservations | null;
};
const labels = {
  waiting: "Waiting for candidate",
  pending: "Reserved",
  executing: "Sending",
  sent: "Invitation sent",
  failed: "Check Calendar",
};
export function InterviewPanel({
  id,
  boardLink,
  zone,
  open,
  voters,
  slots,
  data,
}: Props) {
  const router = useRouter();
  const [panel, setPanel] = useState<string[]>([]);
  const [pending, run] = useTransition();
  const [review, setReview] = useState("");
  const [formVisible, setFormVisible] = useState(!data?.rows.length);
  const format = (start: string) => (
    <Time value={new Date(start)} timeZone={zone} showTimeZone />
  );
  const possible = slots.filter(
    (o) =>
      voters.filter((p) => panel.includes(p.email) && p.yes.includes(o.id))
        .length >= 2,
  );
  function change(action: string, fields: Record<string, unknown>) {
    const tab =
      action === "draft" ? window.open("about:blank", "_blank") : null;
    if (action === "draft" && !tab) {
      toast.error("Allow popups to open Google Calendar.");
      return;
    }
    if (tab) tab.opener = null;
    run(async () => {
      try {
        const result = await manageInterview({ poll: id, action, ...fields });
        if (result.error) {
          tab?.close();
          toast.error(result.error);
          return;
        }
        if (result.url && tab) {
          tab.location.replace(result.url);
          return;
        }
        setReview("");
        setFormVisible(false);
        router.refresh();
      } catch {
        tab?.close();
        toast.error("Refresh to check the current booking before retrying.");
      }
    });
  }
  return (
    <div className="space-y-6 text-sm">
      {open ? (
        <section className="space-y-2">
          <h2 className="font-medium">Board availability</h2>
          <p className="text-muted-foreground">
            Share this voting link with interviewers only. Each person needs a
            unique email address.
          </p>
          <CopyLink url={boardLink} label="Board voting link" />
          <details className="rounded-xl border px-4 py-3">
            <summary className="cursor-pointer">
              {slots.length} upcoming slots · {voters.length} interviewers with
              a yes
            </summary>
            {slots.map((slot) => {
              const yes = voters.filter((v) => v.yes.includes(slot.id));
              return (
                <div
                  key={slot.id}
                  className="mt-3 flex flex-wrap justify-between gap-2 border-t pt-3"
                >
                  <span>{format(slot.start)}</span>
                  <span className="text-muted-foreground">
                    {yes.map((v) => v.name || v.email).join(", ") ||
                      "No yes votes"}
                  </span>
                </div>
              );
            })}
          </details>
        </section>
      ) : (
        <p>This poll is closed. Reopen it in Polls to accept reservations.</p>
      )}
      {!data ? (
        <p role="alert">
          Could not load your private bookings. Sign in with your linked Google
          account and refresh.
        </p>
      ) : (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto font-medium">
              My candidates · {data.rows.length}
            </h2>
            <Button size="sm" variant="ghost" onClick={() => router.refresh()}>
              <RefreshCwIcon />
              Refresh
            </Button>
            {open && voters.length >= 2 ? (
              <Button size="sm" onClick={() => setFormVisible(!formVisible)}>
                {formVisible ? "Hide form" : "Add candidates"}
              </Button>
            ) : null}
          </div>
          {open && voters.length < 2 ? (
            <p className="text-muted-foreground">
              Collect two yes votes for the same hour to offer a booking link.
            </p>
          ) : null}
          {open && voters.length >= 2 && formVisible ? (
            <form
              className="space-y-4 rounded-xl border p-4"
              onSubmit={(event) => {
                event.preventDefault();
                const f = new FormData(event.currentTarget);
                change("issue", {
                  candidates: String(f.get("emails"))
                    .split(",")
                    .map((e) => e.trim()),
                  panel,
                  automatic: f.has("automatic"),
                });
              }}
            >
              <label className="block space-y-2" htmlFor="candidate-emails">
                <span>Candidate emails</span>
                <Input
                  type="email"
                  name="emails"
                  id="candidate-emails"
                  multiple
                  required
                  placeholder="Separate addresses with commas"
                />
              </label>
              <fieldset className="space-y-2">
                <legend className="pb-2">Choose eligible interviewers</legend>
                {voters.map((v) => (
                  <label
                    key={v.email}
                    className="flex items-center gap-2 break-all"
                  >
                    <input
                      type="checkbox"
                      checked={panel.includes(v.email)}
                      onChange={(e) =>
                        setPanel(
                          e.target.checked
                            ? [...panel, v.email]
                            : panel.filter((a) => a !== v.email),
                        )
                      }
                    />
                    {v.name}{" "}
                    <span className="text-muted-foreground">{v.email}</span>
                  </label>
                ))}
              </fieldset>
              <p className="text-muted-foreground">
                {possible.length} shared hours before reservations. Each booking
                assigns two people who voted yes.
              </p>
              {data.automatic ? (
                <label className="block">
                  <input type="checkbox" name="automatic" /> Automatically send
                  a Meet invitation when the candidate books
                </label>
              ) : null}
              <Button
                type="submit"
                variant="primary"
                disabled={!possible.length || pending}
              >
                Create booking links
              </Button>
              <p className="text-muted-foreground text-xs">
                Share links yourself. Existing invitations keep their settings.
              </p>
            </form>
          ) : null}
          {open && data.rows.some((r) => r.status === "waiting") ? (
            <div className="space-y-2">
              <h3>Shared candidate link</h3>
              <CopyLink label="Shared candidate link" url={data.shared} />
              <p className="text-muted-foreground">
                Candidates sign in with their invited Google address. For anyone
                without Google, use their individual link below.
              </p>
            </div>
          ) : null}
          {data.rows.map((row) => {
            const act = (action: string) => change(action, { booking: row.id });
            return (
              <article key={row.id} className="space-y-3 border-t py-4">
                <div className="flex flex-wrap justify-between gap-2">
                  <strong className="break-all font-medium">{row.email}</strong>
                  <span className="rounded-full bg-foreground/5 px-2 py-1 text-xs">
                    {labels[row.status]}
                  </span>
                </div>
                {row.start ? (
                  <p>{format(row.start)} · 1 hour</p>
                ) : (
                  <p className="text-muted-foreground">
                    Expires {format(row.expires)} ·{" "}
                    {row.automatic ? "Automatic Meet" : "Manual review"}
                  </p>
                )}
                {row.board ? (
                  <p className="break-words text-muted-foreground">
                    Panel · {row.board.join(", ")}
                  </p>
                ) : null}
                {row.url && open ? (
                  <details>
                    <summary className="mb-2 cursor-pointer">
                      Private link for this candidate only
                    </summary>
                    <CopyLink
                      url={row.url}
                      label={`Private link for ${row.email}`}
                    />
                  </details>
                ) : null}
                {row.status === "failed" || row.manualReview ? (
                  <p role="alert">
                    Check the organizer’s Calendar before taking further action.
                    An event may already exist.
                  </p>
                ) : null}
                {row.status === "pending" && open ? (
                  <div className="space-y-3">
                    <p>
                      Check conflicts and guests. Add a unique Google Meet
                      before saving and sending in Calendar.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button disabled={pending} onClick={() => act("draft")}>
                        <VideoIcon />
                        Open Google Calendar
                      </Button>
                      {data.automatic ? (
                        <Button
                          disabled={pending}
                          onClick={() => setReview(`send${row.id}`)}
                        >
                          Send with Workspace
                        </Button>
                      ) : null}
                      <Button
                        disabled={pending}
                        onClick={() => setReview(`confirm${row.id}`)}
                      >
                        Mark as sent
                      </Button>
                    </div>
                  </div>
                ) : null}
                {row.status === "pending" || row.status === "waiting" ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    onClick={() => setReview(`release${row.id}`)}
                  >
                    Revoke link
                  </Button>
                ) : null}
                {(["confirm", "release", "send"] as const).map((action) =>
                  review === action + row.id ? (
                    <div
                      key={action}
                      className="space-y-2 rounded-xl border p-3"
                    >
                      <p>
                        {action === "confirm"
                          ? "Confirm you already sent the invitation with a unique Meet link. No additional message will be sent."
                          : action === "release"
                            ? "Release this slot and disable this link? Check Calendar first. This will not cancel a calendar event."
                            : "Create a Meet event and email this candidate and both panelists now?"}
                      </p>
                      <Button
                        disabled={pending}
                        variant={
                          action === "release" ? "destructive" : "primary"
                        }
                        onClick={() => act(action)}
                      >
                        {action === "send" ? "Send invitations" : "Confirm"}
                      </Button>{" "}
                      <Button onClick={() => setReview("")}>Cancel</Button>
                    </div>
                  ) : null,
                )}
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
