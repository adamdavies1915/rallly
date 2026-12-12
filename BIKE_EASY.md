# Bike Easy scheduling

This fork starts at Rallly v4.17.2 (`ee0603bb52855f331b50527c525eb3c9f29f7ca0`).
It enables upstream API key management on self-hosted installations. The connector uses the existing v1 API for poll creation and listing. Three extra routes under `/api/bikeeasy/polls/:pollId` provide named responses, invitation delivery and closing. These reuse the space API key middleware, rate limiting, Prisma models and Rallly mutations. There are no schema or UI component changes. Webhooks remain disabled.

See the [connector setup and rotation guide](bikeeasy-mcp/README.md). Keep credentials in Coolify runtime secrets. Build images off the VPS and deploy a specific tested revision. Preserve the upstream AGPL license and make the corresponding source available to users.

Before upgrading, check the API feature flag and upstream endpoints for parity. Retire the additional routes when equivalent functionality ships. Test authentication, space isolation, key revocation, voting and approval before sending invitations.

## External board accounts

Use **Members → Invite member** in the initial administrator's space. Use the person's exact sign-in address, including addresses outside the organization. The Member role is sufficient for organizing polls and events. Admins can also manage invitations and space settings. Members of a self-hosted space share poll access. Use a separate space for confidential polls.

When email login is off, **Get invite link** creates a pending invitation without sending mail. Copy the link privately. To retrieve a pending link, submit the same email and role again. The recipient signs in with the matching verified address, then accepts the invitation. Reopen the link after onboarding if needed. Cancel unused invites under pending invitations.

The sign-in allowlist is extended only for pending invitations or verified memberships in spaces owned by the verified INITIAL_ADMIN_EMAIL account. This requires registration to be enabled. Removing access prevents future sign-ins through that membership. It does not immediately revoke all browser sessions. Space access is checked separately. Guest voting stays available. Each accepted member can connect Claude using their own linked Google account. The connector checks membership through POST /api/bikeeasy/member before granting access.

An Internal Google OAuth audience cannot authenticate outside accounts. Use an External Google web client for Rallly sign-in or configure transactional mail and enable email login for addresses without Google accounts. Keep the Google client secret in Coolify. The community build defaults to 100 seats per space, preserves installed license settings and does not activate white labeling.

## Dashboard interviews

The Bike Easy space uses **Interviews → New interview week** to collect board availability through Rallly's poll editor. Existing zoned polls with one-hour options also appear. Share the voting link with the board and use the Interviews tab to select the panel roster. Create candidate links and share them privately. No invitations are sent when links are created.

The Interviews page reuses reservations in the scheduling service. Upcoming confirmed bookings appear privately in the organizer's Events view. They do not create a second public RSVP event. Finalizing a poll still schedules exactly one event, so leave interview weeks open until all reservations are handled. Calendar changes outside Rallly are not synchronized.

Set BIKEEASY_INTERVIEW_SPACE_ID on Rallly and the same independently generated INTERVIEW_DASHBOARD_SECRET (at least 40 random characters) as a runtime-only secret on both apps. Roll out the scheduling service before the dashboard. All dashboard operations derive the user from the Rallly session and the service rechecks the Google identity and membership. Calendar sending remains behind the separate opt-in described in the connector README.

## Google Meet for ordinary polls

Set `CONFERENCING_PROVIDERS=google-meet` on the web app. This fork supports a separate Internal Google Workspace client through runtime secrets `GOOGLE_MEET_CLIENT_ID` and `GOOGLE_MEET_CLIENT_SECRET` together with `GOOGLE_MEET_DOMAIN=bikeeasy.org`. Configure all three together. Leaving all three unset restores upstream shared Google credentials. Keep external Google login separate. When rotating a shared Internal client secret, update both the web and interview services in Coolify.

Enable the Google Meet REST API and register `https://rallly.bikeeasy.org/api/integrations/callback/google-meet` on the Internal client alongside the interview callback. Allow `meetings.space.created`, `userinfo.email` and `userinfo.profile`. Connect the same verified Workspace account in Settings → Conferencing and select Meet on the poll. Rallly creates the link at scheduling time. Other organizers can paste a link. This does not enable SMTP or change the interview booking flow.
