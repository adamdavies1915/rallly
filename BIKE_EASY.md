# Bike Easy scheduling

This fork starts at Rallly v4.17.2 (`ee0603bb52855f331b50527c525eb3c9f29f7ca0`).
It enables upstream API key management on self-hosted installations. The connector uses the existing v1 API for poll creation and listing. Three extra routes under `/api/bikeeasy/polls/:pollId` provide named responses, invitation delivery and closing. These reuse the space API key middleware, rate limiting, Prisma models and Rallly mutations. There are no schema or UI component changes. Webhooks remain disabled.

See the [connector setup and rotation guide](bikeeasy-mcp/README.md). Keep credentials in Coolify runtime secrets. Build images off the VPS and deploy a specific tested revision. Preserve the upstream AGPL license and make the corresponding source available to users.

Before upgrading, check the API feature flag and upstream endpoints for parity. Retire the additional routes when equivalent functionality ships. Test authentication, space isolation, key revocation, voting and approval before sending invitations.
