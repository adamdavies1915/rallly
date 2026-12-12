import { buttonVariants } from "@rallly/ui";
import {
  CalendarDaysIcon,
  ChevronRightIcon,
  PlusIcon,
  VideoIcon,
} from "lucide-react";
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
import { Time } from "@/lib/datetime/time";
import { weeks } from "../loaders";

export async function Interviews() {
  const { available, items } = await weeks();
  return (
    <ListView>
      <RefreshOnFocus />
      <ListViewHeader>
        <ListViewTitleBar>
          <ListViewTitle>Interviews</ListViewTitle>
          <ListViewActions>
            <Link
              href="/new?interview=1"
              className={buttonVariants({ variant: "primary" })}
            >
              <PlusIcon />
              New interview week
            </Link>
          </ListViewActions>
        </ListViewTitleBar>
      </ListViewHeader>
      <ListViewContent className="pt-4 pb-8">
        <p className="px-4 pb-4 text-muted-foreground text-sm md:px-6">
          Choose a poll with one-hour slots. A candidate can book when two
          interviewers are available.
        </p>
        {!available ? (
          <p role="alert" className="px-6 py-3 text-sm">
            Reservation counts unavailable. Check your linked Google account or
            refresh.
          </p>
        ) : null}
        {!items.length ? (
          <div className="flex flex-col items-center gap-3 px-5 py-20 text-center">
            <VideoIcon className="size-8 text-muted-foreground" />
            <h2 className="font-medium">Create your first interview week</h2>
            <p className="max-w-sm text-muted-foreground text-sm">
              Collect availability from the board, then share a booking link
              with candidates.
            </p>
          </div>
        ) : null}
        {items.map((p) => {
          const waiting = p.bookings.filter(
            (b) => b.status === "waiting",
          ).length;
          const sent = p.bookings.filter((b) => b.status === "sent").length;
          const review = p.bookings.length - waiting - sent;
          return (
            <Link
              key={p.id}
              href={`/interviews/${p.id}`}
              className="flex items-center gap-3 border-t px-4 py-4 text-sm hover:bg-accent md:px-6"
            >
              <CalendarDaysIcon className="size-5 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <h2 className="truncate font-medium">{p.title}</h2>
                <p className="text-muted-foreground">
                  <Time
                    value={p.options[0].startTime}
                    preset="date"
                    timeZone={p.timeZone ?? "UTC"}
                  />{" "}
                  · {p.options.length} slots · {p._count.participants} responses
                </p>
              </div>
              <div className="text-right text-muted-foreground text-xs">
                {review > 0 ? (
                  <strong className="block text-foreground">
                    {review} to review
                  </strong>
                ) : null}
                {p.bookings.length
                  ? `${waiting} waiting · ${sent} sent`
                  : p.status === "open"
                    ? "Open"
                    : p.status}
              </div>
              <ChevronRightIcon className="size-4" />
            </Link>
          );
        })}
      </ListViewContent>
    </ListView>
  );
}

// Reservations never create a second public RSVP page or trigger poll finalization.
export async function InterviewEvents({ empty }: { empty: React.ReactNode }) {
  const { items } = await weeks();
  const reservations = items
    .flatMap((p) =>
      p.bookings.flatMap((b) =>
        b.status === "sent" &&
        b.start &&
        b.end &&
        Date.parse(b.end) > Date.now()
          ? [{ start: b.start, p }]
          : [],
      ),
    )
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  if (!reservations.length) return empty;
  return (
    <section className="border-b px-4 py-3 text-sm md:px-6">
      <h2 className="mb-2 font-medium">My upcoming interviews</h2>
      {reservations.map(({ p, start }) => (
        <Link
          className="flex flex-wrap items-center gap-2 py-2 hover:underline"
          key={p.id + start}
          href={`/interviews/${p.id}`}
        >
          <VideoIcon className="size-4" />
          {p.title}
          <span className="ml-auto text-muted-foreground">
            <Time
              value={new Date(start)}
              timeZone={p.timeZone ?? "UTC"}
              showTimeZone
            />
          </span>
        </Link>
      ))}
    </section>
  );
}
