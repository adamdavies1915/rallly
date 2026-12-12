import { calendarKey } from './auth.js';
import express from 'express';
import { z } from 'zod';
import { cookie, type Actor, type Auth } from './auth.js';
import { hash } from './store.js';
import { issueBatch, groupId, linkSchema, listBookings, revoke } from './bookings.js';
import { scheduleSchema, type Scheduling, type Poll } from './scheduling.js';

const escape = (v: string) =>
  v.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const pollId = linkSchema.shape.poll_id;
const address = z.email().transform((v) => v.toLowerCase());
const page = (
  content: string,
) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Organize | Bike Easy Scheduling</title><link rel="stylesheet" href="/info.css"></head>
<body class="organize"><header><a href="/">Bike Easy Scheduling</a> / <a href="/organize">My polls</a></header><main>${content}</main><footer><a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></footer></body></html>`;
const hidden = (csrf: string) => `<input type="hidden" name="csrf" value="${csrf}">`;
const path = (poll: string) => '/organize?poll=' + encodeURIComponent(poll);
const linkField = (url: string, title: string) =>
  `<label>${title}<input readonly value="${escape(url)}"></label>`;
function people(poll: Poll) {
  return poll.participants.flatMap((p) => {
    const email = address.safeParse(p.email);
    if (!email.success || poll.participants.filter((o) => o.email?.toLowerCase() === email.data).length !== 1)
      return [];
    return [{ ...p, email: email.data }];
  });
}
function details(s: Scheduling, poll: Poll, csrf: string) {
  const id = pollId.parse(poll.id);
  const voters = people(poll);
  const fmt = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: poll.timeZone || 'UTC',
  });
  const date = (start: string) => escape(fmt.format(new Date(start)));
  const options =
    poll.status === 'open' && poll.kind === 'time' && poll.timeZone
      ? poll.options.filter((o) => Date.parse(o.startTime) > Date.now())
      : [];
  const bookings = listBookings(s, id);
  const form = (action: string, fields: string) =>
    `<form method="post" action="${path(id)}">${hidden(csrf)}<input type="hidden" name="action" value="${action}">${fields}</form>`;
  const rows = bookings
    .map((b) => {
      const sent = 'operation' in b && b.operation.status === 'sent';
      const body =
        'operation' in b
          ? `<p>${date(b.start)} · ${escape(b.board_members.join(', '))}</p>${sent ? 'Marked as sent' : `<a href="/review/${b.operation.operation_id}">Review and open Google Calendar</a>`}`
          : linkField(b.private_url, 'Copy this private link for the candidate only') +
            `<small>Expires ${date(b.expires)}</small>`;
      return `<article><strong>${escape(b.candidate)}</strong> · ${b.automatic && s.auth.canSend(s.actor) ? 'Automatic Meet' : 'Manual review'}${body}${sent ? '' : `<details><summary>Revoke link</summary>${form('revoke', `<p>This releases any reservation. Check Calendar first. No cancellation will be sent.</p><input type="hidden" name="booking" value="${b.booking_id}"><button>Confirm revocation</button>`)}</details>`}</article>`;
    })
    .join('');
  const choice = (p: (typeof voters)[number]) =>
    `<label><input type="checkbox" name="person" value="${escape(p.email)}"> ${escape(p.name || 'Participant')} · ${escape(p.email)}</label>`;
  const panel = voters.filter((p) =>
    options.some((o) => o.duration === 60 && p.votes.some((v) => v.optionId === o.id && v.type === 'yes')),
  );
  const meetings = options
    .map((o) => {
      const yes = voters.filter((p) => p.votes.some((v) => v.optionId === o.id && v.type === 'yes'));
      return yes.length
        ? `<details><summary>${date(o.startTime)} · ${o.duration} min · ${yes.length} yes</summary>${form('meeting', `<input type="hidden" name="slot" value="${escape(o.id)}">${yes.map(choice).join('')}<button>Review meeting</button>`)}</details>`
        : '';
    })
    .join('');
  return `<h1>${escape(poll.title)}</h1><p>${escape(poll.status)} · ${escape(poll.timeZone || 'No time zone')} · <a href="${s.ralllyUrl}/poll/${id}">Manage in Rallly</a></p>
 ${poll.status === 'open' ? linkField(s.ralllyUrl + '/invite/' + id, 'Board voting link') : ''}
 <h2 id="bookings">My candidate links</h2>
 ${bookings.length ? linkField(s.auth.config.baseUrl + '/interview/' + groupId(s.actor, id), 'Shared interview link for listed candidates with Google accounts') + '<small>Sign in with the invited email. For anyone without Google, share only their individual link below.</small>' : ''}<p><a href="${path(id)}">Refresh reservations</a> to see new choices. Keep the poll open until invitations are sent.</p>${rows || '<p>No active links yet.</p>'}
 ${
   options.length
     ? `<h2>Invite a candidate</h2>
 ${panel.length >= 2 ? form('issue', `<label>Candidate emails<input name="candidate" type="email" multiple required placeholder="Separate addresses with commas"></label><fieldset><legend>Choose at least two trusted interviewers</legend>${panel.map(choice).join('')}</fieldset><p>Only hours with two available interviewers will appear. Share the same link with your candidates. Existing invitations keep their current settings.</p>${s.auth.canSend(s.actor) ? '<label><input type="checkbox" name="automatic"> Automatically create a Meet event and invite this candidate and the selected panel when they reserve.</label>' : ''}<button>Create private link</button>`) : '<p>Collect two yes votes with distinct email addresses for the same one-hour slot first.</p>'}
 <h2>Internal meeting</h2><p>Select a time and guests who voted yes. Check calendar conflicts before sending.</p>${meetings || '<p>Waiting for votes with email addresses.</p>'}`
     : '<p>Scheduling requires an open poll with future times and a time zone.</p>'
 }
 ${voters.length !== poll.participants.length ? '<p>Responses without a unique valid email cannot be used. Check the poll in Rallly.</p>' : ''}`;
}
export function organizer(auth: Auth, scoped: (actor: Actor) => Scheduling) {
  const router = express.Router();
  router.use(express.urlencoded({ extended: false, limit: '24kb' }));
  router.all('/', async (req, res) => {
    res.set({
      'X-Robots-Tag': 'noindex, nofollow',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    });
    const id = pollId.optional().parse(req.query.poll);
    const key = 'browser:' + hash(cookie(req, '__Host-review') ?? '');
    const session = auth.store.get<{ actor: Actor; csrf: string }>(key);
    if (!session && req.method === 'GET') {
      auth.googleLogin(res, { organize: id ?? '' });
      return;
    }
    if (!session || !(await auth.active(session.actor))) {
      res.sendStatus(403);
      return;
    }
    const s = scoped(session.actor);
    if (req.method === 'GET' && req.query.connect === 'calendar' && auth.canConnect(session.actor)) {
      auth.googleLogin(res, { internal: session.actor, organize: '' });
      return;
    }
    if (req.method === 'POST') {
      if (req.headers.origin !== new URL(auth.config.baseUrl).origin || session.csrf !== req.body?.csrf) {
        res.sendStatus(403);
        return;
      }

      if (req.body.action === 'disconnect') {
        auth.store.delete(calendarKey(session.actor));
        res.redirect(303, '/organize');
        return;
      }
      if (req.body.action === 'logout') {
        auth.store.delete(key);
        res.clearCookie('__Host-review', { secure: true, path: '/' });
        res.redirect(303, '/');
        return;
      }
      if (!id) {
        res.sendStatus(400);
        return;
      }
      const fail = (reason: string) =>
        res
          .status(400)
          .send(
            page(`<h1>Check your selection</h1><p>${reason}</p><a href="${path(id)}">Return to poll</a>`),
          );
      if (req.body.action === 'revoke') {
        const booking = listBookings(s, id).find((b) => b.booking_id === req.body.booking);
        if (!booking) return void fail('This link is unavailable.');
        revoke(s, booking.booking_id);
      } else {
        const poll = await s.poll(id);
        const selected = z.array(address).min(1).max(50).safeParse([req.body.person].flat());
        if (!selected.success || !selected.data.every((email) => people(poll).some((v) => v.email === email)))
          return void fail('Choose participants with unique email addresses.');
        if (req.body.action === 'issue') {
          const candidates = z
            .string()
            .transform((v) => v.split(',').map((a) => a.trim()))
            .pipe(z.array(address).min(1).max(50))
            .safeParse(req.body.candidate);
          if (
            !candidates.success ||
            selected.data.length < 2 ||
            selected.data.length > 49 ||
            candidates.data.some((email) => selected.data.includes(email))
          )
            return void fail('Enter up to 50 candidate addresses separate from the 2–49 interviewers.');
          const inputs = [...new Set(candidates.data)].map((candidate) =>
            linkSchema.parse({ poll_id: id, candidate, board_members: selected.data }),
          );
          if (
            !poll.options.some(
              (o) =>
                o.duration === 60 &&
                Date.parse(o.startTime) > Date.now() &&
                people(poll).filter(
                  (p) =>
                    selected.data.includes(p.email) &&
                    p.votes.some((v) => v.optionId === o.id && v.type === 'yes'),
                ).length >= 2,
            )
          )
            return void fail('Choose interviewers who share a one-hour slot.');
          await issueBatch(s, inputs, req.body.automatic === 'on');
        } else if (req.body.action === 'meeting') {
          const op = await s.prepareEvent(
            scheduleSchema.parse({
              poll_id: id,
              option_id: req.body.slot,
              title: poll.title,
              attendees: selected.data,
            }),
          );
          res.redirect(303, '/review/' + op.operation_id);
          return;
        } else {
          res.sendStatus(400);
          return;
        }
      }
      res.redirect(303, path(id) + '#bookings');
      return;
    }
    if (req.method !== 'GET') {
      res.sendStatus(405);
      return;
    }
    if (id) {
      res.send(page(details(s, await s.poll(id), session.csrf)));
      return;
    }
    const cursor = z.string().max(512).optional().parse(req.query.cursor);
    const { data, nextCursor } = await s.rallly(
      '/api/v1/polls' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''),
    );
    const polls = data
      .map(
        (p: Poll) =>
          `<article><a href="${path(pollId.parse(p.id))}">${escape(p.title)}</a> · ${escape(p.status)}</article>`,
      )
      .join('');
    res.send(
      page(`<h1>Organize a meeting</h1><p>${escape(s.actor.email)}</p>
 ${auth.canConnect(s.actor) ? `<form method="post">${hidden(session.csrf)}${auth.calendar(s.actor) ? `<p>Workspace Calendar connected. ${auth.canSend(s.actor) ? 'Automatic Meet invitations are optional per candidate.' : 'Sending disabled. Use Calendar drafts.'}</p><button name="action" value="disconnect">Disconnect Calendar</button>` : `<p>Optional for Bike Easy staff. Connect your primary calendar for conflict checks and Meet invitations. <a href="/privacy">Privacy policy</a></p><a href="/organize?connect=calendar">Connect Workspace Calendar</a>`}</form>` : '<p>Use the Google Calendar draft to add Meet and send from your own account.</p>'}
 <p><a href="${s.ralllyUrl}/new">Create a poll in Rallly ↗</a> in the Bike Easy space. Require email addresses and choose a time zone. For interviews use one-hour slots. Return here after the board votes.</p>
 <h2>Bike Easy polls</h2>${polls || '<p>No polls here yet.</p>'}
 ${nextCursor ? `<a href="/organize?cursor=${encodeURIComponent(nextCursor)}">More polls</a>` : ''}
 <form method="post">${hidden(session.csrf)}<button name="action" value="logout">Sign out</button></form>`),
    );
  });
  return router;
}
