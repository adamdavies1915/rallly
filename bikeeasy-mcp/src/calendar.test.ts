import test from 'node:test';
import assert from 'node:assert/strict';
import { Auth, calendarKey, calendarScopes, verifyInternal } from './auth.js';
import { Store, randomToken } from './store.js';
import { Scheduling, scheduleSchema } from './scheduling.js';
import { deliver } from './calendar.js';
import { issueBatch, linkSchema, visit, groupId, candidateLink, listBookings, revoke } from './bookings.js';
const actor = { id: '1', sub: 'staff', email: 'staff@bikeeasy.org' };
const external = { id: '2', sub: 'guest', email: 'external@example.net' };
const guests = ['one@example.net', 'two@example.net'];
function setup() {
  const store = new Store(':memory:', randomToken());
  const auth = new Auth(
    {
      baseUrl: 'https://example.org',
      googleClientId: 'outside',
      googleClientSecret: 'outside-secret',
      internalId: 'inside',
      internalSecret: 'test-secret',
      clientId: 'claude',
      clientSecret: randomToken(),
      sendCalendar: true,
    },
    store,
    async () => actor.id,
  );
  store.put(calendarKey(actor), 'fake');
  const s = new Scheduling(store, auth, 'https://example.org', 'fake', actor);
  s.poll = async () => ({
    id: 'p',
    title: 'Interview',
    description: null,
    status: 'open',
    kind: 'time',
    timeZone: 'America/Chicago',
    options: [{ id: 't', startTime: '2099-02-02T16:00:00Z', duration: 60 }],
    participants: guests.map((email) => ({
      email,
      id: email,
      name: 'Person',
      votes: [{ optionId: 't', type: 'yes' }],
    })),
  });
  return s;
}
test('internal calendar grants require the same Workspace identity, both scopes and explicit activation', () => {
  const s = setup(),
    scope = calendarScopes.join(' ');
  verifyInternal(actor, actor, 'bikeeasy.org', scope);
  assert.throws(() => verifyInternal(actor, actor, undefined, scope));
  assert.throws(() => verifyInternal(actor, { ...actor, sub: 'other' }, 'bikeeasy.org', scope));
  assert.throws(() => verifyInternal(actor, actor, 'bikeeasy.org', calendarScopes[0]));
  assert.throws(() => verifyInternal(external, external, 'bikeeasy.org', scope));
  assert.equal(s.auth.canSend(external), false);
  s.auth.config.sendCalendar = false;
  assert.equal(s.auth.canSend(actor), false);
});
const inputs = ['candidate@example.net', 'second@example.org'].map((candidate) =>
  linkSchema.parse({ poll_id: 'p', candidate, board_members: guests }),
);
test('one shared address resolves only the invited email and honors revocation', async () => {
  const s = setup();
  await issueBatch(s, inputs, false);
  const lookup = (email: string) => candidateLink(s.store, groupId(actor, 'p'), email);
  assert.notEqual(lookup(inputs[0].candidate)?.token, lookup(inputs[1].candidate)?.token);
  assert.equal(lookup('stranger@example.org'), undefined);
  assert.equal(candidateLink(s.store, groupId(external, 'p'), inputs[0].candidate), undefined);
  revoke(s, listBookings(s, 'p')[0].booking_id);
  assert.equal(listBookings(s, 'p').length, 1);
});
for (const mode of ['ready', 'missing', 'busy', 'timeout']) {
  test('Calendar handoff ' + mode, async (t) => {
    const s = setup();
    let inserts = 0,
      patches = 0;
    let event: any;
    const calls: any[] = [];
    t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
      const body = init.body instanceof URLSearchParams ? null : JSON.parse(String(init.body ?? '{}'));
      calls.push({ url, body, method: init.method });
      if (url.includes('oauth2.googleapis.com')) return Response.json({ access_token: 'fake' });
      if (url.endsWith('/freeBusy'))
        return Response.json({
          calendars: {
            primary: {
              busy: mode === 'busy' ? [{ start: '2099-02-02T16:00:00Z', end: '2099-02-02T17:00:00Z' }] : [],
            },
          },
        });
      if (init.method === 'POST') {
        inserts++;
        event = {
          id: body.id,
          etag: 'v1',
          hangoutLink: mode === 'missing' ? undefined : 'https://meet.google.com/abc-defg-hij',
        };
        return Response.json(event);
      }
      if (init.method === 'PATCH') {
        patches++;
        if (mode === 'timeout') throw Error('Mock timeout');
        return Response.json(event);
      }
      throw Error('Unexpected request');
    });
    if (mode === 'busy') {
      const plan = await s.prepareEvent(
        scheduleSchema.parse({ poll_id: 'p', option_id: 't', title: 'Meeting', attendees: guests }),
      );
      await deliver(s, plan.operation_id);
      assert.equal(inserts, 0);
      assert.equal(s.planResult(plan.operation_id).status, 'pending');
      return;
    }
    const [link] = await issueBatch(s, inputs, true);
    assert.ok('private_url' in link);
    const token = link.private_url.split('#')[1];
    const open = await visit(s, token);
    assert.ok(open && 'slots' in open && open.slots);
    await Promise.all([visit(s, token, open.slots[0].selection), visit(s, token, open.slots[0].selection)]);
    assert.equal(inserts, 1);
    assert.equal(patches, mode === 'missing' ? 0 : 1);
    const creation = calls.find((c) => c.url.includes('sendUpdates=none'));
    assert.ok(!creation.body.attendees);
    assert.equal(creation.body.conferenceData.createRequest.conferenceSolutionKey.type, 'hangoutsMeet');
    if (patches)
      assert.deepEqual(
        calls
          .find((c) => c.url.includes('sendUpdates=all'))
          .body.attendees.map((p: any) => p.email)
          .sort(),
        [...guests, inputs[0].candidate].sort(),
      );
    const booked = listBookings(s, 'p').find((b) => 'operation' in b);
    assert.ok(booked && 'operation' in booked);
    assert.equal(booked.operation.status, mode === 'ready' ? 'sent' : 'failed');
    await assert.rejects(deliver(s, booked.operation.operation_id));
    assert.throws(() => revoke(s, booked.booking_id));
  });
}
