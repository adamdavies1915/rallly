# Bike Easy scheduling for Claude

One organizer uses Claude. Guests can vote with an external address. Poll data stays in Rallly and the connector uses space-scoped HTTP calls. The connector has no Postgres credentials.

## Enable the services

1. Use a dedicated Bike Easy Mailjet account. Verify the sender and authenticate the domain. In Coolify's Rallly runtime secrets set `SMTP_USER` to the Mailjet API key and `SMTP_PWD` to the secret key. After approval to enable mail, set `SMTP_HOST=in-v3.mailjet.com`, `SMTP_PORT=587`, `SMTP_SECURE=false`, and `REGISTRATION_ENABLED=true`. Keep `ALLOWED_EMAILS` restricted to approved organizers, separated by commas. Redeploy. Signing in can send real email.
2. Sign in as the owner. Claim administration at `/control-panel`. In the intended space open **Settings → API keys**, create a dedicated key and save it only in the MCP app's `RALLLY_API_KEY` runtime secret.
3. In [Google Cloud](https://console.cloud.google.com/) create a Bike Easy project, enable Google Calendar API, and configure Google Auth Platform branding and audience. For the connector, use Internal if available to the organizer. Under Data Access allow openid, email, calendar.events and calendar.freebusy. Under Clients create a Web application with this exact authorized redirect URI.

   `https://rallly-mcp.bikeeasy.org/oauth/google/callback`

   Set the MCP app's `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in Coolify. Redeploy. The organizer needs a Meet-enabled Google calendar. Outside board members can attend without authorizing this app. For separate board calendar connections use an External Google client in Rallly, with approved test users during testing. Check Workspace policy and verification before public release. The connector never uses board members' tokens.
4. In Claude open **Settings → Connectors → Add custom connector** (or **Customize → Connectors → + Add**). Enter **Bike Easy** and `https://rallly-mcp.bikeeasy.org/mcp`. Choose **Use your own OAuth client**. Copy `MCP_CLIENT_ID` and `MCP_CLIENT_SECRET` from Coolify directly into Claude. Sign in with the configured organizer account. The connector allows only the Claude callback and verifies that Google identity. Claude does not supply a personal account identifier to this service. Keep these credentials private.

## Schedule

Ask Claude to create a poll for one week with 60-minute slots in America/Chicago. Supply ISO timestamps with offsets. Review the invitation link and recipients in a browser before sending. Read named votes with `get_poll_results`. For each interview use `pick_final_slot` with one candidate and two distinct board members who voted yes. For internal meetings omit the interview field. Leave the poll open until all interviews are booked, then use `close_poll`.

Approving an event sends Google Calendar invitations and requests a unique Meet. Guest calendar visibility depends on their settings. Busy checks cover calendars the organizer can see. Check `operation_status` and Calendar before retrying a failed or pending invitation. Google events are tracked separately from Rallly’s native finalization.

## Rotation and operations

Create a second Rallly key, replace `RALLLY_API_KEY`, redeploy MCP, verify `list_polls`, then revoke the old key. Never paste secrets into chat. Use one replica and a persistent volume at `/data` for `STATE_PATH=/data/auth.db`. Keep the 32-byte base64 `STATE_ENCRYPTION_KEY` stable. Losing the key or volume requires reauthorization and loses operation history. Configure `BASE_URL`, `RALLLY_URL` and `ORGANIZER` as runtime values. Use Node 24, `npm ci`, `npm run build` and `npm test` for local checks. Tests use mock delivery.

[Claude setup](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) · [Mailjet](https://documentation.mailjet.com/hc/en-us/articles/37251169295003--Quick-Start-with-Mailjet) · [Google OAuth](https://developers.google.com/workspace/guides/create-credentials) · [Rallly configuration](https://support.rallly.co/self-hosting/configuration)

## Candidate self-scheduling

1. Create an open, timed Rallly poll with one-hour slots for the week. Only board members vote. Collect their email addresses and ask them to mark definite availability **Yes**.
2. Ask Claude to use `create_booking_link` for each candidate. Supply the poll ID, candidate address and full list of eligible board addresses. Use the same list for the week. The default link lifetime is seven days. Repeating the request returns the existing record. Revoke it first to change details.
3. Privately share each complete link, including the part after the #. Anyone with it can reserve on that candidate's behalf. The page shows times in the viewer's timezone. No sign-in or candidate vote is required. No email is sent by creating a link or reserving a slot.
4. Ask Claude to run `list_bookings` for the poll and show your review links. Review each reservation before sending Calendar invitations. Check again for new reservations manually. Keep the poll open until all invitations are sent.
5. Use `revoke_booking` to invalidate an unused link or release a pending reservation. Tell the candidate separately. A failed pre-send check can also be released. If delivery was attempted, verify Calendar directly before taking any further action.

Only unambiguous responses from roster addresses are counted. The connector requires two definite votes, excludes visible calendar conflicts and favors fewer assigned interviews in this poll. Private calendars it cannot read depend on poll responses. One reservation blocks overlaps across the organizer's interview polls. The candidate link is private, not proof of identity. The organizer's own calendar must be free even when the organizer is not on the panel. Pending holds persist through the interview unless released. Use a single persistent instance. No automatic reminders or cancellation emails.

## Booking page UI

The candidate page imports Rallly’s React components and Tailwind theme from the adjacent `packages/ui` and `packages/tailwind-config` directories. Run `npm ci && npm run build && npm test` in `bikeeasy-mcp` before starting the server. Rebuild after changing shared styles or components. For Docker use the repository root as context so the shared packages are available.

```sh
docker build -f bikeeasy-mcp/Dockerfile --build-arg SOURCE_REVISION="$(git rev-parse HEAD)" -t bikeeasy-mcp .
```

The page follows the browser color scheme. Inter is served locally with its license at `/inter-license.txt`. The source link points to the build revision in the public fork.
