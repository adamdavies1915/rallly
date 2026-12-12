import test from 'node:test';
import assert from 'node:assert/strict';
import { Store, randomToken, hash } from './store.js';
import { Auth } from './auth.js';
import { Scheduling, results, scheduleSchema, validateAssignment } from './scheduling.js';
import { application } from './server.js';
const store = new Store(':memory:', randomToken());
const auth = new Auth(
  {
    baseUrl: 'https://example.org',
    clientId: 'claude',
    clientSecret: randomToken(),
    googleClientId: '',
    googleClientSecret: '',
  },
  store,
  async (email, sub) => (email === actor.email && sub === actor.sub ? actor.id : undefined),
);
const actor = { email: 'owner@example.org', sub: 'a', id: '1' };
const s = new Scheduling(store, auth, 'https://poll.example.org', randomToken(), actor);
const attendees = ['candidate@example.org', 'one@example.org', 'two@example.net'];
const poll = {
  id: 'p',
  title: 'Interview week',
  description: null,
  status: 'open',
  timeZone: 'America/Chicago',
  kind: 'time',
  options: [
    { id: 'a', startTime: '2099-02-02T16:00:00Z', duration: 60 },
    { id: 'b', startTime: '2099-02-03T16:00:00Z', duration: 60 },
  ],
  participants: attendees.map((email, i) => ({
    email,
    id: String(i),
    name: 'Guest ' + i,
    votes: [
      { optionId: 'a', type: 'yes' },
      { optionId: 'b', type: ['ifNeedBe', 'no', 'yes'][i] },
    ],
  })),
};
s.poll = async () => poll;
const input = scheduleSchema.parse({
  poll_id: 'p',
  option_id: 'a',
  title: 'Interview',
  attendees,
  interview: { candidate: attendees[0], board_members: attendees.slice(1) },
});
test('one weekly poll, named votes, one-hour panel and internal meeting', () => {
  assert.deepEqual(
    results(poll).slots[1].responses.map((v) => v.response),
    ['ifNeedBe', 'no', 'yes'],
  );
  assert.equal(validateAssignment(poll, input).end, '2099-02-02T17:00:00.000Z');
  assert.throws(() => validateAssignment(poll, { ...input, option_id: 'b', allow_if_need_be: true }));
  assert.throws(() => validateAssignment(poll, { ...input, attendees: attendees.slice(1) }));
  assert.throws(() =>
    validateAssignment(poll, { ...input, attendees: [attendees[0], attendees[1], attendees[1]] }),
  );
  assert.equal(
    validateAssignment(poll, { ...input, interview: undefined, attendees: attendees.slice(1) }).attendees
      .length,
    2,
  );
});
test('draft keeps dates and guests, only a manual confirmation marks sent', async () => {
  const op = await s.prepareEvent({ ...input, title: 'Panel & guests' });
  const draft = new URL(await s.calendarDraft(op.operation_id));
  assert.equal(draft.origin, 'https://calendar.google.com');
  assert.equal(draft.searchParams.get('dates'), '20990202T160000Z/20990202T170000Z');
  assert.equal(draft.searchParams.get('ctz'), 'America/Chicago');
  assert.equal(draft.searchParams.get('text'), 'Panel & guests');
  assert.equal(draft.searchParams.get('add'), attendees.join(','));
  assert.equal(s.planResult(op.operation_id).status, 'pending');
  await assert.rejects(s.execute(op.operation_id, 'invite'));
  await s.execute(op.operation_id, 'confirm-meet');
  await assert.rejects(s.execute(op.operation_id, 'confirm-meet'));
});
test('OAuth PKCE exchange, protected Streamable HTTP, CSRF and revocation', async (t) => {
  const app = application(auth, () => s).listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => app.once('listening', resolve));
  t.after(() => {
    app.close();
  });
  const addr = app.address();
  assert.ok(addr && typeof addr === 'object');
  const url = 'http://127.0.0.1:' + addr.port;
  const op = await s.prepareEvent({ ...input, title: '<test>' });
  const session = randomToken();
  store.put('browser:' + hash(session), { actor, csrf: 'x' });
  const headers = { cookie: '__Host-review=' + session, origin: auth.config.baseUrl };
  const review = url + '/review/' + op.operation_id;
  const page = await (await fetch(review, { headers })).text();
  assert.equal((await fetch(review, { headers })).headers.get('referrer-policy'), 'same-origin');
  assert.match(page, /Add Google Meet/);
  assert.match(page, /&lt;test&gt;/);
  const open = await fetch(review + '?calendar=open', { headers, redirect: 'manual' });
  assert.equal(open.status, 302);
  assert.equal(new URL(open.headers.get('location')!).hostname, 'calendar.google.com');
  const confirm = (confirmed: string) =>
    fetch(review, {
      method: 'POST',
      headers,
      redirect: 'manual',
      body: new URLSearchParams({ confirmed, csrf: 'x' }),
    });
  assert.equal((await confirm('')).status, 400);
  assert.equal((await confirm('meet')).status, 303);
  assert.equal(s.planResult(op.operation_id).status, 'sent');
  for (const path of ['/', '/privacy', '/terms']) {
    const response = await fetch(url + path);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.ok(
      html.includes('Bike Easy Scheduling') &&
        html.includes('href="/privacy"') &&
        html.includes('href="/terms"'),
    );
    assert.ok(!html.includes(s.key));
  }
  assert.equal((await fetch(url + '/mcp')).status, 401);
  const plan = await s.prepareInvite({ poll_id: 'p', emails: attendees });
  assert.equal((await fetch(url + '/review/' + plan.operation_id, { method: 'POST' })).status, 403);
  const client = auth.clientsStore.getClient('claude')!;
  const verifier = randomToken(),
    family = randomToken(),
    code = randomToken();
  store.put('family:' + family, actor);
  store.put('code:' + hash(code), {
    clientId: 'claude',
    family,
    challenge: hash(verifier),
    redirectUri: client.redirect_uris[0],
  });
  const exchange = () =>
    fetch(url + '/token', {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: 'claude',
        client_secret: auth.config.clientSecret,
        redirect_uri: client.redirect_uris[0],
        code_verifier: verifier,
        code,
      }),
    });
  const response = await exchange();
  assert.equal(response.status, 200);
  assert.equal((await exchange()).status, 400);
  const token = (await response.json()).access_token;
  const rpc = (method: string, params = {}) =>
    fetch(url + '/mcp', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + token,
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
  const list = await (await rpc('tools/list')).json();
  assert.equal(list.result.tools.length, 10);
  const result = await (
    await rpc('tools/call', { name: 'get_poll_results', arguments: { poll_id: 'p' } })
  ).text();
  assert.ok(result.includes('ifNeedBe') && !result.includes(s.key));
  await auth.revokeToken(client, { token });
  assert.equal((await rpc('tools/list')).status, 401);
});

test('Claude registration restricts redirects and removal invalidates tokens', async (t) => {
  let membership: string | undefined = 'board-id';
  const other = new Auth(auth.config, store, async () => membership);
  const app = application(other, (a) => new Scheduling(store, other, s.ralllyUrl, s.key, a)).listen(
    0,
    '127.0.0.1',
  );
  await new Promise<void>((resolve) => app.once('listening', () => resolve()));
  t.after(() => {
    app.close();
  });
  const addr = app.address();
  assert.ok(addr && typeof addr === 'object');
  const url = 'http://127.0.0.1:' + addr.port;
  const register = (redirect: string) =>
    fetch(url + '/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ redirect_uris: [redirect], token_endpoint_auth_method: 'none' }),
    });
  assert.equal((await register('https://example.org')).status, 400);
  const response = await register('https://claude.ai/api/mcp/auth_callback');
  assert.equal(response.status, 201);
  const client = await response.json();
  assert.ok(!client.client_secret && client.client_id !== 'claude');
  const family = randomToken(),
    board = { email: 'board@example.net', sub: '123', id: membership };
  store.put('family:' + family, board);
  const token = other.issue(client.client_id, family);
  assert.deepEqual((await other.verifyAccessToken(token.access_token)).extra.actor, board);
  const approval = await s.prepareInvite({ poll_id: 'p', emails: attendees });
  const cookie = randomToken();
  store.put('browser:' + hash(cookie), { csrf: 'x', actor: board });
  const headers = { cookie: '__Host-review=' + cookie, origin: auth.config.baseUrl };
  const review = url + '/review/' + approval.operation_id;
  assert.equal((await fetch(review, { headers })).status, 403);
  assert.equal(
    (await fetch(review, { method: 'POST', headers, body: new URLSearchParams({ csrf: 'x' }) })).status,
    403,
  );
  membership = undefined;
  await assert.rejects(other.verifyAccessToken(token.access_token));
  membership = 'new-member';
  await assert.rejects(other.exchangeRefreshToken(client, token.refresh_token!));
});
test('separate organizers cannot inspect or execute identical plans', async () => {
  const guest = new Scheduling(store, auth, s.ralllyUrl, s.key, {
    email: 'board@example.net',
    sub: 'b',
    id: '2',
  });
  guest.poll = s.poll;
  const first = await s.prepareEvent(input),
    second = await guest.prepareEvent(input);
  assert.notEqual(first.operation_id, second.operation_id);
  assert.throws(() => guest.planResult(first.operation_id));
  await assert.rejects(guest.execute(first.operation_id, 'confirm-meet'));
  assert.match(JSON.stringify(second.summary), /board@example.net/);
});
test('New polls belong to the calling member', async (t) => {
  const board = { email: 'other@example.net', id: '3', sub: 'google3' };
  const other = new Scheduling(store, auth, s.ralllyUrl, s.key, board);
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.ok(url.startsWith('https://poll.example.org/'));
    assert.equal(new Headers(init.headers).get('X-Rallly-Member'), board.id);
    assert.equal(JSON.parse(String(init.body)).organizer.email, board.email);
    return Response.json({ ok: true });
  });
  await other.createPoll({
    title: 'Week',
    description: 'Panel',
    duration: 60,
    timezone: 'America/Chicago',
    slots: ['2099-01-01T15:00:00Z'],
  });
});
test('browser organizer creates a link, reviews a reservation and prepares a meeting without Claude', async (t) => {
  const local = new Store(':memory:', randomToken());
  let active = true;
  const login = new Auth(
    { ...auth.config, googleClientId: 'example', googleClientSecret: 'test' },
    local,
    async () => (active ? actor.id : undefined),
  );
  const service = new Scheduling(local, login, s.ralllyUrl, randomToken(), actor);
  service.poll = async () => poll;
  service.rallly = async (path) => {
    assert.equal(path, '/api/v1/polls');
    return { data: [poll] };
  };
  const app = application(login, () => service).listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => app.once('listening', resolve));
  t.after(() => {
    app.close();
  });
  const addr = app.address();
  assert.ok(addr && typeof addr === 'object');
  const base = 'http://127.0.0.1:' + addr.port;
  const route = base + '/organize?poll=p';
  const redirect = await fetch(route, { redirect: 'manual' });
  assert.equal(new URL(redirect.headers.get('location')!).searchParams.get('scope'), 'openid email');
  const session = randomToken();
  local.put('browser:' + hash(session), { actor, csrf: 'abc' });
  const headers = { origin: login.config.baseUrl, cookie: '__Host-review=' + session };
  const get = async () => (await fetch(route, { headers })).text();
  assert.match(await (await fetch(base + '/organize', { headers })).text(), /Interview week/);
  assert.match(await get(), /Create private link/);
  const post = (action: string, csrf = 'abc') => {
    const body = new URLSearchParams({ action, csrf, candidate: attendees[0], slot: 'a' });
    for (const p of attendees.slice(1)) body.append('person', p);
    return fetch(route, { headers, body, method: 'POST', redirect: 'manual' });
  };
  assert.equal((await post('issue', 'invalid')).status, 403);
  assert.equal((await post('issue')).status, 303);
  const token = (await get()).match(/book#([\w-]{43})/)?.[1];
  assert.ok(token);
  const visit = async (selection?: string) =>
    (
      await fetch(base + '/book', {
        method: 'POST',
        headers: { origin: headers.origin, 'content-type': 'application/json' },
        body: JSON.stringify({ token, selection }),
      })
    ).json();
  const options = await visit();
  assert.equal((await visit(options.slots[0].selection)).status, 'reserved');
  assert.match(await get(), /Review and open Google Calendar/);
  assert.match((await post('meeting')).headers.get('location')!, /^\/review\//);
  active = false;
  assert.equal((await fetch(route, { headers })).status, 403);
});

test('dashboard calls require server credentials and recheck the exact active member', async (t) => {
  const secret = randomToken();
  const previous = process.env.INTERVIEW_DASHBOARD_SECRET;
  process.env.INTERVIEW_DASHBOARD_SECRET = secret;
  const local = new Store(':memory:', randomToken());
  const service = new Scheduling(local, auth, s.ralllyUrl, randomToken(), actor);
  service.poll = s.poll;
  const app = application(auth, () => service).listen(0, '127.0.0.1');
  if (previous === undefined) delete process.env.INTERVIEW_DASHBOARD_SECRET;
  else process.env.INTERVIEW_DASHBOARD_SECRET = previous;
  await new Promise<void>((resolve) => app.once('listening', resolve));
  t.after(() => {
    app.close();
  });
  const addr = app.address();
  assert.ok(addr && typeof addr === 'object');
  const post = (command: object, who = actor, key = secret) =>
    fetch('http://127.0.0.1:' + addr.port + '/internal/interviews', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      body: JSON.stringify({ actor: who, command }),
    });
  const details = { action: 'details', poll: 'p' };
  assert.equal((await post(details, actor, 'wrong')).status, 403);
  assert.equal((await post(details, { ...actor, id: 'old' })).status, 403);
  const issue = {
    action: 'issue',
    poll: 'p',
    candidates: [attendees[0]],
    panel: attendees.slice(1),
    automatic: false,
  };
  assert.equal((await post(issue)).status, 200);
  const data = await (await post(details)).json();
  assert.equal(data.rows.length, 1);
  assert.ok(data.rows[0].url.includes('/book#'));
  const summary = await (await post({ action: 'summary' })).json();
  assert.deepEqual(summary.rows, [{ poll: 'p', status: 'waiting' }]);
  const release = { action: 'release', poll: 'other', booking: data.rows[0].id };
  assert.equal((await post(release)).status, 404);
  assert.equal((await post({ ...release, poll: 'p' })).status, 200);
  assert.deepEqual((await (await post(details)).json()).rows, []);
});
