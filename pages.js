// Full-width pages inside the library: reading history, and Sync and downloads (drawn by sync.js).
const lib = window.lib, api = window.api;
const $ = (s) => document.querySelector(s);
const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.flat(Infinity).filter((k) => k || k === 0)); return n; };
const PAGES = { history: '#historyPage', sync: '#syncPanel', highlights: '#highlightsPage', cards: '#cardsPage' };
let current = '';

const view = h('div', { id: 'historyPage', className: 'page', hidden: true });
$('#library main').append(view);
const button = h('button', { className: 'navbtn', id: 'historyBtn' },
  h('span', { className: 'ic', innerHTML: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 109-9 9 9 0 00-7 3.4M4 3v4h4M12 8v4.5l3 2"/></svg>' }),
  h('span', { className: 'label', textContent: 'History' }));
button.title = 'Reading history';
$('#statsBtn').before(button);

function set(name) {
  current = name;
  if (name) $('#library').dataset.page = name; else delete $('#library').dataset.page;
  for (const [key, selector] of Object.entries(PAGES)) { const n = $(selector); if (n) n.hidden = key !== name; }
  button.classList.toggle('on', name === 'history');
  $('#syncBtn')?.classList.toggle('on', name === 'sync');
  $('#highlightsBtn')?.classList.toggle('on', name === 'highlights');
  $('#cardsBtn')?.classList.toggle('on', name === 'cards');
  title();
  if (name === 'sync') dispatchEvent(new Event('transfers-open'));
}
// The top bar names the page, as on every other screen.
const TITLES = { history: ['Reading history', ''], sync: ['Transfers', ''], highlights: ['Highlights', ''], cards: ['Cards', ''] };
function title() {
  if (!TITLES[current]) return;
  if (current === 'highlights') { $('#viewTitle').textContent = 'Highlights'; return; } // its page writes the count
  if (current === 'cards') { $('#viewTitle').textContent = 'Cards'; return; } // its page writes the count
  if (current === 'sync') { $('#viewTitle').textContent = 'Transfers'; return; } // its page writes the count
  [$('#viewTitle').textContent, $('#viewSub').textContent] = TITLES[current];
  if (current === 'history') $('#viewSub').textContent = historyCount;
}
let historyCount = '';
// The History buttons live in the top bar, where other screens keep theirs. Phones keep them on the page.
const actions = h('div', { id: 'histActions' });
$('#library main > header').append(actions);
document.addEventListener('rendered', title);
// Every other sidebar destination already calls hideLogs, so leaving a page hooks in there.
const hide = window.hideLogs;
window.hideLogs = () => { hide(); set(''); };
$('#open-logs').addEventListener('click', () => set(''));
function show(name) {
  window.hideLogs();
  lib.render();
  set(name);
  $('#library').classList.remove('nav-open');
  $('#library main').scrollTop = 0;
  if (name === 'history') { draw(); api.pull(3000); }
  if (name === 'highlights') dispatchEvent(new Event('highlights-open'));
}
button.onclick = () => show('history');
// H and the clock buttons: from a book, save the place and open History; on History, close it.
function toggle() {
  if (!$('#reader').hidden) { track(); lib.back(); return show('history'); }
  if (current !== 'history') return show('history');
  window.hideLogs();
  lib.render();
}

const ago = (at) => {
  const m = Math.round((Date.now() - at) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};
const percent = (b, page = b.page) => (b.pages ? Math.round((page / b.pages) * 100) : 0);
const where = (b, page = b.page) => (b.pages ? `Page ${page} of ${b.pages} · ${percent(b, page)}%` : `Page ${page}`);
const cover = (b) => {
  const n = h('span', { className: 'hcover', textContent: b.title.slice(0, 1).toUpperCase() });
  api.getCover(b.id).then((url) => { if (url) { n.style.backgroundImage = `url("${url}")`; n.textContent = ''; } });
  return n;
};
const bar = (b, page) => { const i = h('i'); i.style.width = `${percent(b, page)}%`; return h('span', { className: 'hbarline' }, i); };

/* ---------- this device: a name, and where it last was in each book ---------- */
const deviceId = window.device.id;
const deviceName = () => window.device.name;
const KEY = `_dev:${deviceId}`;
const MAX_LOG = 200;
// Each device only ever writes its own record, so devices never overwrite each other.
function save(changes) {
  if (!lib.state.files.length) return; // the saved library is not loaded yet
  const old = lib.state.meta.books[KEY] || { log: [] };
  lib.state.meta.books[KEY] = { ...old, name: deviceName(), kind: window.device.kind, user: window.device.user, ...changes(old), updatedAt: Date.now() };
  api.saveMeta(lib.state.meta);
}
let here = '';
function track() {
  const id = lib.current?.(), file = id && lib.state.files.find((f) => f.id === id);
  if (!file || $('#reader').hidden || document.hidden) { if (!id) here = ''; return; }
  const page = lib.book(file).page, at = Date.now();
  if (here === `${id}|${page}` || !lib.state.files.length) return;
  here = `${id}|${page}`;
  // One row per sitting: page turns move it along; another book or a 30 minute break starts a new one. Rows are [time, book, page].
  save((old) => {
    const [latest, ...older] = old.log || [];
    const same = latest && latest[1] === id && at - latest[0] < 30 * 60000;
    return { log: [[at, id, page], ...(same ? older : old.log || [])].slice(0, MAX_LOG) };
  });
}
setInterval(track, 3000);
$('#back').addEventListener('click', track, { capture: true });
addEventListener('sync-state', (e) => {
  const synced = lib.state.meta.books[KEY]?.synced || 0;
  if (e.detail === 'saved' && Date.now() - synced > 10 * 60000) save(() => ({ synced: Date.now() }));
});
const field = $('#deviceName');
function showName() {
  field.value = window.device.custom;
  field.placeholder = window.device.auto;
  $('#deviceAuto').textContent = `Detected: ${window.device.auto} · ${window.device.kind}${window.device.user ? ` · user ${window.device.user}` : ''}. Leave empty to use the detected name.`;
}
// Keeps the synced record of this device in step, so other devices show the right name.
function publish() {
  const record = lib.state.meta.books[KEY];
  if (record?.name !== deviceName() || record?.kind !== window.device.kind || (record?.user || '') !== window.device.user) save(() => ({}));
}
addEventListener('device-name', () => { showName(); publish(); draw(); });
document.addEventListener('rendered', publish);
showName();
field.onchange = () => window.device.rename(field.value);
field.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); field.blur(); } };

/* ---------- history: find where you left off ---------- */
const stamp = (at) => `${new Date(at).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · ${ago(at)}`;
let picked = '';
const opened = new Set(); // sections left open survive a redraw
const fold = (key, title, ...kids) => h('details', { className: 'fold', open: opened.has(key), ontoggle: (e) => opened[e.target.open ? 'add' : 'delete'](key) },
  h('summary', { textContent: title }), kids);

function draw() {
  if (current !== 'history') return;
  const byId = new Map(lib.state.files.map((f) => [f.id, { id: f.id, ...lib.book(f) }]));
  const devices = Object.entries(lib.state.meta.books).filter(([k]) => k.startsWith('_dev:'))
    .map(([k, r]) => ({ id: k.slice(5), ...r, log: (r.log || []).filter((row) => byId.has(row[1])) }));
  if (!devices.some((d) => d.id === deviceId)) devices.push({ id: deviceId, name: deviceName(), kind: window.device.kind, log: [] });
  devices.sort((a, b) => (b.log[0]?.[0] || 0) - (a.log[0]?.[0] || 0));
  const rows = devices.flatMap((d) => d.log.map(([at, id, page]) => ({ at, id, page, device: d })));
  // Books read before device names were recorded still show their last place.
  for (const b of byId.values()) if (b.lastOpened && !rows.some((r) => r.id === b.id)) rows.push({ at: b.lastOpened, id: b.id, page: b.page, device: null });
  rows.sort((a, b) => b.at - a.at);
  const who = (d) => (d ? `${d.name}${d.id === deviceId ? ' (this device)' : ''}` : 'Device not recorded');
  const resume = (r, label = 'Resume') => h('button', { className: 'primary', textContent: label, onclick: () => lib.open(r.id, r.page) });
  const last = rows[0];
  // The newest place in each other book, leaving out finished ones.
  const places = [...new Map([...rows].reverse().map((r) => [r.id, r])).values()]
    .filter((r) => byId.get(r.id).status !== 'done').sort((a, b) => b.at - a.at);
  const others = places.filter((r) => r.id !== last?.id).slice(0, 5);
  const clockTime = (at) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const shown = rows.filter((r) => !picked || r.device?.id === picked);
  const days = new Map();
  shown.forEach((r) => { const d = new Date(r.at).toDateString(); days.set(d, [...(days.get(d) || []), r]); });
  const dayName = (d) => (d === new Date().toDateString() ? 'Today' : d === new Date(Date.now() - 864e5).toDateString() ? 'Yesterday' : new Date(d).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }));
  const chip = (id, label) => h('button', { textContent: label, className: picked === id ? 'on' : '', onclick: () => { picked = id; draw(); } });
  const clear = async () => {
    if (!await window.sure('Clear the reading history of every device? Your place in each book is kept.')) return;
    for (const [k, r] of Object.entries(lib.state.meta.books)) if (k.startsWith('_dev:')) lib.state.meta.books[k] = { ...r, log: [], updatedAt: Date.now() };
    api.saveMeta(lib.state.meta);
    draw();
  };

  const tools = () => [
    h('button', { textContent: 'Clear history', onclick: clear }),
    h('button', { className: 'pclear', textContent: 'Save for offline', title: 'Keep every book in progress on this device', onclick: () => window.shelf.downloadMany(places.map((p) => p.id)) })];
  actions.replaceChildren(...tools());
  historyCount = places.length ? `${places.length} in progress` : '';
  title();

  view.replaceChildren(...[
    h('div', { className: 'phead' }, h('h2', { textContent: 'Reading history' }), h('p', { textContent: 'Where you stopped, when, and on which device.' }), ...tools()),
    last ? (() => {
      const b = byId.get(last.id);
      return h('div', { className: 'pcard left-off' }, cover(b),
        h('span', { className: 'what' }, h('em', { textContent: 'You left off here' }), h('strong', { textContent: b.title }),
          h('span', { className: 'spot', textContent: where(b, last.page) }), bar(b, last.page), h('small', { textContent: `${who(last.device)} · ${stamp(last.at)}` })),
        resume(last, `Resume at page ${last.page}`));
    })() : h('p', { className: 'pcard empty', textContent: 'Books you open show up here.' }),
    others.length ? [h('h3', { textContent: 'Your other places' }),
      h('div', { className: 'places' }, others.map((r) => {
        const b = byId.get(r.id);
        return h('button', { className: 'pcard place', onclick: () => lib.open(r.id, r.page) }, cover(b),
          h('span', { className: 'what' }, h('strong', { textContent: b.title }), h('span', { textContent: where(b, r.page) }), bar(b, r.page),
            h('small', { textContent: who(r.device) }), h('small', { textContent: stamp(r.at) })));
      }))] : null,
    fold('when', 'When you read',
          devices.length > 1 ? h('div', { className: 'ranges' }, chip('', 'All devices'), devices.map((d) => chip(d.id, d.name))) : null,
        days.size ? [...days].map(([d, list]) => h('div', { className: 'pcard list' }, h('h4', { textContent: dayName(d) }), list.map((r) => {
          const b = byId.get(r.id);
          return h('button', { className: 'ev', onclick: () => lib.open(r.id, r.page) },
            h('time', { textContent: clockTime(r.at) }), cover(b),
            h('span', { className: 'what' }, h('strong', { textContent: b.title }), h('small', { textContent: where(b, r.page) })),
            h('span', { className: 'dev', textContent: who(r.device) }), h('span', { className: 'go', textContent: 'Open ›' }));
        }))) : h('p', { className: 'pcard empty', textContent: picked ? 'Nothing from this device yet.' : 'Nothing read yet.' })),
    fold('devices', 'Devices and sign-ins',
        devices.map((d) => {
          const [at, id, page] = d.log[0] || [];
          const logins = d.logins || (d.signedIn ? [[d.signedIn, d.name]] : []);
          return h('div', { className: 'pcard device' },
            h('div', { className: 'dhead' }, h('span', { className: 'what' }, h('strong', { textContent: who(d) }), h('small', { textContent: d.kind })),
              d.id === deviceId ? h('button', { textContent: 'Rename', onclick: () => { $('#settingsBtn').click(); setTimeout(() => field.select(), 100); } }) : null),
            h('dl', {},
              h('dt', { textContent: 'Last read' }), h('dd', { textContent: id ? `${byId.get(id).title} · page ${page} · ${stamp(at)}` : 'Nothing yet' }),
              h('dt', { textContent: 'Last sync' }), h('dd', { textContent: d.synced ? stamp(d.synced) : 'Not recorded yet' }),
              h('dt', { textContent: 'Signed in' }), h('dd', { textContent: logins[0] ? stamp(logins[0][0]) : 'Not recorded yet' })),
            logins.length > 1 ? h('details', { open: opened.has(d.id), ontoggle: (e) => opened[e.target.open ? 'add' : 'delete'](d.id) },
              h('summary', { textContent: `Earlier sign-ins (${logins.length - 1})` }),
              logins.slice(1).map(([when, name]) => h('small', { textContent: `${name} · ${stamp(when)}` }))) : null,
            id ? resume({ id, page }, 'Resume from this device') : null);
        }))
  ].flat().filter(Boolean));
}
document.addEventListener('rendered', draw);
document.addEventListener('meta', draw);
// Every sign-in is kept with the name the device had at the time.
const signedIn = () => save((old) => ({ signedIn: Date.now(), logins: [[Date.now(), deviceName()], ...(old.logins || [])].slice(0, 20) }));
window.pages = { show, toggle, deviceName, signedIn };
