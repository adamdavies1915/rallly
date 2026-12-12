import { timingSafeEqual } from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { hash } from './store.js';
import type { Actor, Auth } from './auth.js';
import type { Scheduling } from './scheduling.js';
import { issueBatch, linkSchema, listBookings, groupId, revoke } from './bookings.js';
import { deliver } from './calendar.js';

const poll = linkSchema.shape.poll_id;
const booking = z.string().regex(/^[\w-]{43}$/);
const request = z.object({
  actor: z.object({ id: z.string().min(1), email: z.email(), sub: z.string().min(1) }),
  command: z.discriminatedUnion('action', [
    z.object({ action: z.literal('summary') }),
    z.object({ action: z.literal('details'), poll }),
    z.object({
      action: z.literal('issue'),
      poll,
      candidates: z.array(z.email()).min(1).max(50),
      panel: linkSchema.shape.board_members,
      automatic: z.boolean(),
    }),
    z.object({ action: z.enum(['release', 'draft', 'confirm', 'send']), poll, booking }),
  ]),
});

// The server passes an identity resolved from the current Rallly session.
// Neither a Claude bearer token nor a browser cookie authorizes this route.
export function dashboard(auth: Auth, scoped: (a: Actor) => Scheduling, secret?: string) {
  const route = express.Router();
  route.post(
    '/',
    (req, res, next) => {
      if (
        !secret ||
        secret.length < 40 ||
        req.headers.origin ||
        !timingSafeEqual(
          Buffer.from(hash(req.headers.authorization ?? '')),
          Buffer.from(hash('Bearer ' + secret)),
        )
      ) {
        res.sendStatus(403);
        return;
      }
      next();
    },
    express.json({ limit: '24kb' }),
    async (req, res) => {
      const parsed = request.safeParse(req.body);
      if (!parsed.success) {
        res.sendStatus(400);
        return;
      }
      const { actor, command: c } = parsed.data;
      if (!(await auth.active(actor))) {
        res.sendStatus(403);
        return;
      }
      const s = scoped(actor);
      if (c.action === 'summary') {
        const rows = listBookings(s).map((b) => ({
          poll: b.poll_id,
          ...('operation' in b
            ? { start: b.start, end: b.end, status: b.operation.status }
            : { status: 'waiting' }),
        }));
        res.json({ rows });
        return;
      }
      if (c.action === 'details') {
        const rows = listBookings(s, c.poll).map((b) => ({
          id: b.booking_id,
          email: b.candidate,
          expires: b.expires,
          automatic: b.automatic && auth.canSend(actor),
          ...('operation' in b
            ? {
                start: b.start,
                end: b.end,
                board: b.board_members,
                status: b.operation.status,
                manualReview: !!b.operation.result && b.operation.status === 'pending',
              }
            : { url: b.private_url, status: 'waiting' }),
        }));
        res.json({
          rows,
          shared: auth.config.baseUrl + '/interview/' + groupId(actor, c.poll),
          automatic: auth.canSend(actor),
          connected: !!auth.calendar(actor),
        });
        return;
      }
      if (c.action === 'issue') {
        const inputs = [...new Set(c.candidates.map((email) => email.toLowerCase()))].map((candidate) =>
          linkSchema.parse({ poll_id: c.poll, candidate, board_members: c.panel }),
        );
        await issueBatch(s, inputs, c.automatic);
      } else {
        const row = listBookings(s, c.poll).find((b) => b.booking_id === c.booking);
        if (!row) {
          res.sendStatus(404);
          return;
        }
        if (c.action === 'release') revoke(s, c.booking);
        else {
          if (!('operation' in row)) {
            res.sendStatus(409);
            return;
          }
          const id = row.operation.operation_id;
          if (c.action === 'draft') {
            res.json({ url: await s.calendarDraft(id) });
            return;
          }
          if (c.action === 'confirm') await s.execute(id, 'confirm-meet');
          if (c.action === 'send') await deliver(s, id);
        }
      }
      res.json({ ok: true });
    },
  );
  return route;
}
