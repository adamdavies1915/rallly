import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Alert, AlertDescription } from '@rallly/ui/alert';
import { Card, CardContent, CardHeader } from '@rallly/ui/card';
import { Button } from '@rallly/ui/button';
import { ArrowLeft, CalendarDays, CircleCheck, Clock, Globe, Info, Loader2, Video } from 'lucide-react';

const token = location.hash.slice(1);
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Chicago';
const day = new Intl.DateTimeFormat('en-US', {
  timeZone: zone,
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
});
const time = new Intl.DateTimeFormat('en-US', {
  timeZone: zone,
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short',
});
const range = (slot) => time.formatRange(new Date(slot.start), new Date(slot.end));

const messages = {
  invalid: [
    'Invitation unavailable',
    'Open the full private link you received or ask the organizer for a new one.',
  ],
  error: [
    'Unable to check your interview',
    'Check your connection and try again. If you already chose a time, we’ll check its status.',
  ],
  empty: ['No times available', 'Please check back later or ask your organizer about other dates.'],
  confirm: [
    'Reserve this time?',
    'We’ll hold this hour for you. Booking may send a Google Calendar invitation to you and the interviewers immediately.',
  ],
  reserved: [
    'Time reserved',
    'Your selection is saved. Look for a calendar invitation after the organizer confirms.',
  ],
  confirmed: ['Interview confirmed', 'Check your email for your Google Calendar invitation.'],
  review: ['Organizer review needed', 'Please contact your organizer to confirm the details.'],
  loading: ['Checking times…'],
  saving: ['Reserving your time…'],
  choose: ['Choose a time'],
};

function Times({ slots, select }) {
  const dates = new Map();
  for (const slot of slots) {
    const date = day.format(new Date(slot.start));
    if (!dates.has(date)) dates.set(date, []);
    dates.get(date).push(slot);
  }
  return Array.from(dates, ([date, choices]) => (
    <section key={date} className="space-y-3">
      <h2 className="flex items-center gap-2 text-sm font-medium">
        <CalendarDays className="size-4 text-muted-foreground" aria-hidden />
        {date}
      </h2>
      <div className="grid gap-2 sm:grid-cols-2">
        {choices.map((slot) => (
          <Button
            key={slot.selection}
            shape="rounded"
            className="h-12 tabular-nums"
            aria-label={date + ', ' + range(slot)}
            onClick={() => select(slot)}
          >
            {range(slot)}
          </Button>
        ))}
      </div>
    </section>
  ));
}

function Booking() {
  const [page, setPage] = useState({ status: 'loading' });
  const heading = useRef(null);
  async function load(selection, changed = false) {
    if (!/^[\w-]{43}$/.test(token)) return setPage({ status: 'invalid' });
    setPage((prev) => ({ title: prev.title, status: selection ? 'saving' : 'loading' }));
    try {
      const response = await fetch('/book', {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, selection }),
      });
      if (response.status === 404) return setPage({ status: 'invalid' });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (data.status === 'unavailable') return load(undefined, true);
      setPage({ ...data, changed, status: data.status || (data.slots.length ? 'choose' : 'empty') });
    } catch {
      setPage({ status: 'error' });
    }
  }
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    heading.current?.focus();
  }, [page.status]);
  const [headline, description] = messages[page.status];
  const pending = ['loading', 'saving'].includes(page.status);
  const done = ['reserved', 'confirmed'].includes(page.status);
  return (
    <main className="flex min-h-dvh flex-col items-center bg-card sm:bg-gray-100 sm:px-5 dark:sm:bg-gray-900">
      <div className="my-auto w-full max-w-2xl py-6 sm:py-12">
        <Card className="max-sm:rounded-none max-sm:border-0 max-sm:shadow-none">
          <CardHeader className="gap-3 border-b p-5 sm:p-7">
            <div className="text-xl font-semibold tracking-tight wrap-anywhere">
              {page.title || 'Bike Easy board interview'}
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground [&>span]:flex [&>span]:items-center [&>span]:gap-1.5 [&_svg]:size-4">
              <span>
                <Clock aria-hidden />
                60 minutes
              </span>
              <span>
                <Video aria-hidden />
                Google Meet
              </span>
              <span>
                <Globe aria-hidden />
                {zone.replaceAll('_', ' ')}
              </span>
            </div>
          </CardHeader>
          <CardContent className="space-y-5 p-5 sm:p-7" aria-live="polite">
            <h1
              ref={heading}
              tabIndex={-1}
              className="flex items-center gap-2 text-lg font-semibold tracking-tight outline-none"
            >
              {pending && <Loader2 className="size-5 animate-spin" aria-hidden />}
              {done && <CircleCheck className="size-5 text-green-600" aria-hidden />}
              {headline}
            </h1>
            {page.changed && (
              <Alert variant="info">
                <Info aria-hidden />
                <AlertDescription>
                  That time is no longer available. We refreshed the list for you.
                </AlertDescription>
              </Alert>
            )}
            {page.start && (
              <div className="space-y-1 rounded-xl bg-muted p-4">
                <div className="font-medium">{day.format(new Date(page.start))}</div>
                <div className="text-sm text-muted-foreground">{range(page)}</div>
              </div>
            )}
            {description && <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>}
            {page.status === 'choose' && (
              <Times
                slots={page.slots}
                select={(slot) => setPage({ ...slot, title: page.title, status: 'confirm' })}
              />
            )}
            {page.status === 'confirm' && (
              <div className="flex flex-wrap-reverse justify-between gap-2 max-sm:flex-col-reverse">
                <Button variant="ghost" size="lg" onClick={() => load()}>
                  <ArrowLeft aria-hidden />
                  Back to times
                </Button>
                <Button variant="primary" size="lg" onClick={() => load(page.selection)}>
                  Reserve this time
                </Button>
              </div>
            )}
            {['error', 'empty'].includes(page.status) && <Button onClick={() => load()}>Check again</Button>}
          </CardContent>
        </Card>
        <footer className="mt-5 space-y-3 px-5 text-center text-xs text-muted-foreground">
          <p>Need another time? Contact the person who shared your invitation.</p>
          <div className="flex justify-center gap-4 [&_a]:underline-offset-4 [&_a:hover]:underline">
            <a href="https://rallly.co" rel="noreferrer">
              Powered by rallly.co
            </a>
            <a href={SOURCE_URL} rel="noreferrer">
              Source code (AGPLv3)
            </a>
          </div>
        </footer>
      </div>
    </main>
  );
}
const theme = matchMedia('(prefers-color-scheme: dark)');
const applyTheme = () => (document.documentElement.className = theme.matches ? 'dark' : 'light');
applyTheme();
theme.addEventListener('change', applyTheme);
window.addEventListener('hashchange', () => location.reload());
createRoot(document.getElementById('booking')).render(<Booking />);
