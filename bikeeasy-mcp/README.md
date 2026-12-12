# Bike Easy scheduling

## Organize without Claude

1. [Create a Rallly poll](https://rallly.bikeeasy.org/new) in the Bike Easy space. Set a time zone and require participant email addresses. Use 60-minute slots for interviews.
2. [Open the organizer page](https://rallly-mcp.bikeeasy.org/organize) with the Google account linked to your membership. Select the poll. Share the board voting link, then refresh after responses arrive.
3. For interviews, enter one or more comma-separated candidate addresses and select trusted interviewers. Share the reusable link for this poll with the candidates. It matches each verified Google address to an individual invitation. Anyone without Google can use their own private link instead. For internal meetings, select a time and guests under **Internal meeting**.
4. For manual scheduling, refresh reservations to see choices. Open the review page, check guests and conflicts in Calendar, add a unique Google Meet, save and send. Return to mark the invitation sent. Close the finished poll in Rallly.

The browser workflow does not call Claude. The same organizer can optionally use the Claude tools below.

Each accepted Bike Easy member can connect Claude with their own linked Google account. Polls and named responses are shared within the space. Booking links and browser approvals belong to the individual organizer. Guests can vote with an external address. Poll data stays in Rallly and the connector uses space-scoped HTTP calls. The connector has no Postgres credentials.

## Enable the services

1. Keep `ALLOWED_EMAILS` restricted to the initial admin and enable `REGISTRATION_ENABLED` for invitation-based onboarding. With email login disabled, use **Members → Invite member → Get invite link** and share the link privately. SMTP is optional for Google sign-in. Rallly email invitations require working SMTP.
2. Sign in as the owner. Claim administration at `/control-panel`. In the intended space open **Settings → API keys**, create a dedicated key and save it only in the MCP app's `RALLLY_API_KEY` runtime secret.
3. In [Google Cloud](https://console.cloud.google.com/) configure External Google sign-in with openid and email for the connector. Under Clients create a Web application with both authorized redirect URIs.

   `https://rallly-mcp.bikeeasy.org/oauth/google/callback`

   `https://rallly.bikeeasy.org/api/auth/callback/google`

   Set the Google client credentials in Coolify for both services. Use a Meet-enabled Google calendar for scheduling.

## Optional Workspace calendar

Keep the External sign-in client unchanged. Set up a separate Internal OAuth web application in the Bike Easy organization, enable Google Calendar API, and register `https://rallly-mcp.bikeeasy.org/oauth/internal/callback`. Request openid, email, calendar.events.owned and calendar.freebusy. Store the web client in Coolify runtime secrets `INTERNAL_GOOGLE_CLIENT_ID` and `INTERNAL_GOOGLE_CLIENT_SECRET`. Redeploy, then connect in **Organize** as a Bike Easy Workspace member. External organizers continue to use Calendar drafts. Guests can have any email domain.

Real Calendar writes are disabled by default. After explicit approval, set `INTERNAL_CALENDAR_SEND=true` and redeploy. For new candidate invitations the organizer can opt into automatic scheduling. Existing invitations keep their original mode. Availability uses poll votes and the connected organizer’s primary calendar. Each reservation creates an event without guests first. Guests are added only after Meet is ready. If a write is uncertain, inspect the organizer’s Calendar for a partially created event before taking any action. Automatic delivery can also be requested from the review page for a pending meeting. Choosing one method avoids duplicate invitations.

## Connect your Claude account

1. Sign in at [Rallly](https://rallly.bikeeasy.org) with the exact Google account invited to Bike Easy. Accept the space invitation. A pending invite alone cannot authorize Claude.
2. In Claude open **Settings → Connectors → Add custom connector** or **Customize → Connectors → + Add**. Enter **Bike Easy** and `https://rallly-mcp.bikeeasy.org/mcp`. Leave OAuth client credentials blank. Choose **Connect** and select the same Google account. The connector uses Google for identity only.
3. Ask Claude to list polls. Approve sends in the browser with the same account. Reconnect when Google consent expires. Connections made before the multi-user upgrade require reconnection.

The connector accepts only the Claude callback and verifies current Rallly space membership against the Google account ID and email. Removing a member blocks their Claude requests, approvals and candidate links. Shared polls remain in the space. Legacy static client credentials stay in Coolify.

## Schedule

Ask Claude to create a poll for one week with 60-minute slots in America/Chicago. Supply ISO timestamps with offsets. Review the invitation link and recipients in a browser before sending. Read named votes with `get_poll_results`. For each interview use `pick_final_slot` with one candidate and two distinct board members who voted yes. For internal meetings omit the interview field. Leave the poll open until all interviews are booked, then use `close_poll`.

Open the private review link and choose **Open in Google Calendar**. Each click starts a fresh draft. Check conflicts, organizer and guests. In Calendar → Settings → Event settings, enable automatic Google Meet conferencing if available. Check for a unique Meet link before every send. If missing, select **Add Google Meet video conferencing**. Save, send to guests, then return and mark the invitation sent. This is a manual record. The connector cannot verify delivery or conference creation. Close polls separately.

## Rotation and operations

Create a second Rallly key, replace `RALLLY_API_KEY`, redeploy MCP, verify `list_polls`, then revoke the old key. Never paste secrets into chat. Use one replica and a persistent volume at `/data` for `STATE_PATH=/data/auth.db`. Keep the 32-byte base64 `STATE_ENCRYPTION_KEY` stable. Losing the key or volume requires reauthorization and loses operation history. Configure `BASE_URL`, `RALLLY_URL` and the legacy `MCP_CLIENT_ID` and `MCP_CLIENT_SECRET` as runtime values. Use Node 24, `npm ci`, `npm run build` and `npm test` for local checks. Tests use mock delivery.

[Claude setup](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) · [Mailjet](https://documentation.mailjet.com/hc/en-us/articles/37251169295003--Quick-Start-with-Mailjet) · [Google OAuth](https://developers.google.com/workspace/guides/create-credentials) · [Rallly configuration](https://support.rallly.co/self-hosting/configuration)

## Candidate self-scheduling

1. Create an open, timed Rallly poll with one-hour slots for the week. Only board members vote. Collect their email addresses and ask them to mark definite availability **Yes**.
2. Ask Claude to use `create_booking_link` for each candidate. Supply the poll ID, candidate address and full list of eligible board addresses. Use the same list for the week. The default link lifetime is seven days. Repeating the request returns the existing record. Revoke it first to change details.
3. Privately share each complete link, including the part after the #. Anyone with it can reserve on that candidate's behalf. The page shows times in the viewer's timezone. No sign-in or candidate vote is required. No email is sent by creating a link or reserving a slot.
4. Ask Claude to run `list_bookings` for the poll and show your review links. Review each reservation before sending Calendar invitations. Check again for new reservations manually. Keep the poll open until all invitations are sent.
5. Use `revoke_booking` to invalidate an unused link or release a pending reservation. Tell the candidate separately. A failed pre-send check can also be released. If delivery was attempted, verify Calendar directly before taking any further action.

Only unambiguous responses from roster addresses are counted. The connector requires two definite votes and favors fewer assigned interviews in this poll. Manual drafts require an organizer conflict check. One reservation blocks overlaps across the organizer's interview polls. The candidate link is private, not proof of identity. Check the organizer’s availability manually. Pending holds persist through the interview unless released. Use a single persistent instance. No automatic reminders or cancellation emails.

## Booking page UI

The candidate page imports Rallly’s React components and Tailwind theme from the adjacent `packages/ui` and `packages/tailwind-config` directories. Run `npm ci && npm run build && npm test` in `bikeeasy-mcp` before starting the server. Rebuild after changing shared styles or components. For Docker use the repository root as context so the shared packages are available.

```sh
docker build -f bikeeasy-mcp/Dockerfile --build-arg SOURCE_REVISION="$(git rev-parse HEAD)" -t bikeeasy-mcp .
```

The page follows the browser color scheme. Inter is served locally with its license at `/inter-license.txt`. The source link points to the build revision in the public fork.
