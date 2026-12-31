import './marks.js';
import { openReader, closeReader, preload, isLoaded } from './reader.js';
import { states, hasState, stateOf, stateName, categoryColor } from './states.js';

const api = window.api;
const $ = (s) => document.querySelector(s);
const state = { files: [], trash: [], meta: { books: {}, categories: [], categoriesAt: 0 }, filter: { type: 'all' }, offline: new Set() };
let openId = null, opening = 0;
const session = {
  get: () => { try { return JSON.parse(localStorage.getItem('bookslibrary.session')) || {}; } catch { return {}; } },
  set: (changes) => localStorage.setItem('bookslibrary.session', JSON.stringify({ ...session.get(), ...changes }))
};

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const svg = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const ICONS = {
  books: 'M4 4v16M9 4v16M14 5l5 14',
  docs: 'M6 3h8l5 5v13H6zM14 3v5h5M9 13h7M9 17h7',
  star: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.9z',
  open: 'M12 7C10 5 7 5 3 5.5v13c4-.5 7-.5 9 1.5 2-2 5-2 9-1.5v-13C17 5 14 5 12 7zm0 0v13',
  clock: 'M12 3a9 9 0 100 18 9 9 0 000-18zm0 4v5l3 2',
  check: 'M12 3a9 9 0 100 18 9 9 0 000-18zm-4 9l3 3 5-6',
  inbox: 'M4 13l2.5-7h11l2.5 7v5H4zm0 0h5l1 2h4l1-2h5',
  download: 'M12 4v11m-5-5l5 5 5-5M5 20h14',
  pencil: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
  refresh: 'M20 11a8 8 0 00-14-4L4 9m0-5v5h5M4 13a8 8 0 0014 4l2-2m0 5v-5h-5',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
  theme: 'M12 3a9 9 0 100 18 9 9 0 000-18zm0 0v18m3-17v16m3-13v10'
};
const icon = (name) => el('span', { className: 'ic', innerHTML: svg(ICONS[name]) });
const hue = (text) => [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const paint = (node, text) => { node.style.setProperty('--h', hue(text)); return node; };
// Finished messages clear themselves; progress messages stay until the work replaces them.
let statusTimer;
const status = (text) => {
  clearTimeout(statusTimer);
  $('#status').textContent = text;
  if (text && !/…$|\d+%|^(Renaming|Uploading|Saving) /.test(text)) statusTimer = setTimeout(() => { $('#status').textContent = ''; }, 6000);
};
const message = (e) => {
  const text = String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  window.log('ERROR', 'system', text);
  return text;
};
const categoryDot = (name) => {
  const mark = el('i', { className: 'dot' });
  mark.style.background = categoryColor(name);
  mark.style.boxShadow = `0 0 10px ${categoryColor(name)}b0`;
  return mark;
};
const audit = (text) => window.log('INFO', 'audit', text);

function record(file) {
  return { title: file.name.replace(/(\s*\[[^\[\]]*\])?\.pdf$/i, ''), author: '', category: '', tags: [], status: 'unread',
    favorite: false, props: {}, page: 1, pos: 0, pages: 0, trail: [], bookmarks: [], lastOpened: 0, updatedAt: 0, ...state.meta.books[file.id] };
}
// Tidies titles taken from file names; a title you typed is left alone.
const tidy = (b, file) => (!b.named && b.title === file.name.replace(/\.pdf$/i, '') ? { ...b, title: b.title.replace(/^_?OceanofPDF\.com_/i, '').replace(/_+/g, ' ').trim() } : b);
function book(file) { return { ...tidy(record(file), file), highlights: window.marks.of(file.id) }; }
function save() {
  api.saveMeta(state.meta).catch((e) => status(message(e)));
}
// Applies many changes with one save, so bulk actions and CSV imports stay quick.
function updateMany(entries) {
  const files = new Map(state.files.map((f) => [f.id, f]));
  const renames = {}, touched = [];
  for (let [id, changes] of entries) {
    const file = files.get(id);
    if (!file) continue;
    if ('title' in changes) {
      const { title, ...rest } = changes;
      const next = title.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200);
      changes = rest;
      if (next && next !== book(file).title) {
        changes = { ...rest, title: next, named: true };
      }
    }
    state.meta.books[id] = { ...book(file), ...changes, updatedAt: Date.now() };
    const what = Object.keys(changes).filter((k) => !['page', 'pos', 'trail', 'pages', 'lastOpened'].includes(k));
    if (what.length) touched.push(`${state.meta.books[id].title}: ${what.join(', ')}`);
  }
  if (touched.length) audit(touched.length === 1 ? `Updated ${touched[0]}` : `Updated ${touched.length} books`);
  save();
}
const update = (id, changes) => updateMany([[id, changes]]);
function setCategories(list) {
  audit(`Categories saved: ${list.join(', ') || 'none'}`);
  state.meta.categories = list;
  state.meta.categoriesAt = Date.now();
  save();
}

// Books and documents are one library: the same records and screens, told apart by one synced field. Trash is shared.
let section = localStorage.getItem('bookslibrary.section') === 'docs' ? 'docs' : 'books';
const inSection = (b) => (b.kind === 'doc') === (section === 'docs');
const noun = () => (section === 'docs' ? 'document' : 'book');
function sectionButton(name, label, n) {
  const button = filterButton(label, 'all', undefined, n, icon(name));
  button.classList.toggle('on', section === name && state.filter.type === 'all');
  if (section === name) button.dataset.current = ''; // the phone's Home and Books tabs stay in this section
  button.onclick = () => {
    section = name;
    localStorage.setItem('bookslibrary.section', name);
    window.ux?.clear();
    window.hideLogs();
    state.filter = { type: 'all' };
    $('#library').classList.remove('nav-open');
    render();
  };
  return button;
}

function matches(b) {
  const { type, value } = state.filter;
  if (type === 'offline' && !state.offline.has(b.file.id)) return false;
  if (type === 'status' && stateOf(b.status) !== value && window.bookViews?.mode?.() !== 'board') return false;
  if (type === 'category' && b.category !== value) return false;
  if (type === 'tag' && !b.tags.includes(value)) return false;
  return found(b);
}
function found(b) {
  const q = $('#search').value.trim().toLowerCase();
  return !q || [b.title, b.author, b.category, ...b.tags, ...Object.values(b.props || {})].join(' ').toLowerCase().includes(q);
}

function filterButton(label, type, value, n, lead) {
  const active = state.filter.type === type && state.filter.value === value;
  const button = el('button', { className: active ? 'navbtn on' : 'navbtn', draggable: type === 'category' && Boolean(value),
    onclick: () => { window.hideLogs(); state.filter = { type, value }; $('#library').classList.remove('nav-open'); render(); } });
  Object.assign(button.dataset, { type, value: value ?? '' });
  button.title = label; // the rail shortens long names
  if (lead) button.append(lead);
  button.append(el('span', { className: 'label', textContent: label }));
  if (n === 0) button.classList.add('zero');
  if (n !== undefined) button.append(el('span', { className: 'n', textContent: n }));
  return button;
}

function render() {
  if (['favorite', 'offline'].includes(state.filter.type)) state.filter = { type: 'all' }; // tabs that no longer exist
  const every = state.files.map((f) => ({ file: f, ...book(f) })), all = every.filter(inSection);
  const count = (fn) => all.filter(fn).length;
  const byStatus = states().map(({ id, name, color }) => ({ value: id, label: name, color, n: count((b) => stateOf(b.status) === id) }));
  const inTrash = state.filter.type === 'trash';
  if (inTrash) $('#library').dataset.trash = ''; else delete $('#library').dataset.trash;
  const pool = inTrash ? state.trash.map((f) => ({ file: f, ...book(f) })) : all;

  $('#filters').replaceChildren(
    sectionButton('books', 'Books', every.filter((b) => b.kind !== 'doc').length),
    sectionButton('docs', 'Documents', every.filter((b) => b.kind === 'doc').length));
  $('#trashSlot').replaceChildren(el('button', { className: state.filter.type === 'trash' ? 'navbtn on' : 'navbtn', onclick: () => window.files?.openTrash() },
    icon('trash'), el('span', { className: 'label', textContent: 'Trash' }), el('span', { className: 'n', textContent: state.trash.length })));
  $('#statuses').replaceChildren(...byStatus.map((s) => {
    const mark = el('i', { className: 'dot' });
    mark.style.background = s.color;
    return filterButton(s.label, 'status', s.value, s.n, mark);
  }));

  const categoryButton = (label, value, lead) => {
    const n = count((b) => b.category === value);
    const button = filterButton(label, 'category', value, n, lead);
    button.style.setProperty('--h', hue(label));
    return button;
  };
  $('#categories').replaceChildren(
    el('div', { className: 'row' }, categoryButton('Uncategorized', '', icon('inbox'))),
    ...state.meta.categories.map((name) => el('div', { className: 'row' },
      categoryButton(name, name, categoryDot(name)),
      el('button', { className: 'remove', textContent: '×', title: 'Delete category', onclick: async () => {
        if (!await window.sure(`Delete category "${name}"? Books stay in the library.`)) return;
        all.filter((b) => b.category === name).forEach((b) => update(b.file.id, { category: '' }));
        setCategories(state.meta.categories.filter((c) => c !== name));
        state.filter = { type: 'all' };
        render();
      } }))));

  const tags = [...new Set(all.flatMap((b) => b.tags))].sort();
  $('#tags').replaceChildren(...tags.map((t) => filterButton(t, 'tag', t, count((b) => b.tags.includes(t)), window.bookViews?.dot(t))));
  if (!tags.length) $('#tags').append(el('p', { textContent: 'No labels yet. Press + to create one.' }));

  const order_recent = (a, b) => b.lastOpened - a.lastOpened;
  const order = {
    recent: (a, b) => b.lastOpened - a.lastOpened || a.title.localeCompare(b.title),
    title: (a, b) => a.title.localeCompare(b.title),
    added: (a, b) => b.file.created - a.file.created
  }[$('#sort').value];
  const shown = (window.bookViews?.sorted ?? ((x) => x))(pool.filter(inTrash ? found : matches).filter(window.bookViews?.passes ?? Boolean).sort(order));
  const { type, value } = state.filter;
  $('#viewTitle').textContent = type === 'trash' ? 'Trash' : type === 'all' ? `All ${noun()}s`
    : type === 'offline' ? 'On this device' : type === 'status' ? stateName(value)
    : type === 'tag' ? `#${value}` : value || 'Uncategorized';
  $('#viewSub').textContent = `${shown.length} ${inTrash ? 'item' : noun()}${shown.length === 1 ? '' : 's'}`;
  if (inTrash) $('#viewSub').textContent += ` · deleted forever after ${window.files?.days() ?? 30} days`;
  $('#grid').replaceChildren(...shown.map(card));
  const last = all.filter((b) => b.status === 'reading' && b.lastOpened).sort(order_recent)[0];
  if (last && type === 'all' && !$('#search').value.trim()) $('#grid').prepend(hero(last));
  if (all.length && !shown.length) $('#grid').append(el('p', { textContent: `No ${noun()}s match. Clear the search or pick another filter.` }));
  if (!all.length && section === 'docs') $('#grid').append(el('p', { textContent: 'No documents yet. Use "Add PDFs" here, or right-click books and choose "Move to Documents".' }));
  else if (!all.length) $('#grid').append(el('p', { textContent: 'No PDFs yet. Use "Add PDFs" or drop files into the "Books" folder inside "[App Script] Books Library - DO NOT RENAME" in Drive.' }));
  window.bookViews?.render(shown, all);
  document.dispatchEvent(new Event('rendered'));
}

function cover(b, className) {
  const node = paint(el('button', { className, textContent: b.title, title: `Open ${b.title}`, onclick: () => open(b.file.id) }), b.title);
  const now = api.coverNow(b.file.id);
  if (now) { node.style.backgroundImage = `url("${now}")`; node.textContent = ''; return node; }
  api.getCover(b.file.id).then((url) => {
    if (url) { node.style.backgroundImage = `url("${url}")`; node.textContent = ''; }
  });
  return node;
}
const percentOf = (b) => b.pages ? Math.round((b.page / b.pages) * 100) : 0;

function hero(b) {
  const section = el('section', { className: 'hero', draggable: true }, cover(b, 'cover thumb'), el('div', { className: 'hero-body' },
    el('small', { textContent: 'Continue reading' }),
    el('h3', { textContent: b.title }),
    el('div', { className: 'muted', textContent: b.pages ? `Page ${b.page} of ${b.pages} (${percentOf(b)}%)` : b.author }),
    el('progress', { max: 100, value: percentOf(b) }),
    el('button', { className: 'primary', textContent: 'Resume', onclick: () => open(b.file.id) })));
  section.dataset.id = b.file.id;
  return section;
}

function card(b) {
  const id = b.file.id;
  const editBtn = el('button', { className: 'edit', title: 'Edit details', onclick: () => edit(id) }, icon('pencil'));
  const saved = state.offline.has(id);
  const keep = el('button', { className: saved ? 'keep on' : 'keep', title: saved ? 'Available offline (click to remove the download)' : 'Make available offline',
    onclick: (e) => window.shelf.toggleOffline(id, e.currentTarget) }, icon(saved ? 'check' : 'download'));
  // The author is shown on its own line, so it is left out of the title here.
  const cut = b.title.lastIndexOf(' - ');
  const names = (b.author || '').toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length > 2);
  const title = cut > 0 && names.some((w) => b.title.slice(cut + 3).toLowerCase().includes(w)) ? b.title.slice(0, cut) : b.title;
  const art = cover(b, 'cover');
  if (art.textContent) art.replaceChildren(el('strong', { textContent: title }), el('small', { textContent: b.author || '' })); // no preview yet
  const percent = percentOf(b), started = b.page > 1 && b.pages;
  const article = el('article', { className: 'card' },
    el('div', { className: 'art' }, art, el('div', { className: 'quick' }, keep, editBtn)),
    el('div', { className: 'info' },
      el('div', { className: 'title', textContent: title, title: b.title }),
      el('div', { className: 'muted', textContent: b.author || b.category || 'Uncategorized' }),
      el('div', { className: 'foot' },
        ...(started ? [el('progress', { max: 100, value: percent })] : []),
        el('span', { className: 'muted', textContent: started ? `${percent}%` : 'Not started', title: b.pages ? `Page ${b.page} of ${b.pages}` : '' }))));
  article.dataset.id = id;
  return article;
}

function edit(id) {
  const b = book(state.files.find((f) => f.id === id));
  const dialog = $('#edit');
  const form = dialog.querySelector('form');
  form.category.replaceChildren(el('option', { value: '', textContent: 'Uncategorized' }),
    ...state.meta.categories.map((c) => el('option', { value: c, textContent: c })));
  form.elements.status.replaceChildren(...states().map((s) => el('option', { value: s.id, textContent: s.name })));
  for (const key of ['title', 'author', 'category']) form.elements[key].value = b[key];
  form.elements.status.value = stateOf(b.status);
  form.tags.value = b.tags.join(', ');
  dialog.returnValue = '';
  dialog.onclose = () => {
    if (dialog.returnValue !== 'save') return;
    update(id, {
      title: form.elements.title.value.trim(), author: form.author.value.trim(),
      category: form.category.value, status: form.status.value,
      tags: [...new Set(form.tags.value.split(',').map((t) => t.trim()).filter(Boolean))]
    });
    render();
  };
  dialog.showModal();
}

const keyOf = (file) => `${file.id}:${file.updated}`;
const loader = el('div', { id: 'opening', hidden: true }, el('strong'), el('progress', { max: 1 }), el('small'));
$('#reader').append(loader);
function showLoader(title) {
  loader.children[0].textContent = title;
  loader.children[1].removeAttribute('value');
  loader.children[2].textContent = 'Opening…';
  loader.hidden = false;
}
addEventListener('download', (e) => {
  const { id, state: what, fraction, size } = e.detail;
  if (loader.hidden || id !== openId || what !== 'active') return;
  loader.children[1].value = fraction;
  loader.children[2].textContent = `Downloading ${Math.floor(fraction * 100)}% of ${(size / 1048576).toFixed(1)} MB`;
});

async function open(id, page) {
  const file = state.files.find((f) => f.id === id);
  if (!file) return;
  if (id === openId && !$('#reader').hidden) { if (page) window.reader.goTo(page); return; }
  const mine = ++opening;
  clearTimeout(slow);
  audit(`Opening ${book(file).title}`);
  try {
    // The reader appears at once, with progress, while the book is fetched.
    closeReader(true);
    openId = id;
    $('#library').hidden = true;
    $('#reader').hidden = false;
    $('#bookTitle').textContent = book(file).title.replace(/_+/g, ' ');
    loader.hidden = true;
    session.set({ open: id });
    document.dispatchEvent(new CustomEvent('book-open', { detail: id }));
    // A newer position from another device moves you when it arrives; opening never waits for it.
    api.pull(8000);
    // The progress card only shows if the book is not ready quickly.
    if (!isLoaded(keyOf(file))) slow = setTimeout(() => { if (mine === opening) showLoader(book(file).title.replace(/_+/g, ' ')); }, 250);
    const current = book(file);
    update(id, { lastOpened: Date.now(), status: ['unread', 'next', 'someday'].includes(stateOf(current.status)) && hasState('reading') ? 'reading' : current.status });
    await openReader(keyOf(file), () => api.getPdf(id), { id, get: () => book(file), update: ({ status, ...changes }) => update(id, status && hasState(status) ? { ...changes, status } : changes) });
    if (mine !== opening) return;
    clearTimeout(slow);
    loader.hidden = true;
    if (page) window.reader.goTo(page);
    status('');
    idle(() => { window.shelf.refreshOffline(); checkAuth(); warm(); });
  } catch (e) {
    if (mine !== opening) return;
    back();
    status(message(e));
    window.shelf?.toast(message(e));
  }
}
function back() {
  opening++;
  clearTimeout(slow);
  loader.hidden = true;
  closeReader();
  openId = null;
  session.set({ open: null });
  $('#reader').hidden = true;
  $('#library').hidden = false;
  // The library is still there underneath: show it now, bring it up to date after it has painted.
  requestAnimationFrame(() => setTimeout(() => { if (!openId) render(); api.pull(2000); }));
}
let slow = 0;
const idle = (run) => (window.requestIdleCallback ? requestIdleCallback(run, { timeout: 3000 }) : setTimeout(run, 500));
// Loads downloaded books ahead of time: your open tabs, or the one you read last. Never downloads anything.
let warming = false;
async function warm() {
  if (warming) return;
  warming = true;
  try {
    const last = [...state.files].sort((a, b) => book(b).lastOpened - book(a).lastOpened)[0];
    const wanted = [...(session.get().tabs || []), last?.id].slice(-4);
    const have = await api.offlineIds();
    for (const file of state.files.filter((f) => wanted.includes(f.id) && have.has(f.id))) {
      await new Promise((r) => idle(r));
      await preload(keyOf(file), () => api.getPdf(file.id)).catch(() => {});
    }
  } finally { warming = false; }
}
// Pointing at a downloaded book starts loading it before the click lands.
let hovered = 0;
document.addEventListener('pointerover', (e) => {
  const id = e.target.closest?.('.card[data-id], .hero[data-id], .otab, .jumpback button')?.dataset.id;
  clearTimeout(hovered);
  const file = id && state.offline.has(id) && state.files.find((f) => f.id === id);
  if (file) hovered = setTimeout(() => preload(keyOf(file), () => api.getPdf(id)).catch(() => {}), 80);
});
// Positions and edits from other devices arrive here.
window.addEventListener('meta-synced', (e) => {
  const next = e.detail;
  if (JSON.stringify(next) === JSON.stringify(state.meta)) return;
  const filesChanged = (next.books._files?.updatedAt || 0) > (state.meta.books._files?.updatedAt || 0);
  const before = openId && state.meta.books[openId];
  const marks = JSON.stringify(before?.bookmarks || []);
  state.meta = next;
  const after = openId && next.books[openId];
  if (after && JSON.stringify(after.bookmarks || []) !== marks) window.reader.refreshMarks();
  if (after && before && after.page !== before.page && window.reader.book()) {
    window.reader.sync(Math.abs(Math.floor(after.pos) - after.page) <= 1 ? after.pos : after.page, after.page);
    window.shelf?.toast(`Moved to page ${after.page}, synced from another device`, ['Go back', () => window.reader.goTo(before.page)]);
  }
  if (!$('#library').hidden && !document.activeElement.closest('#views, #tools')) render();
  document.dispatchEvent(new Event('meta'));
  if (filesChanged && !loading) load(); // another device renamed, trashed or deleted something
});
window.addEventListener('drive-changed', () => { if (!loading) load(); });
window.addEventListener('files-changed', (e) => {
  const file = state.files.find((f) => f.id === e.detail.id);
  if (file) file.updated = e.detail.updated;
  if (e.detail.left) return status(`Renaming in Drive: ${e.detail.left} left. You can keep working.`);
  if (e.detail.left === 0) status('');
  state.meta.books._files = { updatedAt: Date.now() };
  save();
});

// Shows what is already on this device at once, without waiting for the network.
function showCached() {
  const cached = api.cachedLibrary();
  if (!cached) return false;
  state.files = cached.files;
  state.trash = cached.trash || [];
  state.meta = cached.meta;
  render();
  return true;
}
let loading = false;
async function load() {
  loading = true;
  if (!state.files.length) status('Syncing with Drive…'); // the cached library is already on screen
  try {
    const data = await api.loadLibrary();
    // Redraw only when a sync actually changed something.
    const same = JSON.stringify([data.files, data.trash || [], data.meta]) === JSON.stringify([state.files, state.trash, state.meta]);
    state.files = data.files;
    state.trash = data.trash || [];
    state.meta = data.meta;
    status(data.offline ? `Offline copy. ${data.error}` : '');
    window.log(data.offline ? 'WARN' : 'INFO', 'sync', data.offline ? `Offline: ${data.error}` : `Library synced: ${data.files.length} books`);
    if (!same) render();
    window.shelf.refreshOffline();
  } catch (e) { status(message(e)); }
  loading = false;
  checkAuth();
}
function connection(on) {
  $('#connState').textContent = on ? 'Connected' : 'Not connected';
  $('#settingsBtn').classList.toggle('online', Boolean(on));
}
async function checkAuth() {
  const config = await api.getConfig();
  $('#reconnect').hidden = !(config.url && !config.signedIn);
  connection(config.signedIn);
}

async function mfaSend(force) {
  $('#mfaError').textContent = '';
  $('#mfaText').textContent = 'Sending code…';
  try {
    const r = await api.requestCode(force);
    $('#mfaText').textContent = `${r.sent === false ? 'Use the code already e-mailed to' : 'We e-mailed a code to'} ${r.to}.`;
  } catch (e) {
    $('#mfaText').textContent = '';
    $('#mfaError').textContent = message(e);
  }
}
function openMfa() {
  if ($('#mfa').open) return;
  $('#mfaCode').value = '';
  $('#mfa').showModal();
  mfaSend(false);
}
let verifying = false;
async function mfaVerify() {
  const code = $('#mfaCode').value;
  if (code.length !== 6 || verifying) return;
  verifying = true;
  try {
    await api.verifyCode(code);
    $('#mfa').close();
    await load();
    window.pages.signedIn();
    audit(`Signed in on ${window.pages.deviceName()}`);
  } catch (e) { $('#mfaError').textContent = message(e); }
  verifying = false;
}

async function showSettings() {
  const config = await api.getConfig();
  const dialog = $('#settings');
  const form = dialog.querySelector('form');
  form.elements.url.value = config.url || '';
  form.elements.pass.value = '';
  form.elements.pass.placeholder = config.hasPass ? 'Saved (leave empty to keep)' : '';
  $('#authState').textContent = config.signedIn ? 'Connected. This device is remembered.' : 'Not connected.';
  $('#connectBtn').onclick = async () => {
    const url = form.elements.url.value, pass = form.elements.pass.value;
    dialog.close();
    status('Connecting…');
    try {
      const r = await api.connect(url, pass);
      status('');
      if (r.ok) { await load(); window.pages.signedIn(); audit(`Signed in on ${window.pages.deviceName()}`); } else openMfa();
    } catch (e) { status(message(e)); }
  };
  dialog.returnValue = '';
  dialog.onclose = async () => {
    if (dialog.returnValue !== 'signout') return;
    try {
      back();
      await api.signOut();
      audit(`Signed out on ${window.pages.deviceName()}`);
      state.files = [];
      state.trash = [];
      state.meta = { books: {}, categories: [], categoriesAt: 0 };
      render();
      $('#reconnect').hidden = true;
      connection(false);
      status('Signed out.');
    } catch (e) { status(message(e)); }
  };
  window.bookViews?.settings();
  dialog.showModal();
}

$('#search').oninput = render;
document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || $('#library').hidden || !$('#logs').hidden || document.querySelector('dialog[open]') || /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
  e.preventDefault();
  $('#search').focus();
});
$('#refresh').append(icon('refresh'));
$('#reconnect').onclick = openMfa;
$('#mfaVerify').onclick = mfaVerify;
$('#mfaResend').onclick = () => mfaSend(true);
$('#mfaCode').oninput = (e) => {
  e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
  mfaVerify();
};
$('#mfaCode').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); mfaVerify(); } };
$('#navBtn').onclick = (e) => { e.stopPropagation(); $('#library').classList.toggle('nav-open'); };
$('#library main').onclick = () => $('#library').classList.remove('nav-open');
// Wide screens: collapse the sidebar to give the books the whole width. Narrow screens use the drawer above.
const setSide = (hidden, save = true) => {
  if (save) localStorage.setItem('sideHidden', hidden ? '1' : '0');
  $('#library').classList.toggle('side-off', hidden);
  $('#sideToggle').title = hidden ? 'Show sidebar (Ctrl+B)' : 'Hide sidebar (Ctrl+B)';
  $('#sideToggle').ariaExpanded = String(!hidden);
};
setSide(localStorage.getItem('sideHidden') === '1', false);
addEventListener('settings-synced', (e) => { if (e.detail.includes('sideHidden')) setSide(localStorage.getItem('sideHidden') === '1', false); });
$('#sideToggle').onclick = () => setSide(!$('#library').classList.contains('side-off'));
addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'b' || $('#library').hidden
    || e.target.closest?.('input, textarea, select') || document.querySelector('dialog[open]')) return;
  e.preventDefault();
  $('#sideToggle').click();
});
$('#sort').onchange = () => { localStorage.setItem('sortBy', $('#sort').value); window.bookViews?.unsort(); render(); };
$('#refresh').onclick = load;
$('#back').onclick = back;
$('#settingsBtn').onclick = showSettings;
let uploading = false;
function showProgress({ index, count, name, fraction }) {
  $('#uploadPanel').hidden = false;
  $('#upClose').hidden = true;
  $('#upTitle').textContent = `Uploading ${index + 1} of ${count}`;
  $('#upPercent').textContent = `${Math.round(fraction * 100)}%`;
  $('#upBar').value = fraction;
  $('#upFile').textContent = name;
  status(`Uploading ${index + 1} of ${count} (${Math.round(fraction * 100)}%)`);
}
async function addBooks(files) {
  // Pick first, so a picker that never answers cannot block every later upload.
  if (!files) files = await api.pickFiles();
  if (!files.length) return;
  while (uploading) { // files wait their turn
    await new Promise((r) => setTimeout(r, 500));
  }
  uploading = true;
  const asDocs = section === 'docs', before = new Set(state.files.map((f) => f.id)); // what is added under Documents is a document
  try {
    const { total, failed, duplicates = [] } = await api.upload((p) => { $('#upload').disabled = true; showProgress(p); }, files);
    if (total) {
      const added = total - failed.length - duplicates.length;
      audit(`Upload finished: ${added} of ${total} uploaded`);
      failed.forEach((f) => window.log('ERROR', 'sync', `Upload failed: ${f.name}: ${f.error}`));
      $('#upTitle').textContent = `${added} of ${total} uploaded`;
      $('#upPercent').textContent = '';
      $('#upBar').value = added / total;
      $('#upFile').textContent = failed.map((f) => `${f.name}: ${f.error}`).join('\n');
      $('#upClose').hidden = false;
      status('');
      if (added) await load();
      if (added && asDocs) { updateMany(state.files.filter((f) => !before.has(f.id)).map((f) => [f.id, { kind: 'doc' }])); render(); }
      if (duplicates.length) window.dupes?.report(duplicates);
    }
  } catch (e) { status(message(e)); }
  uploading = false;
  $('#upload').disabled = false;
}
$('#upload').onclick = () => addBooks();
$('#upClose').onclick = () => { $('#uploadPanel').hidden = true; };
window.addEventListener('beforeunload', (e) => { if (uploading && !window.secure) e.preventDefault(); });
// Sidebar sections remember whether they are folded.
for (const section of document.querySelectorAll('#library aside details')) {
  const key = `bookslibrary.fold.${section.id}`;
  section.open = localStorage.getItem(key) !== '1';
  section.ontoggle = () => localStorage.setItem(key, section.open ? '0' : '1');
  addEventListener('settings-synced', () => { section.open = localStorage.getItem(key) !== '1'; });
}
const categoryForm = (show) => {
  $('#newCategory').classList.toggle('shut', !show);
  if (show) $('#newCategory input').focus();
};
$('#addCategory').onclick = (e) => { e.preventDefault(); categoryForm($('#newCategory').classList.contains('shut')); };
$('#manageLabels').onclick = (e) => { e.preventDefault(); window.bookViews.manageLabels(); };
$('#newCategory input').onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); categoryForm(false); } };
$('#newCategory').onsubmit = (e) => {
  e.preventDefault();
  const input = e.target.querySelector('input');
  const name = input.value.trim();
  if (name && !state.meta.categories.includes(name)) setCategories([...state.meta.categories, name].sort());
  input.value = '';
  categoryForm(false);
  render();
};

// The rail: Status, Categories and Labels open as a panel beside it (wide screens).
const wide = matchMedia('(min-width: 901px)');
const panels = [...document.querySelectorAll('#library aside details.sec')];
const fly = (panel) => panels.forEach((p) => p.classList.toggle('fly', p === panel));
for (const panel of panels) {
  const head = panel.querySelector('summary');
  const show = () => { panel.open = true; fly(panel); };
  head.addEventListener('click', (e) => {
    if (!wide.matches || e.target.closest('button')) return;
    e.preventDefault();
    if (panel.classList.contains('fly')) fly(null); else show();
  });
  head.addEventListener('dragenter', () => { if (wide.matches) show(); }); // books can be dropped on a category or label
}
document.addEventListener('click', (e) => {
  if (e.target.closest('#library aside details.sec .navbtn') || !e.target.closest('#library aside details.sec, #newCategory, dialog, menu, [popover]')) fly(null);
}, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fly(null); });
window.lib = { updateMany, state, found: () => (state.filter.type === 'trash' ? state.trash : state.files).map((f) => ({ file: f, ...book(f) })).filter((b) => state.filter.type === 'trash' || inSection(b)).filter(matches), book, update, render, edit, open, back, addBooks, setCategories, status, session, current: () => openId };
await import('./ux.js');
await import('./shelf.js');
await import('./library.js');
await import('./dropdown.js');
await import('./bulk.js');
await import('./pages.js');
await import('./highlights.js');
await import('./highlights-page.js');
await import('./cards.js');
// Puts the book back exactly: page, place on it, zoom, and all monitors if it was spread.
async function reopen(id) {
  const file = state.files.find((f) => f.id === id);
  if (!file) return;
  let zoom = localStorage.getItem('zoom');
  addEventListener('settings-synced', (e) => { if (e.detail.includes('zoom')) zoom = localStorage.getItem('zoom'); }, { once: true });
  let moved = false; // you went somewhere else in the meantime
  const touch = () => { moved = true; };
  for (const type of ['wheel', 'pointerdown', 'keydown', 'touchstart']) addEventListener(type, touch, { capture: true, once: true });
  await open(id);
  if (openId !== id || !window.reader.book()) return;
  if (localStorage.getItem('spread') === '1') await window.spanRestore?.();
  if (zoom !== null) window.reader.zoom(Number(zoom));
  await new Promise((r) => setTimeout(r, 700)); // the window and the pages settle first
  const { pos, page } = book(file);
  if (openId === id && !moved) window.reader.sync(pos >= 1 && Math.abs(Math.floor(pos) - page) <= 12 ? pos : page, page);
}
const scrolled = () => { try { return JSON.parse(localStorage.getItem('bookslibrary.scroll')) || {}; } catch { return {}; } };
const SCREENS = { logs: '#open-logs', history: '#historyBtn', sync: '#syncBtn', stats: '#statsBtn', highlights: '#highlightsBtn', cards: '#cardsBtn' };
// Another device moved on. Follow it when you have just arrived here or left this one alone, never under your hands.
let arrived = Date.now(), touched = 0;
for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(type, () => { touched = Date.now(); }, { capture: true, passive: true });
addEventListener('focus', () => { arrived = Date.now(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) arrived = Date.now(); });
addEventListener('settings-synced', (e) => {
  const has = (name) => e.detail.includes(name);
  if (has('sortBy')) { $('#sort').value = localStorage.getItem('sortBy') || 'recent'; render(); }
  if (!['session', 'spread', 'focus'].some(has)) return;
  const next = session.get();
  if (has('session')) { // taken at once, so this screen does not save its older copy over it
    state.filter = next.filter || { type: 'all' };
    $('#search').value = next.search || '';
  }
  if (touched > arrived + 500 && Date.now() - touched < 30000) return;
  setTimeout(async () => {
    if (has('session') && next.open && next.open !== openId) await open(next.open);
    else if (has('session') && !next.open && openId) back();
    if (openId) {
      if (has('spread')) await window.spanSet?.(localStorage.getItem('spread') === '1');
      if (has('focus')) window.reader.focus(localStorage.getItem('focus') === '1');
    } else if (has('session')) {
      if (SCREENS[next.screen]) $(SCREENS[next.screen])?.click(); else { window.hideLogs(); render(); }
    }
  });
});
// The library screen: filter, search, History / Transfers / Activity log, and how far you had scrolled.
function keepLibrary() {
  const root = $('#library');
  const screen = () => (root.classList.contains('show-logs') ? 'logs' : root.classList.contains('show-stats') ? 'stats' : root.dataset.page || '');
  const button = SCREENS[saved.screen];
  if (button) $(button)?.click();
  for (const [selector, top] of Object.entries(scrolled())) { const n = $(selector); if (n) n.scrollTop = top; }
  new MutationObserver(() => { if (screen() !== (session.get().screen || '')) session.set({ screen: screen() }); })
    .observe(root, { attributes: true, attributeFilter: ['class', 'data-page'] });
  let timer = 0;
  root.addEventListener('scroll', (e) => {
    const n = e.target, selector = n.matches?.('main') ? '#library main' : n.id && `#${n.id}`;
    if (!selector) return;
    clearTimeout(timer);
    timer = setTimeout(() => localStorage.setItem('bookslibrary.scroll', JSON.stringify({ ...scrolled(), [selector]: n.scrollTop })), 80);
  }, true);
  addEventListener('input', (e) => { if (e.target.id === 'search') session.set({ search: e.target.value }); });
  document.addEventListener('rendered', () => session.set({ filter: state.filter }));
}
const saved = session.get();
if (saved.filter) state.filter = saved.filter;
$('#search').value = saved.search || '';
$('#sort').value = localStorage.getItem('sortBy') || 'recent';
setTimeout(keepLibrary, 600); // after every screen has added its button
const config = await api.getConfig();
render();
const cached = showCached();
if (cached) {
  idle(warm);
  await window.shelf.refreshOffline();
  if (saved.open) reopen(saved.open); // the book, page and layout that were on screen when the app closed
}
if (config.signedIn) load().then(() => { const next = session.get().open; if (!cached && next) reopen(next); });
else if (config.url && config.hasPass) { $('#reconnect').hidden = false; openMfa(); }
else showSettings();
