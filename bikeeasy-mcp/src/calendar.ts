import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { same } from './auth.js';
import { checkReservation } from './bookings.js';
import { validateAssignment, type Plan, type Schedule, type Scheduling } from './scheduling.js';

const base = 'https://www.googleapis.com/calendar/v3/';
const events = 'calendars/primary/events';
type Interval = { start: string; end: string };
async function connection(s: Scheduling) {
  const { auth, actor } = s;
  const refresh = auth.calendar(actor);
  if (!refresh) throw Error('Calendar disconnected');
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    body: new URLSearchParams({
      client_id: auth.config.internalId!,
      client_secret: auth.config.internalSecret!,
      grant_type: 'refresh_token',
      refresh_token: refresh,
    }),
  });
  if (!response.ok) throw Error('Calendar reconnect required');
  const token = (await response.json()).access_token;
  if (!token) throw Error('No Calendar token');
  return async (path: string, method = 'GET', body?: unknown, etag?: string) => {
    if (refresh !== auth.calendar(actor)) throw Error('Calendar disconnected');
    const res = await fetch(base + path, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
      headers: {
        authorization: 'Bearer ' + token,
        'content-type': 'application/json',
        ...(etag ? { 'if-match': etag } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw Error('Calendar unavailable');
    return res.json();
  };
}
async function busy(
  api: Awaited<ReturnType<typeof connection>>,
  timeMin: string,
  timeMax: string,
): Promise<Interval[]> {
  const result = await api('freeBusy', 'POST', { timeMin, timeMax, items: [{ id: 'primary' }] });
  const primary = result.calendars?.primary;
  if (!Array.isArray(primary?.busy) || primary.errors?.length) throw Error('Cannot check availability');
  return primary.busy;
}
export async function organizerBusy(s: Scheduling, start: string, end: string) {
  return busy(await connection(s), start, end);
}

// Reserve one execution synchronously. An uncertain write stays locked for manual reconciliation.
export async function deliver(s: Scheduling, id: string) {
  const { actor, auth, store } = s;
  const key = 'plan:' + id;
  const plan = store.get<Plan>(key);
  if (
    !auth.canSend(actor) ||
    !plan ||
    !same(plan.owner, actor) ||
    plan.kind !== 'event' ||
    plan.status !== 'pending'
  )
    throw Error('Delivery unavailable');
  const input = plan.input as Schedule;
  const save = () => store.put(key, plan);
  plan.status = 'executing';
  save();
  try {
    if (!(await auth.active(actor))) throw Error('Inactive');
    const slot = validateAssignment(await s.poll(input.poll_id), input, !!plan.booking);
    const approved = plan.summary as Interval & { timezone: string };
    if (approved.start !== slot.start || approved.end !== slot.end || approved.timezone !== slot.timezone)
      throw Error('Time changed');
    checkReservation(s, slot, plan);
    const api = await connection(s);
    if ((await busy(api, slot.start, slot.end)).length) throw Error('Calendar conflict');
    const eventId = 'be' + createHash('sha256').update(id).digest('hex');
    plan.attempted = true;
    plan.result = { event_id: eventId, source: 'internal_calendar', check_calendar: true };
    save();
    // Invite nobody until Meet is ready. A failed setup cannot send a linkless invitation.
    let event = await api(events + '?conferenceDataVersion=1&sendUpdates=none', 'POST', {
      id: eventId,
      summary: input.title,
      start: { dateTime: slot.start, timeZone: slot.timezone },
      end: { dateTime: slot.end, timeZone: slot.timezone },
      conferenceData: {
        createRequest: { requestId: eventId, conferenceSolutionKey: { type: 'hangoutsMeet' } },
      },
    });
    const path = events + '/' + eventId;
    for (let i = 0; i < 5 && event.conferenceData?.createRequest?.status?.statusCode === 'pending'; i++) {
      await delay(1000);
      event = await api(path);
    }
    if (
      event.id !== eventId ||
      event.status === 'cancelled' ||
      !event.etag ||
      event.attendees?.length ||
      !/^https:\/\/meet\.google\.com\/[a-z-]+$/i.test(event.hangoutLink ?? '')
    )
      throw Error('Meet unavailable');
    if (!(await auth.active(actor)) || !auth.canSend(actor)) throw Error('Disconnected');
    const guests = slot.attendees.filter((email) => email !== actor.email).map((email) => ({ email }));
    const sent = await api(
      path + '?sendUpdates=all&conferenceDataVersion=1',
      'PATCH',
      { attendees: guests, guestsCanInviteOthers: false },
      event.etag,
    );
    if (sent.id !== eventId || sent.hangoutLink !== event.hangoutLink) throw Error('Check Calendar');
    plan.result = { source: 'internal_calendar', event_id: eventId, meet_url: sent.hangoutLink };
    plan.status = 'sent';
    save();
  } catch {
    plan.status = plan.attempted ? 'failed' : 'pending';
    if (!plan.attempted) plan.result = { manual_review: true };
    save();
  }
}
