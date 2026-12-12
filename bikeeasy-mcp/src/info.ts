// Static pages only. Never include request data, tokens or poll content here.
const contact = '<a href="mailto:adam@bikeeasy.org">adam@bikeeasy.org</a>';
const pages = [
  [
    '/',
    'Bike Easy Scheduling',
    `
    <p>Bike Easy uses this service to schedule board interviews and internal meetings. Organizers propose times in Rallly, participants mark their availability, and candidates can reserve a time with two available interviewers.</p>
    <h2>Taking part</h2>
    <p>Open the link your organizer sent you. Shared interview links use Google to match your invited email. If you do not have Google, ask for an individual link. You can respond without connecting Claude or granting access to your calendar.</p>
    <h2>Organizing a meeting</h2>
    <p><a href="https://rallly.bikeeasy.org/">Sign in to Rallly</a> with your invited Google account and accept your Bike Easy membership. <a href="/organize">Open the organizer page</a> to manage interviews or prepare meetings in your browser. Claude is optional. To use Claude, add <code>https://rallly-mcp.bikeeasy.org/mcp</code> as a custom connector and connect the same account.</p>
    <p>Google sign-in verifies your identity. The connector uses poll responses and booking holds to suggest times. Organizers can send invitations manually in Google Calendar. Bike Easy Workspace organizers can optionally connect Calendar and enable automatic Google Meet invitations. Claude can receive poll responses, booking details and private review links. Read the <a href="/privacy">privacy policy</a> before connecting.</p>
    <p>Need help? Contact ${contact}.</p>`,
  ],
  [
    '/privacy',
    'Privacy policy',
    `
    <p>Bike Easy operates Bike Easy Scheduling for meetings and interviews. This policy covers our Rallly site, booking pages and Claude connector.</p>
    <h2>Information we use</h2>
    <p>Google sign-in provides an account identifier, verified email and profile details such as your name and photo. We use these to identify you and check membership. Rallly stores accounts, polls, participant names, contact details and availability responses in our hosted database. Members of the same space can access shared polls and named responses.</p>
    <p>Standard sign-in uses Google for identity only. Shared interview links match your verified email to a candidate invitation without granting organizer access. Opening a draft shares the event title, times, time zone, organizer and guest addresses with Google through a Calendar URL that may remain in your browser history. Keep it private. You control Meet and invitation delivery in Google Calendar. The connector records your manual confirmation.</p>
    <p>Bike Easy staff may separately authorize our internal Workspace application to check primary calendar availability and manage events on calendars they own. We use the primary calendar for scheduling. When authorized, we check busy times, create an event with a Google Meet link and invite selected guests through Google Calendar. A candidate reservation can trigger this when the organizer enables automatic invitations. We store the encrypted connection credential for up to one year. Disconnect on the organizer page to remove it.</p>
    <h2>Who receives information</h2>
    <p>Claude receives the results of tools you use. These may include participant details, votes, available times, private booking links, review links, meeting links and confirmation status. Google and Anthropic process data under their respective policies. Guests receive invitation details and may see other guests. Anyone holding a private booking link may view offered times and reserve a slot. Our hosting and email providers process data needed to run the service and deliver messages.</p>
    <h2>Storage and control</h2>
    <p>The connector encrypts stored authorization credentials and scheduling records. Unreserved links expire within 30 days. Reservations and approval records can remain for up to a year after an update. Rallly records are stored separately and can remain until deleted.</p>
    <p>You can <a href="https://myaccount.google.com/connections">revoke Google access</a> and disconnect Claude. This does not erase earlier polls, chats, calendar entries or invitations. Contact ${contact} for access, correction or deletion requests, including deletion of stored credentials. Copies may remain in backups until they expire.</p>`,
  ],
  [
    '/terms',
    'Terms of service',
    `
    <p>Use Bike Easy Scheduling for authorized Bike Easy meetings and interviews. Respond for yourself and use only accounts you are authorized to access.</p>
    <h2>Protect participants</h2>
    <p>Keep invitations, booking links, participant details and meeting links private. Share them only with intended recipients. Use contact information only for the scheduling purpose for which it was provided.</p>
    <h2>Review invitations</h2>
    <p>Organizers are responsible for checking dates, time zones, attendees and links before approving invitations. Calendar visibility varies. Confirm arrangements with the organizer if an invitation is missing or a time changes.</p>
    <p>Bike Easy may restrict access to protect participants or when membership ends. Contact ${contact} for help or to report misuse.</p>`,
  ],
] as const;

export const infoPages = pages.map(([path, title, body]) => ({
  path,
  html: `<!doctype html><html lang="en"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} | Bike Easy</title><link rel="stylesheet" href="/info.css"></head>
  <body><header><a href="/">Bike Easy Scheduling</a></header>
  <main><h1>${title}</h1>${body}</main>
  <footer><a href="/">Home</a> · <a href="/privacy">Privacy policy</a> · <a href="/terms">Terms of service</a></footer></body></html>`,
}));

export const infoCss = `
body {margin: auto; max-width: 42rem; padding: 1.4rem; font: 1.1rem/1.65 system-ui,sans-serif; color: #182432; overflow-wrap:anywhere}
header, footer {padding: 1rem 0; font-size: 1rem}
header {border-bottom: 1px solid #dbe4ea; font-weight: 650}
footer {border-top: 1px solid #dbe4ea; margin-top: 3rem}
a {color: #005d68; text-underline-offset: .18em}
h1,h2 {line-height: 1.2; letter-spacing: -.025em}
button {background:#005d68;color:white;padding:.8rem 1.25rem;border:none;border-radius:.5rem;font:inherit;cursor:pointer}
.organize article, .organize details {padding:1rem 0;border-top:1px solid #dbe4ea}
.organize label {display:block;margin:.65rem 0}
.organize input:not([type=checkbox]) {display:block;box-sizing:border-box;width:100%;padding:.7rem;border:1px solid #8ea3ad;border-radius:.4rem;font:inherit}
.organize input[readonly]{user-select:all;background:#f4f8f9}
.organize fieldset {border:1px solid #dbe4ea;border-radius:.5rem}
.organize summary {cursor:pointer;color:#005d68}
.organize form {margin:1rem 0}
li {margin-bottom:.6rem}
h2 {margin-top: 2rem; font-size: 1.3rem}
`;
