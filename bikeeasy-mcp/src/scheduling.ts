import { checkReservation } from './bookings.js';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { same, type Actor, type Auth } from './auth.js';
import { Store, randomToken, hash } from './store.js';

const email = z.email().transform((s) => s.toLowerCase());
export const createPollSchema = z.object({
  title: z.string().min(1).max(255),
  description: z.string().max(1000).default(''),
  timezone: z.string().default('America/Chicago'),
  slots: z
    .array(z.iso.datetime({ offset: true }))
    .min(1)
    .max(100),
  duration: z.number().int().min(15).max(1440).default(60),
});
export const inviteSchema = z.object({ poll_id: z.string().min(1), emails: z.array(email).min(1).max(50) });
export const scheduleSchema = z.object({
  poll_id: z.string().min(1),
  option_id: z.string().min(1),
  title: z.string().min(1).max(255),
  attendees: z.array(email).min(1).max(50),
  allow_if_need_be: z.boolean().default(false),
  interview: z.object({ candidate: email, board_members: z.array(email).length(2) }).optional(),
  close_poll_after_sending: z.boolean().default(false),
});
export type Schedule = z.infer<typeof scheduleSchema>;
export type Poll = {
  id: string;
  title: string;
  description: string | null;
  status: string;
  kind: string;
  timeZone: string | null;
  options: { id: string; startTime: string; duration: number }[];
  participants: {
    id: string;
    name: string;
    email: string | null;
    votes: { optionId: string; type: string }[];
  }[];
};
export type Plan = {
  owner: Actor;
  booking?: string;
  attempted?: boolean;
  id: string;
  kind: 'invite' | 'event';
  input: z.infer<typeof inviteSchema> | Schedule;
  summary: unknown;
  status: 'pending' | 'executing' | 'sent' | 'failed';
  result?: unknown;
  created: string;
};

export function validateAssignment(poll: Poll, input: Schedule, candidateChose = false) {
  if (poll.status !== 'open') throw new Error('Poll is not open');
  const slot = poll.options.find((s) => s.id === input.option_id);
  if (poll.kind !== 'time' || !slot || !poll.timeZone)
    throw new Error('A timed option with an explicit timezone is required');
  if (Date.parse(slot.startTime) <= Date.now()) throw new Error('The slot is in the past');
  const attendees = [...new Set(input.attendees)];
  if (attendees.length !== input.attendees.length) throw new Error('Duplicate attendees');
  if (input.interview) {
    const expected = [input.interview.candidate, ...input.interview.board_members];
    if (
      slot.duration !== 60 ||
      new Set(expected).size !== 3 ||
      attendees.length !== 3 ||
      expected.some((e) => !attendees.includes(e))
    )
      throw new Error(
        'An interview requires one candidate and exactly two distinct board members in a one-hour slot',
      );
  }
  for (const address of attendees) {
    if (candidateChose && input.interview?.candidate === address) continue;
    const matches = poll.participants.filter((p) => p.email?.toLowerCase() === address);
    if (matches.length !== 1)
      throw new Error('Every attendee must have exactly one identifiable poll response');
    const vote = matches[0].votes.find((v) => v.optionId === slot.id)?.type;
    if (vote !== 'yes' && !(vote === 'ifNeedBe' && input.allow_if_need_be))
      throw new Error('An attendee has not confirmed availability for this slot');
  }
  return {
    start: slot.startTime,
    end: new Date(Date.parse(slot.startTime) + slot.duration * 60000).toISOString(),
    timezone: poll.timeZone,
    attendees,
  };
}

export function results(poll: Poll) {
  return {
    poll_id: poll.id,
    title: poll.title,
    status: poll.status,
    timezone: poll.timeZone,
    slots: poll.options.map((slot) => ({
      ...slot,
      responses: poll.participants.map((p) => ({
        participant_id: p.id,
        name: p.name,
        email: p.email,
        response: p.votes.find((v) => v.optionId === slot.id)?.type ?? 'unanswered',
      })),
    })),
  };
}

export class Scheduling {
  constructor(
    public store: Store,
    public auth: Auth,
    public ralllyUrl: string,
    public key: string,
    public readonly actor: Actor,
  ) {}
  async rallly(path: string, method = 'GET', body?: unknown) {
    if (!this.key) throw new Error('Rallly API key is not configured');
    const response = await fetch(this.ralllyUrl + path, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
      headers: {
        'X-Rallly-Member': this.actor.id,
        authorization: `Bearer ${this.key}`,
        'content-type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // Never return arbitrary upstream error bodies, which can include internal data.
    if (!response.ok) throw new Error(`Rallly request failed (${response.status})`);
    return response.json();
  }
  async poll(id: string): Promise<Poll> {
    return (await this.rallly(`/api/bikeeasy/polls/${encodeURIComponent(id)}/responses`)).data;
  }
  async createPoll(input: z.infer<typeof createPollSchema>) {
    new Intl.DateTimeFormat('en', { timeZone: input.timezone });
    if (input.slots.some((s) => Date.parse(s) <= Date.now())) throw new Error('Slots must be in the future');
    return this.rallly('/api/v1/polls', 'POST', {
      organizer: { email: this.actor.email },
      title: input.title,
      description: input.description,
      kind: 'time',
      timeZone: input.timezone,
      duration: input.duration,
      options: [...new Set(input.slots)].map((startTime) => ({ startTime })),
      requireEmail: true,
      hideParticipants: true,
      hideScores: true,
      allowTentativeVotes: true,
    });
  }
  async google(path: string, method = 'GET', body?: unknown) {
    const token = await this.auth.googleAccessToken(this.actor);
    const response = await fetch('https://www.googleapis.com/calendar/v3/' + path, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`Calendar request failed (${response.status})`);
    return response.json();
  }
  async prepareInvite(input: z.infer<typeof inviteSchema>) {
    const poll = await this.poll(input.poll_id);
    if (poll.status !== 'open') throw new Error('Poll is not open');
    input.emails = [...new Set(input.emails)];
    return this.savePlan('invite', input, {
      poll: poll.title,
      recipients: input.emails,
      poll_url: this.ralllyUrl + '/invite/' + encodeURIComponent(poll.id),
      message: 'Rallly will send its standard availability invitation to each recipient.',
    });
  }
  async prepareEvent(input: Schedule) {
    const poll = await this.poll(input.poll_id),
      slot = validateAssignment(poll, input);
    return this.savePlan('event', input, {
      title: input.title,
      organizer: this.actor.email,
      ...slot,
      google_meet: 'A unique Google Meet will be created.',
      tentative_allowed: input.allow_if_need_be,
      close_poll: input.close_poll_after_sending,
    });
  }
  savePlan(kind: Plan['kind'], input: Plan['input'], summary: unknown, booking?: string) {
    // Identical pending plans share one approval; completed plans are not resent.
    const digest = hash(JSON.stringify({ owner: this.actor, kind, input, booking }));
    const previous = this.store.get<string>('plan-digest:' + digest);
    if (previous && this.store.get('plan:' + previous)) return this.planResult(previous);
    const id = randomToken();
    this.store.put(
      'plan:' + id,
      {
        owner: this.actor,
        id,
        kind,
        input,
        summary,
        booking,
        status: 'pending',
        created: new Date().toISOString(),
      } satisfies Plan,
      booking ? 86400 * 365 : 86400 * 7,
    );
    this.store.put('plan-digest:' + digest, id, 86400 * 7);
    return this.planResult(id);
  }
  planResult(id: string) {
    const plan = this.store.get<Plan>('plan:' + id);
    if (!plan || !same(plan.owner, this.actor)) throw new Error('Approval expired');
    return {
      operation_id: id,
      status: plan.status,
      summary: plan.summary,
      result: plan.result,
      approval_url: this.auth.config.baseUrl + '/review/' + id,
      instruction:
        'Show this summary and link to the user. Only the organizer can approve in their browser. No email or calendar invitation is sent until approval.',
    };
  }
  async execute(id: string) {
    const plan = this.store.get<Plan>('plan:' + id);
    if (!plan || !same(plan.owner, this.actor) || plan.status !== 'pending')
      throw new Error('This approval has expired or was already processed');
    plan.status = 'executing';
    this.store.put('plan:' + id, plan, 86400 * 7);
    try {
      if (plan.kind === 'invite') {
        const input = plan.input as z.infer<typeof inviteSchema>;
        const sent: string[] = [];
        for (const address of input.emails) {
          await this.rallly(`/api/bikeeasy/polls/${encodeURIComponent(input.poll_id)}/invite`, 'POST', {
            email: address,
          });
          sent.push(address);
          plan.result = { sent };
          this.store.put('plan:' + id, plan, 86400 * 7);
        }
      } else {
        const input = plan.input as Schedule;
        // Re-read responses at send time, not merely when Claude prepared the plan.
        const slot = validateAssignment(await this.poll(input.poll_id), input, !!plan.booking);
        const approved = plan.summary as { start: string; end: string };
        if (approved.start !== slot.start || approved.end !== slot.end) throw Error('Times changed');
        checkReservation(this, slot, plan);
        const busy = await this.google('freeBusy', 'POST', {
          timeMin: slot.start,
          timeMax: slot.end,
          items: [
            { id: this.actor.email },
            ...slot.attendees.filter((e) => e !== this.actor.email).map((id) => ({ id })),
          ],
        });
        const organizer = busy.calendars?.[this.actor.email];
        if (!organizer || organizer.errors) throw new Error('Cannot verify organizer calendar availability');
        for (const value of Object.values(busy.calendars ?? {}) as any[]) {
          if (value.busy?.length) throw new Error('A visible calendar has a conflicting event');
        }
        const eventId = 'be' + createHash('sha256').update(id).digest('hex');
        const calendar = encodeURIComponent(this.actor.email);
        checkReservation(this, slot, plan);
        plan.attempted = true;
        this.store.put('plan:' + id, plan, 86400 * 365);
        const event = await this.google(
          `calendars/${calendar}/events?conferenceDataVersion=1&sendUpdates=all`,
          'POST',
          {
            id: eventId,
            summary: input.title,
            description: 'Scheduled for Bike Easy from an availability poll.',
            start: { dateTime: slot.start, timeZone: slot.timezone },
            end: { dateTime: slot.end, timeZone: slot.timezone },
            attendees: slot.attendees.map((email) => ({ email })),
            guestsCanModify: false,
            guestsCanInviteOthers: false,
            conferenceData: {
              createRequest: { requestId: eventId, conferenceSolutionKey: { type: 'hangoutsMeet' } },
            },
            extendedProperties: { private: { bikeeasyOperation: id, ralllyPoll: input.poll_id } },
          },
        );
        plan.result = {
          event_id: event.id,
          calendar_url: event.htmlLink,
          meet_url: event.hangoutLink ?? null,
          conference_status: event.conferenceData?.createRequest?.status?.statusCode ?? 'pending',
        };
        this.store.put('plan:' + id, plan, 86400 * 365);
        if (input.close_poll_after_sending)
          await this.rallly(`/api/bikeeasy/polls/${encodeURIComponent(input.poll_id)}/close`, 'POST');
      }
      plan.status = 'sent';
      this.store.put('plan:' + id, plan, 86400 * 365);
    } catch (error) {
      // Do not blindly retry: a timeout may have followed a successful send.
      plan.status = 'failed';
      this.store.put('plan:' + id, plan, 86400 * 365);
      throw error;
    }
    return plan;
  }
}
