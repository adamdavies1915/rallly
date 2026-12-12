import { buttonVariants } from "@rallly/ui";
import { shortUrl } from "@rallly/utils/absolute-url";
import { ArrowLeftIcon } from "lucide-react";
import { Link } from "@/components/link";
import {
  ListView,
  ListViewActions,
  ListViewContent,
  ListViewHeader,
  ListViewTitle,
  ListViewTitleBar,
} from "@/components/list-view";
import { RefreshOnFocus } from "@/components/refresh-on-focus";
import { InterviewPanel } from "@/features/interviews/components/panel";
import { details, interviewRequest, week } from "@/features/interviews/loaders";

export const metadata = { title: "Interview week" };
export default async function Page({
  params,
}: {
  params: Promise<{ pollId: string }>;
}) {
  const { pollId } = await params;
  const { poll, slots, voters } = await week(pollId);
  const eligible =
    poll.kind === "time" &&
    poll.timeZone &&
    poll.options.some((o) => o.duration === 60);
  const data = eligible
    ? details.safeParse(
        await interviewRequest({ action: "details", poll: pollId }),
      ).data
    : null;
  return (
    <ListView>
      <RefreshOnFocus />
      <ListViewHeader>
        <ListViewTitleBar>
          <Link
            href="/interviews"
            aria-label="Back to interviews"
            className={buttonVariants({ variant: "ghost", size: "icon" })}
          >
            <ArrowLeftIcon />
          </Link>
          <ListViewTitle>{poll.title}</ListViewTitle>
          <ListViewActions>
            <Link href={`/polls/${pollId}`} className={buttonVariants()}>
              View poll
            </Link>
          </ListViewActions>
        </ListViewTitleBar>
      </ListViewHeader>
      <ListViewContent className="px-4 py-5 md:px-6">
        <div className="max-w-3xl">
          {eligible ? (
            <InterviewPanel
              id={poll.id}
              open={poll.status === "open"}
              boardLink={shortUrl(`/invite/${poll.id}`)}
              zone={poll.timeZone ?? "UTC"}
              voters={voters}
              slots={slots.map((o) => ({
                id: o.id,
                start: o.startTime.toISOString(),
              }))}
              data={data ?? null}
            />
          ) : (
            <div className="space-y-4">
              <p>
                Interviews need a timed poll with a time zone and one-hour
                slots.
              </p>
              <Link
                className={buttonVariants({ variant: "primary" })}
                href="/new?interview=1"
              >
                New interview week
              </Link>
            </div>
          )}
        </div>
      </ListViewContent>
    </ListView>
  );
}
