# Bike Easy interview scheduling

This fork starts at Rallly v4.17.2 (`ee0603bb52855f331b50527c525eb3c9f29f7ca0`).
It enables the existing `api` capability for self-hosting. API keys remain
space-scoped and managed by the space owner. Existing authentication, revoked-key
checks, tenant isolation and rate limits are retained. Webhooks stay disabled.

Deployment target: Coolify VPS; public app `https://rallly.bikeeasy.org`.
Organizer and intended Google Calendar/Meet host: `adam@bikeeasy.org`.
Use a separate Bike Easy Mailjet account, never the operator's personal account.
Keep all credentials in Coolify runtime secrets. Do not commit `.env` files.

## Current scope

The upstream stable API supports creating/listing polls and reading participants
and results. Invitation, closing and scheduling endpoints from newer upstream
development are not included in this release. The MCP implementation must not
claim these work until implemented and tested. No direct database writes have
been added by this fork.

Multiple interviews within a week need separate assignments/events. Finalizing
one weekly poll as a single event is not a substitute for scheduling each
candidate with two board members. Responses are availability; assignments must
not overwrite responses.

## API keys

After signing in as the space owner, open Settings > API keys. Create a dedicated
key for the MCP resource and save it as a Coolify secret. To rotate: create a new
key, replace the connector's secret, redeploy and verify a read, then revoke the
old key. Never print keys in logs or tool results.

## Deployment gates

- DNS for the app and protected MCP hostname must resolve to the VPS.
- Use a standalone Coolify Postgres resource with persistent storage and backups.
- Supply the documented SMTP variables from the Bike Easy Mailjet account.
- Google Calendar/Meet requires OAuth authorization as the organizer; an existing
  connection in ChatGPT is not transferable to this service or Claude.
- Before sending any real email or calendar invitation, obtain explicit approval
  for its recipients and content. Test with an isolated mail catcher first.
- Build images off the VPS: its initial check showed 7.9 GB available disk,
  roughly 2.3 GiB available RAM and no swap. Recheck before pulling images.

## Upstream maintenance

Pin the deployed image by digest. Before upgrading, review the API contract and
run authentication, cross-space isolation, key revocation and poll-result tests.
Retain the upstream AGPL license and make this modified source available to users.

References: https://support.rallly.co/self-hosting/configuration and
https://support.rallly.co/self-hosting/conferencing.
