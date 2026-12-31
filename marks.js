// Highlights: one list per book. Kept in IndexedDB, synced record by record, snippet pictures fetched only when shown.
// Every edit is saved here first. `dirty` holds only ids and times, so the queue stays tiny however long you are offline.
const api = window.api;
const kv = (method, ...args) => api.kv(method, ...args);
const emit = (name) => dispatchEvent(new Event(name));
const books = new Map(); // bookId -> [highlight]
let state = { cursor: 0, dirty: {}, uploads: {} }; // uploads: highlight id -> { book, name }
let timer = 0, running = null, again = false;
const channel = window.BroadcastChannel ? new BroadcastChannel('bookslibrary-marks') : null;

async function load() {
  books.clear();
  state = { cursor: 0, dirty: {}, uploads: {}, ...(await kv('get', 'hlstate')) };
  for (const key of await kv('getAllKeys')) if (String(key).startsWith('hl:')) books.set(key.slice(3), await kv('get', key));
}
const saveState = () => kv('put', state, 'hlstate');
function saveBook(id) {
  const list = books.get(id);
  return (list?.length ? kv('put', list, `hl:${id}`) : kv('delete', `hl:${id}`)).then(() => channel?.postMessage(id));
}
if (channel) channel.onmessage = async ({ data: id }) => {
  const list = await kv('get', `hl:${id}`);
  if (list) books.set(id, list); else books.delete(id);
  state = { ...state, ...(await kv('get', 'hlstate')) };
  emit('marks-synced');
};

const nameOf = (h) => `p${String(h.page).padStart(4, '0')}-${h.id}.${h.img}`;
// A picture that arrives inside a highlight is stored on its own and queued for upload.
function detach(bookId, h, upload) {
  if (!h.image) return h;
  const { image, ...rest } = h;
  rest.img = image.startsWith('data:image/webp') ? 'webp' : 'jpg';
  kv('put', image, `hlimg:${h.id}`);
  if (upload) state.uploads[h.id] = { book: bookId, name: nameOf(rest) };
  return rest;
}

const of = (bookId) => books.get(bookId) || [];
// The one way to change a book's highlights: give the new list, and only what differs is queued.
function set(bookId, next) {
  const before = new Map(of(bookId).map((h) => [h.id, h])), now = Date.now(), dirty = {};
  const list = next.map((raw) => {
    const was = before.get(raw.id), fresh = !was && raw.img && !raw.image;
    const h = detach(bookId, raw, true);
    before.delete(h.id);
    if (!was || JSON.stringify(was) !== JSON.stringify(h)) dirty[h.id] = now;
    // Undone delete, or merged from a duplicate book: its picture has to be filed under this book.
    if (fresh) state.uploads[h.id] = { book: bookId, name: nameOf(h) };
    return h;
  });
  for (const id of before.keys()) { dirty[id] = now; delete state.uploads[id]; }
  if (!Object.keys(dirty).length) return;
  if (list.length) books.set(bookId, list); else books.delete(bookId);
  state.dirty[bookId] = { ...state.dirty[bookId], ...dirty };
  saveBook(bookId);
  saveState();
  emit('sync-queue');
  clearTimeout(timer);
  timer = setTimeout(sync, 2500); // a burst of highlighting goes out as one request
}

// Deleted forever: its highlights and pictures leave this device, and nothing is queued back to Drive.
function forget(ids) {
  let dropped = false;
  for (const id of ids) {
    if (!books.has(id) && !state.dirty[id]) continue;
    for (const h of of(id)) { kv('delete', `hlimg:${h.id}`); delete state.uploads[h.id]; }
    books.delete(id);
    delete state.dirty[id];
    saveBook(id);
    dropped = true;
  }
  if (dropped) { saveState(); emit('marks-synced'); }
}
const forgetDeleted = () => {
  const meta = api.cachedLibrary()?.meta?.books || {};
  forget([...books.keys()].filter((id) => meta[id]?.gone));
};
for (const event of ['meta-synced', 'files-changed']) addEventListener(event, forgetDeleted);

/* ---------- pictures ---------- */
const cache = new Map(), wanted = new Map(); // id -> dataURL; id -> { book, waiting }
let collect = 0;
async function image(bookId, h) {
  if (h.image) return h.image;
  if (cache.has(h.id)) return cache.get(h.id);
  const local = await kv('get', `hlimg:${h.id}`);
  if (local) { cache.set(h.id, local); return local; }
  if (!navigator.onLine) return '';
  return new Promise((done) => {
    const entry = wanted.get(h.id) || { book: bookId, waiting: [] };
    entry.waiting.push(done);
    wanted.set(h.id, entry);
    collect ||= setTimeout(fetchImages, 60);
  });
}
async function fetchImages() {
  const batch = [...wanted].slice(0, 20);
  for (const [id] of batch) wanted.delete(id);
  let got = {};
  try { got = (await api.rpc('hlget', { items: batch.map(([id, e]) => ({ id, book: e.book })) }, false, 90000)).images; } catch { /* shown next time */ }
  for (const [id, e] of batch) {
    if (got[id]) { cache.set(id, got[id]); await kv('put', got[id], `hlimg:${id}`).catch(() => {}); }
    for (const done of e.waiting) done(got[id] || '');
  }
  collect = wanted.size ? setTimeout(fetchImages, 0) : 0;
}
// Fills an <img> when it comes near the screen.
const seen = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    seen.unobserve(e.target);
    image(...e.target.mark).then((url) => { if (url) e.target.src = url; });
  }
}, { rootMargin: '300px' });
function shot(bookId, h, className = 'hl-shot') {
  const img = Object.assign(document.createElement('img'), { alt: h.text || 'Snippet', className });
  if (cache.has(h.id)) img.src = cache.get(h.id);
  else { img.mark = [bookId, h]; seen.observe(img); }
  return img;
}

/* ---------- sync ---------- */
async function gzip(text) {
  const bytes = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(binary);
}
// Text goes first (small, so other devices see it at once), pictures after.
async function records() {
  const changes = {}, sent = [];
  let size = 0, left = false;
  for (const [bookId, ids] of Object.entries(state.dirty)) {
    const byId = new Map(of(bookId).map((h) => [h.id, h]));
    for (const [id, t] of Object.entries(ids)) {
      const value = byId.get(id) || null, cost = JSON.stringify(value).length + 40;
      if (size && size + cost > 200000) { left = true; continue; }
      size += cost;
      (changes[bookId] ||= {})[id] = [value, t];
      sent.push([bookId, id, t]);
    }
  }
  const body = sent.length && size > 3000 && window.CompressionStream ? { z: await gzip(JSON.stringify(changes)) } : { changes };
  const r = await api.rpc('marks', { since: state.cursor, now: Date.now(), ...body }, false, 120000);
  for (const [bookId, id, t] of sent) {
    if (state.dirty[bookId]?.[id] === t) delete state.dirty[bookId][id];
    if (state.dirty[bookId] && !Object.keys(state.dirty[bookId]).length) delete state.dirty[bookId];
  }
  let news = false;
  for (const [bookId, rows] of Object.entries(r.books || {})) {
    const byId = new Map(of(bookId).map((h) => [h.id, h]));
    let touched = false;
    for (const [id, value] of Object.entries(rows)) {
      if (state.dirty[bookId]?.[id]) continue; // edited meanwhile: ours goes next
      if (JSON.stringify(byId.get(id) || null) === JSON.stringify(value)) continue;
      if (value) byId.set(id, value); else byId.delete(id);
      touched = true;
    }
    if (!touched) continue;
    if (byId.size) books.set(bookId, [...byId.values()]); else books.delete(bookId);
    await saveBook(bookId);
    news = true;
  }
  state.cursor = r.rev;
  await saveState();
  if (news) emit('marks-synced');
  return left || Boolean(r.more);
}
async function pictures() {
  const items = [];
  let size = 0;
  for (const [id, u] of Object.entries(state.uploads)) {
    const url = await kv('get', `hlimg:${id}`) || await image(u.book, { id });
    if (!url) continue;
    if (items.length && (size + url.length > 700000 || items.length >= 10)) break;
    size += url.length;
    items.push({ id, book: u.book, name: u.name, b64: url.slice(url.indexOf(',') + 1) });
  }
  if (!items.length) return false;
  const { done } = await api.rpc('hlimg', { items }, false, 180000);
  for (const id of done) delete state.uploads[id];
  await saveState();
  return done.length > 0 && Object.keys(state.uploads).length > 0;
}
function sync() {
  if (running) { again = true; return running; }
  const job = async () => {
    await ready;
    if (!navigator.onLine || !(await api.getConfig()).signedIn) return;
    try {
      while (await records());
      while (await pictures());
    } catch (e) {
      if (!/Unknown action/i.test(e.message)) window.log?.('WARN', 'sync', `Highlights: ${e.message}`);
    }
  };
  running = (navigator.locks ? navigator.locks.request('bookslibrary-marks', job) : job()).finally(() => {
    running = null;
    emit('sync-queue');
    if (again) { again = false; sync(); }
  });
  return running;
}
const waiting = () => Object.keys(state.dirty).length > 0 || Object.keys(state.uploads).length > 0;

/* ---------- start ---------- */
// Loads from this device, then moves over any highlights an earlier version kept inside the library record.
// Not a top-level await: the other scripts of the page must not be kept waiting.
async function start() {
  await load();
  const old = api.takeLegacy();
  if (!old.found) return;
  for (const [bookId, list] of Object.entries(old.books)) {
    const byId = new Map(of(bookId).map((h) => [h.id, h]));
    for (const h of list) if (!byId.has(h.id)) byId.set(h.id, detach(bookId, h, Boolean(old.dirty[bookId]?.[h.id])));
    books.set(bookId, [...byId.values()]);
    await saveBook(bookId);
  }
  for (const [bookId, ids] of Object.entries(old.dirty)) state.dirty[bookId] = { ...ids, ...state.dirty[bookId] };
  await saveState();
  old.commit();
}
const ready = start().catch((e) => window.log?.('ERROR', 'sync', `Highlights: ${e.message}`)).then(() => emit('marks-synced'));
window.marks = { ready, of, set, forget, image, shot, sync, waiting, count: () => Object.values(state.dirty).reduce((n, ids) => n + Object.keys(ids).length, 0) };

let last = 0;
const peek = (gap) => { if (waiting() || Date.now() - last > gap) { last = Date.now(); sync(); } };
addEventListener('online', () => peek(0));
addEventListener('sync-now', () => peek(0));
addEventListener('highlights-open', () => peek(3000));
addEventListener('focus', () => peek(5000));
document.addEventListener('visibilitychange', () => peek(5000));
addEventListener('account-cleared', () => { books.clear(); cache.clear(); state = { cursor: 0, dirty: {}, uploads: {} }; emit('marks-synced'); });
setInterval(() => { if (!document.hidden) peek(30000); }, 5000);
ready.then(() => peek(0));
