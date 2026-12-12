import test from 'node:test';
import assert from 'node:assert/strict';
import { Store, randomToken } from './store.js';
import { Auth } from './auth.js';
import { Scheduling } from './scheduling.js';
import { issue, linkSchema, listBookings, revoke, visit } from './bookings.js';

const board = ['one@example.org', 'two@example.org', 'three@example.org'];
function setup() {
  const store = new Store(':memory:', randomToken());
  const config = {
    baseUrl: 'https://example.org',
    organizer: 'owner@example.org',
    googleClientId: '',
    googleClientSecret: '',
    clientId: 'c',
    clientSecret: randomToken(),
  };
  const s = new Scheduling(
    store,
    new Auth(config, store, async () => '1'),
    'https://poll.example.org',
    randomToken(),
    { email: config.organizer, id: '1', sub: 'a' },
  );
  const options = ['16:00', '16:30', '17:00', '18:00'].map((time, i) => ({
    id: String(i),
    startTime: '2099-02-02T' + time + ':00Z',
    duration: 60,
  }));
  const participants = board.map((email, i) => ({
    email,
    name: 'member' + i,
    id: String(i),
    votes: options.map((o) => ({ optionId: o.id, type: o.id === '3' && i > 0 ? 'ifNeedBe' : 'yes' })),
  }));
  s.poll = async () => ({
    id: 'p',
    title: 'Internal title',
    description: null,
    kind: 'time',
    status: 'open',
    timeZone: 'America/Chicago',
    options,
    participants,
  });
  const sends: any[] = [];
  const calendars: Record<string, { busy: { start: string; end: string }[] }> = {
    [config.organizer]: { busy: [] },
  };
  s.google = async (path, method, body) => {
    if (path === 'freeBusy') return { calendars };
    sends.push(body);
    return { id: 'mock' };
  };
  async function create(name: string) {
    const result = await issue(
      s,
      linkSchema.parse({ poll_id: 'p', candidate: name + '@example.net', board_members: board }),
    );
    assert.ok('private_url' in result);
    return result.private_url.split('#')[1];
  }
  return { s, create, sends, calendars, participants };
}
test('two candidates compete, overlap excluded, panel rotates, approval sends once', async () => {
  const { s, create, sends } = setup();
  const a = await create('a'),
    b = await create('b');
  assert.equal(a, await create('a'));
  const data = await visit(s, a);
  assert.ok(data && 'slots' in data && data.slots);
  assert.equal(data.slots.length, 3);
  assert.doesNotMatch(JSON.stringify(data), /@|member0|Internal title/);
  const result = await Promise.all([a, b].map((t) => visit(s, t, data.slots[0].selection)));
  assert.equal(result.filter((r) => r && 'status' in r && r.status === 'reserved').length, 1);
  const winner = result.findIndex((r) => r && 'status' in r && r.status === 'reserved');
  const next = await visit(s, [a, b][1 - winner]);
  assert.ok(next && 'slots' in next && next.slots);
  assert.equal(next.slots.length, 1);
  await visit(s, [a, b][1 - winner], next.slots[0].selection);
  const bookings = listBookings(s, 'p');
  assert.equal(new Set(bookings.flatMap((i) => ('board_members' in i ? i.board_members : []))).size, 3);
  assert.equal(sends.length, 0);
  assert.ok('operation' in bookings[0]);
  const plan = bookings[0].operation.operation_id;
  await s.execute(plan);
  assert.equal(sends[0].attendees.length, 3);
  await assert.rejects(s.execute(plan));
  assert.throws(() => revoke(s, bookings[0].booking_id));
  assert.equal(sends.length, 1);
});
test('revocation invalidates pending plan and token, recheck changed votes', async () => {
  const { s, create, participants, sends } = setup();
  const a = await create('a');
  const data = await visit(s, a);
  assert.ok(data && 'slots' in data && data.slots);
  await visit(s, a, data.slots[0].selection);
  const item = listBookings(s, 'p')[0];
  assert.ok('operation' in item);
  for (const p of participants) p.votes[0].type = 'no';
  await assert.rejects(s.execute(item.operation!.operation_id));
  revoke(s, item.booking_id);
  assert.equal(await visit(s, a), null);
  assert.equal(sends.length, 0);
  assert.deepEqual(listBookings(s, 'p'), []);
});
test('visible calendar conflicts and no tentative panelists', async () => {
  const { s, create, calendars } = setup();
  const block = { start: '2099-02-02T16:00:00Z', end: '2099-02-02T17:00:00Z' };
  calendars[board[1]] = { busy: [block] };
  calendars[board[2]] = { busy: [block] };
  const a = await create('a');
  const data = await visit(s, a);
  assert.ok(data && 'slots' in data && data.slots);
  assert.equal(data.slots.length, 1);
  calendars[s.actor.email].busy.push({ start: block.end, end: '2099-02-02T18:00:00Z' });
  assert.deepEqual(await visit(s, a, data.slots[0].selection), { status: 'unavailable' });
});
test('private booking links are isolated across members of a shared poll', async () => {
  const { s, create } = setup();
  const token = await create('private');
  const other = new Scheduling(s.store, s.auth, s.ralllyUrl, s.key, {
    email: 'another@example.net',
    sub: 'b',
    id: '2',
  });
  other.poll = s.poll;
  assert.deepEqual(listBookings(other, 'p'), []);
  assert.equal(await visit(other, token), null);
  assert.throws(() => revoke(other, listBookings(s, 'p')[0].booking_id));
  await assert.rejects(
    issue(other, linkSchema.parse({ poll_id: 'p', candidate: 'private@example.net', board_members: board })),
  );
  assert.equal(listBookings(s, 'p').length, 1);
});
