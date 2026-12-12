import { deliver, organizerBusy } from './calendar.js';
import { same, type Actor } from './auth.js';
import { z } from 'zod';
import { hash, randomToken, type Store } from './store.js';
import { validateAssignment, type Poll, type Scheduling, type Plan, type Schedule } from './scheduling.js';

const address = z.email().transform((v) => v.toLowerCase());
export const linkSchema = z.object({
  poll_id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
  candidate: address,
  board_members: z.array(address).min(2).max(49),
  title: z.string().trim().min(1).max(140).default('Bike Easy board interview'),
  expires_in_days: z.number().int().min(1).max(30).default(7),
});
type Invite = z.output<typeof linkSchema> & {
  automatic?: boolean;
  owner: Actor;
  token: string;
  expires: number;
  choice?: { start: string; end: string; panel: string[]; plan: string };
};
type Busy = { start: string; end: string };
const overlaps = (a: Busy, b: Busy) =>
  Date.parse(a.start) < Date.parse(b.end) && Date.parse(b.start) < Date.parse(a.end);
const prefix = 'booking:';
const key = (token: string) => prefix + hash(token);
const active = (s: Scheduling) => activeInvites(s.store);
const activeInvites = (store: Store) =>
  store.db
    .prepare("SELECT id FROM state WHERE id GLOB 'booking:*' AND expires > ?")
    .all(Date.now())
    .flatMap((row) => store.get<Invite>(String(row.id)) ?? []);
function locked<T>(s: Scheduling, fn: () => T) {
  s.store.db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    s.store.db.exec('COMMIT');
    return result;
  } catch (e) {
    s.store.db.exec('ROLLBACK');
    throw e;
  }
}
export function checkReservation(s: Scheduling, slot: Busy, plan?: Plan) {
  const holds = active(s).filter((i) => i.choice && overlaps(i.choice, slot));
  if (
    holds.some((i) => i.choice?.plan !== plan?.id) ||
    (plan?.booking && !holds.some((i) => key(i.token) === plan.booking && i.choice?.plan === plan.id))
  ) {
    throw Error('Slot reserved or released');
  }
}
function view(s: Scheduling, i: Invite) {
  return {
    booking_id: hash(i.token),
    automatic: !!i.automatic,
    candidate: i.candidate,
    poll_id: i.poll_id,
    expires: new Date(i.expires).toISOString(),
    title: i.title,
    ...(i.choice
      ? {
          start: i.choice.start,
          end: i.choice.end,
          board_members: i.choice.panel,
          operation: s.planResult(i.choice.plan),
        }
      : {
          private_url: s.auth.config.baseUrl + '/book#' + i.token,
          instruction: 'Share privately with the named candidate only. This link does not send email.',
        }),
  };
}
export function listBookings(s: Scheduling, poll?: string) {
  return active(s)
    .filter((i) => same(s.actor, i.owner) && (poll === undefined || i.poll_id === poll))
    .map((i) => view(s, i));
}
export function revoke(s: Scheduling, id: string) {
  return locked(s, () => {
    const i = s.store.get<Invite>(prefix + id);
    if (!i || !same(i.owner, s.actor)) throw Error('Expired');
    if (i.choice) {
      const plan = s.store.get<Plan>('plan:' + i.choice.plan);
      if (plan?.status !== 'pending' && !(plan?.status === 'failed' && !plan.attempted))
        throw Error('Check Calendar before changing a sent or uncertain booking');
      s.store.delete('plan:' + i.choice.plan);
    }
    s.store.delete(prefix + id);
    return { revoked: true };
  });
}
// The shared address is a routing key only. A Google-verified candidate
// can retrieve only their own unexpired, individually revocable invitation.
export const groupId = (owner: Actor, poll: string) => hash(JSON.stringify([owner.id, poll]));
export function candidateLink(store: Store, group: string, email: string) {
  return activeInvites(store).find((i) => groupId(i.owner, i.poll_id) === group && i.candidate === email);
}
function requirePoll(p: Poll) {
  if (p.status !== 'open' || p.kind !== 'time' || !p.timeZone || !p.options.some((o) => o.duration === 60))
    throw Error('Open timed poll with one-hour slots required');
}
export async function issue(s: Scheduling, input: z.output<typeof linkSchema>) {
  return (await issueBatch(s, [input], false))[0];
}
export async function issueBatch(s: Scheduling, inputs: z.output<typeof linkSchema>[], automatic: boolean) {
  if (automatic && !s.auth.canSend(s.actor)) throw Error('Connect Calendar first');
  if (
    !inputs.length ||
    inputs.some(
      (input) =>
        input.poll_id !== inputs[0].poll_id ||
        new Set([...input.board_members, input.candidate]).size !== input.board_members.length + 1,
    )
  )
    throw Error('Invalid roster');
  requirePoll(await s.poll(inputs[0].poll_id));
  return locked(s, () =>
    inputs.map((input) => {
      const previous = active(s).find((i) => i.poll_id === input.poll_id && i.candidate === input.candidate);
      if (previous && !same(previous.owner, s.actor)) throw Error('Already booked');
      if (previous) return view(s, previous);
      const ttl = input.expires_in_days * 86400;
      const i = {
        ...input,
        automatic,
        owner: s.actor,
        token: randomToken(),
        expires: Date.now() + ttl * 1000,
      };
      s.store.put(key(i.token), i, ttl);
      return view(s, i);
    }),
  );
}
async function availability(s: Scheduling, i: Invite, poll: Poll) {
  requirePoll(poll);
  const options = poll.options
    .filter((o) => o.duration === 60 && Date.parse(o.startTime) > Date.now())
    .sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime));
  if (!options.length) return [];
  const conflicts =
    i.automatic && s.auth.canSend(s.actor)
      ? await organizerBusy(
          s,
          options[0].startTime,
          new Date(Date.parse(options.at(-1)!.startTime) + 3600000).toISOString(),
        )
      : [];
  const holds = active(s);
  const load = (email: string) =>
    holds.filter((v) => v.poll_id === i.poll_id && v.choice?.panel.includes(email)).length;
  const ranked = i.board_members
    .map((email) => ({ email, count: load(email), tie: hash(i.token + email) }))
    .sort((a, b) => a.count - b.count || a.tie.localeCompare(b.tie));
  return options.flatMap((o) => {
    const slot = { start: o.startTime, end: new Date(Date.parse(o.startTime) + 3600000).toISOString() };
    if (conflicts.some((b) => overlaps(b, slot)) || holds.some((h) => h.choice && overlaps(h.choice, slot)))
      return [];
    const panel = ranked
      .filter(({ email }) => {
        const replies = poll.participants.filter((p) => p.email?.toLowerCase() === email);
        return replies.length === 1 && replies[0].votes.some((v) => v.optionId === o.id && v.type === 'yes');
      })
      .slice(0, 2)
      .map((v) => v.email);
    const selection = hash(JSON.stringify([o.id, slot.start, poll.timeZone]));
    return panel.length === 2 ? [{ ...slot, panel, option: o.id, selection }] : [];
  });
}
function receipt(s: Scheduling, i: Invite) {
  const choice = i.choice!;
  const state = s.store.get<Plan>('plan:' + choice.plan)?.status;
  return {
    title: i.title,
    start: choice.start,
    end: choice.end,
    status: state === 'sent' ? 'confirmed' : state === 'failed' ? 'review' : 'reserved',
  };
}
export async function visit(s: Scheduling, token: string, selection?: string) {
  const id = key(token);
  const i = s.store.get<Invite>(id);
  if (!i || !same(i.owner, s.actor)) return null;
  if (i.choice) return receipt(s, i);
  const poll = await s.poll(i.poll_id);
  const options = await availability(s, i, poll);
  let send: string | undefined;
  const result = locked(s, () => {
    const current = s.store.get<Invite>(id);
    if (!current) return null;
    if (current.choice) return receipt(s, current);
    if (!selection)
      return {
        title: i.title,
        timezone: poll.timeZone,
        slots: options.map(({ start, end, selection }) => ({ start, end, selection })),
      };
    const o = options.find((o) => o.selection === selection);
    if (!o || Date.parse(o.start) <= Date.now()) return { status: 'unavailable' };
    const input: Schedule = {
      poll_id: i.poll_id,
      option_id: o.option,
      title: i.title,
      attendees: [i.candidate, ...o.panel],
      interview: { candidate: i.candidate, board_members: o.panel },
      allow_if_need_be: false,
    };
    const slot = validateAssignment(poll, input, true);
    if (active(s).some((h) => h.choice && overlaps(h.choice, slot))) return { status: 'unavailable' };
    const plan = s.savePlan(
      'event',
      input,
      {
        title: i.title,
        organizer: s.actor.email,
        ...slot,
        candidate: i.candidate,
        board_members: o.panel,
        google_meet: 'Check for a unique Google Meet link before sending in Calendar.',
      },
      id,
    );
    if (current.automatic && s.auth.canSend(s.actor)) send = plan.operation_id;
    current.choice = { start: o.start, end: o.end, panel: o.panel, plan: plan.operation_id };
    const ttl = Math.min(86400 * 365, Math.ceil((Date.parse(o.end) - Date.now()) / 1000) + 86400 * 7);
    current.expires = Date.now() + ttl * 1000;
    s.store.put(id, current, ttl);
    return receipt(s, current);
  });
  if (send) {
    await deliver(s, send);
    const saved = s.store.get<Invite>(id);
    return saved?.choice ? receipt(s, saved) : null;
  }
  return result;
}
