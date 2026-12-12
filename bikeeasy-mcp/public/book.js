const token = location.hash.slice(1);
const heading = document.getElementById('heading');
const content = document.getElementById('content');
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Chicago';
const day = new Intl.DateTimeFormat('en-US', {
  timeZone: timezone,
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
});
const time = new Intl.DateTimeFormat('en-US', {
  timeZone: timezone,
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short',
});
const range = (s) => time.formatRange(new Date(s.start), new Date(s.end));
function show(text) {
  heading.textContent = text;
  content.replaceChildren();
  heading.focus();
}
function add(tag, text, parent = content) {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
}
function button(parent, text, action) {
  const el = add('button', text, parent);
  el.type = 'button';
  el.onclick = action;
  return el;
}
function confirmTime(slot) {
  show('Reserve this time?');
  add('h2', day.format(new Date(slot.start)));
  add('p', range(slot));
  add(
    'p',
    'We’ll hold this hour for you. The organizer will review your selection before sending a calendar invitation with Google Meet details.',
  );
  const row = add('div', '');
  row.className = 'row';
  button(row, 'Reserve this time', () => load(slot.selection)).className = 'primary';
  button(row, 'Back to times', () => load());
}
function unavailable() {
  show('Invitation unavailable');
  add('p', 'Open the full private link you received or ask the organizer for a new one.');
}
async function load(selection, changed = false) {
  if (!/^[\w-]{43}$/.test(token)) return unavailable();
  show(selection ? 'Reserving your time…' : 'Checking times…');
  try {
    const response = await fetch('/book', {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, selection }),
    });
    if (response.status === 404) return unavailable();
    if (!response.ok) throw Error();
    const data = await response.json();
    if (data.status === 'unavailable') return load(undefined, true);
    document.getElementById('title').textContent = data.title;
    if (data.status) {
      show(
        data.status === 'confirmed'
          ? 'Interview confirmed'
          : data.status === 'review'
            ? 'Organizer review needed'
            : 'Time reserved',
      );
      add('h2', day.format(new Date(data.start)));
      add('p', range(data));
      add(
        'p',
        data.status === 'confirmed'
          ? 'Check your email for your Google Calendar invitation.'
          : data.status === 'review'
            ? 'Please contact your organizer to confirm the details.'
            : 'Your selection is saved. Look for a calendar invitation after the organizer confirms.',
      );
      return;
    }
    show(data.slots.length ? 'Choose a time' : 'No times available');
    if (changed) add('p', 'That time is no longer available. We refreshed the list for you.');
    if (!data.slots.length) {
      add('p', 'Please check back later or ask your organizer about other dates.');
      button(content, 'Check again', () => load());
      return;
    }
    add('p', '60 minutes · Google Meet');
    add('div', 'Times shown in ' + timezone.replaceAll('_', ' ')).id = 'zone';
    let previous, row;
    for (const slot of data.slots) {
      const date = day.format(new Date(slot.start));
      if (date !== previous) {
        add('h2', date);
        previous = date;
        row = add('div', '');
        row.className = 'row';
      }
      button(row, range(slot), () => confirmTime(slot));
    }
  } catch {
    show('Unable to check your interview');
    add('p', 'Check your connection and try again. If you already chose a time, we’ll check its status.');
    button(content, 'Check again', () => load());
  }
}
window.addEventListener('hashchange', () => location.reload());
load();
