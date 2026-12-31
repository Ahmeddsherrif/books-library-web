// Several books at once: open-book tabs, offline downloads and sync state.
const lib = window.lib, rdr = window.reader, api = window.api;
const $ = (s) => document.querySelector(s);
const make = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(Boolean)); return n; };
const MAX_TABS = 8;

const fileOf = (id) => lib.state.files.find((f) => f.id === id);
const get = (id) => ({ id, ...lib.book(fileOf(id)) });
const all = () => lib.state.files.map((f) => get(f.id));
const percent = (b) => (b.pages ? Math.round((b.page / b.pages) * 100) : 0);
const tabs = () => (lib.session.get().tabs || []).filter(fileOf);
const ago = (at) => {
  const m = Math.round((Date.now() - at) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};
const thumb = (b) => {
  const n = make('span', { className: 'mini', textContent: b.title.slice(0, 1).toUpperCase() });
  const show = (url) => { if (url) { n.style.backgroundImage = `url("${url}")`; n.textContent = ''; } };
  const now = api.coverNow(b.id); // already loaded: no flash on redraw
  if (now) show(now); else api.getCover(b.id).then(show);
  return n;
};

/* ---------- toast ---------- */
let toastTimer;
function toast(text, action) {
  const box = $('#toast');
  box.replaceChildren(make('span', { textContent: text }), action && make('button', { textContent: action[0], onclick: () => { box.hidden = true; action[1](); } }) || '');
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, action ? 7000 : 3500);
}

/* ---------- open books ---------- */
const CLOSE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
// The tab strip can be hidden; the book title then takes its place. Remembered on this device.
function showTabs(on, save = true) {
  if (save) localStorage.setItem('tabsHidden', on ? '0' : '1');
  $('#reader').classList.toggle('tabs-off', !on);
  $('#reader').classList.remove('bar-peek');
  $('#tabsBtn').title = on ? 'Hide top bar (T)' : 'Show top bar (T)';
  $('#tabsBtn span').textContent = on ? 'Hide top bar' : 'Keep top bar';
  $('#tabsBtn').ariaPressed = String(!on);
  if (on) $('#openTabs .on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
}
const toggleTabs = () => showTabs($('#reader').classList.contains('tabs-off'));
$('#tabsBtn').onclick = toggleTabs;
$('#headSearch').onclick = () => {
  $('#reader').classList.add('side-open');
  $('[data-tab="searchPane"]').click();
  $('#findInput').focus();
};
// While the bar is hidden: touch the top edge (or tap the small arrow) to bring it over the page for a moment.
const peekBar = (on) => $('#reader').classList.toggle('bar-peek', on);
$('#barShow').onclick = () => peekBar(true);
addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  if (e.clientY <= 6) peekBar(true);
  else if (e.clientY > 110 && $('#viewMenu').hidden && !document.querySelector('.dd, .ctx')) peekBar(false);
}, { passive: true });
document.addEventListener('pointerdown', (e) => { if (!e.target.closest?.('#reader > header, #barShow, .dd, .ctx')) peekBar(false); }, true);
addEventListener('reader-closed', () => peekBar(false));
showTabs(localStorage.getItem('tabsHidden') !== '1', false);
addEventListener('settings-synced', (e) => { if (e.detail.includes('tabsHidden')) showTabs(localStorage.getItem('tabsHidden') !== '1', false); });
addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() !== 't' || e.ctrlKey || e.metaKey || e.altKey || $('#reader').hidden
    || e.target.closest?.('input, textarea, select') || document.querySelector('dialog[open]')) return;
  toggleTabs();
});
// View options panel.
// Each hidden select is drawn as a row of buttons; picking one fires the same change event the select would.
function choose(select, value) {
  if (select.value === value) return;
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}
const SHORT = { 'Dark sepia': 'Sepia', 'Pure black': 'Black', 'Full screen, all monitors': 'All monitors' };
function paintView_() {
  for (const row of document.querySelectorAll('#viewMenu .seg-row')) {
    const select = $(`#${row.dataset.for}`);
    row.replaceChildren(...[...select.options].map((o) => {
      const on = o.value === select.value;
      const button = make('button', { type: 'button', role: 'radio', ariaChecked: String(on), className: on ? 'on' : '', onclick: () => { choose(select, o.value); paintView_(); } });
      if (select.id === 'theme') button.append(make('i', { className: `sw sw-${o.value}`, textContent: 'Aa' }));
      button.append(make('span', { textContent: SHORT[o.text] || o.text }));
      return button;
    }));
  }
}
// One click between normal pages and whichever dark color was used last.
function toggleMode() {
  const select = $('#theme');
  if (select.value !== 'light') { localStorage.setItem('darkTheme', select.value); choose(select, 'light'); }
  else choose(select, localStorage.getItem('darkTheme') || 'black');
  paintView_();
}
$('#modeBtn').onclick = toggleMode;
addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() !== 'n' || e.ctrlKey || e.metaKey || e.altKey || $('#reader').hidden
    || e.target.closest?.('input, textarea, select') || document.querySelector('dialog[open]')) return;
  toggleMode();
});
const viewMenu = (open) => { if (open) paintView_(); $('#viewMenu').hidden = !open; $('#viewBtn').ariaExpanded = String(open); };
$('#viewBtn').onclick = () => viewMenu($('#viewMenu').hidden);
document.addEventListener('pointerdown', (e) => { if (!e.target.closest?.('#viewMenu, #viewBtn, .dd')) viewMenu(false); }, true);
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !document.querySelector('.dd')) viewMenu(false); });
addEventListener('reader-closed', () => viewMenu(false));
function paintTabs() {
  const list = tabs(), active = lib.current();
  $('#openTabs').hidden = !list.length;
  $('#openTabs').replaceChildren(...list.map((id) => {
    const b = get(id);
    const tab = make('div', { className: id === active ? 'otab on' : 'otab' },
      make('button', { className: 'go', title: `${b.title} · page ${b.page}`, onclick: () => { lib.open(id); } },
        thumb(b), make('span', { className: 'what' }, make('span', { textContent: b.title }), make('small', { textContent: b.pages ? `Page ${b.page} · ${percent(b)}%` : 'Not started' }))),
      make('button', { className: 'x', innerHTML: CLOSE, title: 'Close', ariaLabel: `Close ${b.title}`, onclick: () => closeTab(id) }));
    tab.dataset.id = id;
    tab.style.setProperty('--p', percent(b) / 100);
    return tab;
  }), make('button', { className: 'oadd', textContent: '+', title: 'Open another book (Ctrl+T)', ariaLabel: 'Open another book', onclick: pickBook }));
  $('#openTabs .on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
}
const picker = make('dialog', { id: 'openPicker' });
document.body.append(picker);
function pickBook() {
  const search = make('input', { type: 'search', placeholder: 'Search by title or author', ariaLabel: 'Search books' });
  const results = make('div', { className: 'oresults' });
  const show = () => {
    const q = search.value.trim().toLowerCase();
    const found = all().filter((b) => `${b.title} ${b.author}`.toLowerCase().includes(q)).sort((a, b) => b.lastOpened - a.lastOpened || a.title.localeCompare(b.title));
    results.replaceChildren(...found.map((b) => make('button', { type: 'button', onclick: () => { picker.close(); lib.open(b.id); } }, thumb(b),
      make('span', { className: 'what' }, make('strong', { textContent: b.title }),
        make('small', { textContent: [b.author, lib.state.offline.has(b.id) ? 'On this device' : 'Downloads when opened'].filter(Boolean).join(' · ') })))));
  };
  search.oninput = show;
  search.onkeydown = (e) => { if (e.key === 'Enter') results.querySelector('button')?.click(); };
  picker.replaceChildren(search, results);
  show();
  picker.showModal();
  search.focus();
}
picker.onclick = (e) => { if (e.target === picker) picker.close(); };
addEventListener('keydown', (e) => {
  if (!e.ctrlKey || $('#reader').hidden || document.querySelector('dialog[open]')) return;
  if (e.key === 'Tab') { e.preventDefault(); cycle(e.shiftKey ? -1 : 1); }
  else if (e.key.toLowerCase() === 't') { e.preventDefault(); pickBook(); }
}, true);
function closeTab(id) {
  const list = tabs(), i = list.indexOf(id), rest = list.filter((x) => x !== id);
  lib.session.set({ tabs: rest });
  if (id === lib.current()) { rest.length ? lib.open(rest[Math.min(i, rest.length - 1)]) : lib.back(); }
  paintTabs();
}
function cycle(step) {
  const list = tabs();
  if (list.length > 1) lib.open(list[(list.indexOf(lib.current()) + step + list.length) % list.length]);
}
document.addEventListener('book-open', (e) => {
  const id = e.detail, list = tabs();
  if (!list.includes(id)) list.push(id); // tabs keep their place; the oldest one makes room
  while (list.length > MAX_TABS) list.splice(list.findIndex((x) => x !== id), 1);
  lib.session.set({ tabs: list });
  paintTabs();
});
document.addEventListener('jump', (e) => {
  const { from, to } = e.detail;
  toast(`Page ${to}`, [`‹ Back to page ${from}`, () => rdr.goTo(from)]);
});

/* ---------- offline ---------- */
async function refreshOffline() {
  const next = await api.offlineIds().catch(() => new Set()), was = lib.state.offline;
  const same = next.size === was.size && [...next].every((id) => was.has(id));
  lib.state.offline = next;
  if (!same && !$('#library').hidden) lib.render(); // no change, no redraw
}
let downloading = false;
async function downloadMany(ids) {
  if (downloading) return toast('A download is already running.');
  const todo = ids.filter((id) => !lib.state.offline.has(id));
  if (!todo.length) return toast('Already available offline.');
  downloading = true;
  let done = 0, failed = '';
  for (const [i, id] of todo.entries()) {
    const label = `Saving ${i + 1} of ${todo.length}: ${get(id).title}`;
    lib.status(label);
    try {
      await api.download(id, (f) => lib.status(`${label} (${Math.round(f * 100)}%)`));
      done++;
      await refreshOffline();
    } catch (e) { failed = e.message; }
  }
  downloading = false;
  lib.status('');
  toast(failed ? `${done} of ${todo.length} saved. ${failed}` : `${done} ${done === 1 ? 'book' : 'books'} available offline`);
}
async function remove(id) {
  await api.removeOffline(id);
  await refreshOffline();
}
async function toggleOffline(id, button) {
  if (lib.state.offline.has(id)) return await window.sure('Remove the downloaded copy from this device?') && remove(id);
  button.classList.add('busy');
  downloadMany([id]).finally(() => button.classList.remove('busy'));
}

/* ---------- sync state ---------- */
// One pill, one state at a time: what it says and how it looks both come from this table.
const SYNC = {
  connecting: () => 'Connecting to Drive…',
  syncing: () => 'Syncing…',
  downloading: () => 'Downloading…',
  synced: () => (syncedAt ? `Synced ${new Date(syncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Synced'),
  changed: () => 'Updating…',
  offline: () => 'Not synced',
  error: () => 'Sync failed',
  signin: () => 'Verify again'
};
const HINT = { connecting: 'To Google Drive', syncing: 'With Google Drive', downloading: 'Saving for offline', synced: 'Tap to sync now',
  changed: 'New changes in Drive', offline: 'Saved on this device', error: 'Tap to retry', signin: 'Tap to sign in' };
let base = 'connecting', since = Date.now(), syncedAt = 0;
const pulling = new Set();
function paintSync() {
  const pill = $('#syncPill');
  const signedOut = !$('#reconnect').hidden;
  const state = signedOut ? 'signin' : !navigator.onLine ? 'offline' : base === 'syncing' && Date.now() - since > 30000 ? 'error' : pulling.size && base === 'synced' ? 'downloading' : base;
  pill.dataset.state = state;
  pill.querySelector('.sp-title').textContent = SYNC[state]();
  pill.querySelector('.sp-hint').textContent = HINT[state];
}
function setSync(next) { base = next; since = Date.now(); if (next === 'synced') syncedAt = since; paintSync(); }
addEventListener('sync-state', (e) => setSync({ saving: 'syncing', saved: 'synced', offline: 'error' }[e.detail]));
addEventListener('drive-checked', () => setSync('synced'));
addEventListener('drive-changed', () => setSync('changed'));
addEventListener('meta-synced', () => setSync('synced'));
addEventListener('download', (e) => { pulling[e.detail.state === 'active' ? 'add' : 'delete'](e.detail.id); paintSync(); });
for (const type of ['online', 'offline']) addEventListener(type, paintSync);
$('#refresh').addEventListener('click', () => (!$('#reconnect').hidden ? $('#reconnect').click() : setSync('syncing')));
new MutationObserver(paintSync).observe($('#reconnect'), { attributes: true, attributeFilter: ['hidden'] });
setInterval(paintSync, 5000);
addEventListener('offline', () => toast('Offline. Downloaded books still open and your place is kept.'));

/* ---------- jump back in ---------- */
document.addEventListener('rendered', () => {
  const hero = $('#grid .hero');
  if (!hero) return;
  const others = all().filter((b) => b.status === 'reading' && b.lastOpened && b.id !== hero.dataset.id)
    .sort((a, b) => b.lastOpened - a.lastOpened).slice(0, 8);
  if (!others.length) return;
  hero.after(make('div', { className: 'jumpback' }, ...others.map((b) =>
    make('button', { onclick: () => { lib.open(b.id); } }, thumb(b), make('span', { className: 'what' },
      make('strong', { textContent: b.title }), make('small', { textContent: b.pages ? `Page ${b.page} · ${percent(b)}%` : `Page ${b.page}` }))))));
});
document.addEventListener('meta', paintTabs);

/* ---------- controls ---------- */
const CLOCK = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 109-9 9 9 0 00-7 3.4M4 3v4h4M12 8v4.5l3 2"/></svg>';
document.querySelectorAll('.history-btn').forEach((b) => { b.innerHTML = CLOCK; b.onclick = () => window.pages.toggle(); });
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || e.target.matches('input, select, textarea')) return;
  if (e.key.toLowerCase() === 'h') window.pages.toggle();
  else if (!$('#reader').hidden && e.key === ']') cycle(1);
  else if (!$('#reader').hidden && e.key === '[') cycle(-1);
}, true);

window.desktop?.onSaved?.((text) => toast(text));

window.shelf = { toast, refreshOffline, toggleOffline, downloadMany, remove };
paintTabs();
// The tab of the open book follows your page.
let tabState = '';
setInterval(() => {
  if ($('#reader').hidden) return;
  const next = JSON.stringify([lib.current(), tabs().map((id) => lib.book(fileOf(id)).page)]);
  if (next !== tabState) { tabState = next; paintTabs(); }
}, 1000);
