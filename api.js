// `window.api`: the one client for the Apps Script web app, shared by the desktop app and GitHub Pages.
(function () {
  const P = 'bookslibrary.';
  const CHUNK = 8 * 1024 * 1024; // must be a multiple of 256 KB for Drive uploads
  const read = (k, fallback) => { try { return JSON.parse(localStorage.getItem(P + k)) ?? fallback; } catch { return fallback; } };
  const write = (k, v) => localStorage.setItem(P + k, JSON.stringify(v));
  const emptyMeta = () => ({ books: {}, categories: [], categoriesAt: 0 });

  // Connection: encrypted by the OS on desktop, browser storage on the web.
  const secure = window.secure || { load: async () => read('connection', {}), save: async (d) => write('connection', d) };
  let conn = null;
  const connection = async () => (conn ||= await secure.load());
  const saveConnection = async (changes) => {
    conn = { ...(await connection()), ...changes };
    await secure.save(conn);
  };

  const device = () => /iPhone|Android.*Mobile/i.test(navigator.userAgent) ? 'Phone'
    : /iPad|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent)) ? 'Tablet' : 'Computer';

  async function call(action, payload = {}, urgent = false, timeout = 0) {
    const c = await connection();
    if (!c.url) throw new Error('Not connected. Open Settings.');
    let text;
    const started = Date.now();
    try {
      // No Content-Type header: a "simple" request, so Apps Script needs no CORS preflight.
      const body = JSON.stringify({ action, pass: c.pass, tok: c.tok || '', dev: window.device?.name || device(), ...payload });
      // keepalive lets the last page position leave even while the app is closing (64 KB browser limit).
      const res = await fetch(c.url, { method: 'POST', body, keepalive: urgent && body.length < 60000, signal: timeout ? AbortSignal.timeout(timeout) : undefined });
      text = await res.text();
    } catch { window.log('WARN', 'sync', `${action}: network error`); throw new Error('Network error. Check your connection and the web app link.'); }
    let data;
    try { data = JSON.parse(text); } catch { throw new Error('Apps Script returned a web page. Use the /exec link and set access to "Anyone".'); }
    window.log(data.error ? 'WARN' : 'INFO', /^(range|upchunk|delta|books|settings|marks|hlimg|hlget)$/.test(action) ? 'ping' : 'audit', `${action} · ${Date.now() - started} ms${data.error ? ` · ${data.error}` : ''}`);
    if (data.mfa) await saveConnection({ tok: '' });
    if (data.error) throw new Error(data.error);
    return data;
  }

  // PDFs and covers live in IndexedDB, which works for both app:// and https://.
  let dbPromise;
  const db = () => (dbPromise ||= new Promise((resolve, reject) => {
    const open = indexedDB.open('bookslibrary', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('files');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  }));
  async function store(method, ...args) {
    const database = await db();
    return new Promise((resolve, reject) => {
      const tx = database.transaction('files', 'readwrite');
      const request = tx.objectStore('files')[method](...args);
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  }

  // A record is synced field by field. Path "key" is a value; "key:item" one entry of a list or map; "key:*" the list order.
  const LISTS = { tags: (x) => x, list: (x) => x, bookmarks: (x) => x.page, trail: (x) => x.page, sessions: (x) => `${x[0]}|${x[3]}`, labels: (x) => x.name, states: (x) => x.id, fields: (x) => x.key || x.id || x.name };
  const ORDERED = ['tags', 'list', 'labels', 'states', 'fields'], MAPS = ['props', 'days'];
  const DEFAULTS = { author: '', category: '', status: 'unread', favorite: false, page: 1, pos: 0, pages: 0, lastOpened: 0, named: false };
  function flatten(id, rec) {
    const out = {};
    if (!rec) return out;
    if (id === '_files') return { ts: rec.updatedAt || 0 };
    for (const [key, v] of Object.entries(rec)) {
      if (key === 'updatedAt' || v === undefined) continue;
      if (LISTS[key]) {
        for (const item of v || []) out[`${key}:${LISTS[key](item)}`] = item;
        if (ORDERED.includes(key) && v.length) out[`${key}:*`] = v.map((x) => String(LISTS[key](x)));
      } else if (MAPS.includes(key)) {
        for (const [k, x] of Object.entries(v || {})) out[`${key}:${k}`] = x;
      } else out[key] = v;
    }
    return out;
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // What the user changed between two versions of a record: { path: value }, null meaning removed.
  function changes(id, before, after) {
    const a = flatten(id, before), b = flatten(id, after), out = {};
    for (const path of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const was = a[path] ?? DEFAULTS[path] ?? null, now = b[path] ?? DEFAULTS[path] ?? null;
      if (same(was, now)) continue;
      if (path === 'title' && !after.named && before?.title === undefined) continue; // taken from the file name
      if (/^(trail|sessions):\*$/.test(path)) continue;
      out[path] = now;
    }
    return out;
  }
  function apply(rec, path, value) {
    const at = path.indexOf(':');
    if (at < 0) { if (path === 'ts') return; if (value === null) delete rec[path]; else rec[path] = value; return; }
    const key = path.slice(0, at), item = path.slice(at + 1);
    if (MAPS.includes(key)) {
      rec[key] = { ...rec[key] };
      if (value === null) delete rec[key][item]; else rec[key][item] = value;
      return;
    }
    const idOf = (x) => String(LISTS[key](x));
    let list = [...(rec[key] || [])];
    if (item === '*') {
      const rank = (x) => { const i = (value || []).indexOf(idOf(x)); return i < 0 ? 1e9 : i; };
      list.sort((x, y) => rank(x) - rank(y));
    } else {
      const i = list.findIndex((x) => idOf(x) === item);
      if (value === null) { if (i >= 0) list.splice(i, 1); } else if (i >= 0) list[i] = value; else list.push(value);
      if (key === 'bookmarks') list.sort((x, y) => x.page - y.page);
      if (key === 'trail') list.sort((x, y) => y.at - x.at);
      if (key === 'sessions') list.sort((x, y) => x[0] - y[0]);
    }
    rec[key] = list;
  }
  // Writes one field into the library. "_categories" stands for the category list.
  function put(meta, id, path, value, t) {
    if (id === '_categories') {
      const rec = { list: meta.categories };
      apply(rec, path, value);
      meta.categories = rec.list || [];
      meta.categoriesAt = Math.max(meta.categoriesAt || 0, t);
      return;
    }
    if (meta.books[id]?.gone && path !== 'gone') return;
    const rec = { ...(id.startsWith('_') ? {} : { tags: [], bookmarks: [], trail: [], props: {} }), ...meta.books[id] };
    apply(rec, path, value);
    rec.updatedAt = Math.max(rec.updatedAt || 0, t);
    meta.books[id] = rec;
  }
  const localMeta = () => read('meta', emptyMeta());
  // Changes Drive has not confirmed: { id: { path: [value, time] } }. One entry per field, so it stays small however long you are offline.
  const dirty = () => read('dirty', {});
  function queue(pending, id, diff, t = Date.now()) {
    for (const [path, value] of Object.entries(diff)) (pending[id] ||= {})[path] = [value, t];
  }
  // A queue left by the previous version held { bookId: time }.
  (function upgrade() {
    const pending = dirty(), meta = localMeta();
    let old = false;
    for (const [id, t] of Object.entries(pending)) {
      if (typeof t !== 'number') continue;
      old = true;
      delete pending[id];
      queue(pending, id, changes(id, undefined, meta.books[id]), t);
    }
    if (old) {
      queue(pending, '_categories', changes('_categories', undefined, { list: meta.categories }), meta.categoriesAt || 0);
      write('dirty', pending);
    }
  })();
  const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));
  let eager = false; // an edit is waiting, not only a reading position or reading time
  let timer = null, since1 = 0, lastPull = 0, failures = 0, retryAt = 0, lastActive = Date.now();
  let syncing = Promise.resolve();

  // Keeps an offline copy valid when only the name (and so the modified date) changed.
  async function rekey(id, from, to) {
    if (from === to) return;
    const data = await store('get', `${id}:${from}`);
    if (!data) return;
    await store('put', data, `${id}:${to}`);
    await store('delete', `${id}:${from}`);
  }
  // Renames wait on disk until Drive confirms them, so renaming offline syncs later.
  const renames = () => read('renames', {});
  let renaming = Promise.resolve();
  function flushRenames() {
    renaming = renaming.then(async () => {
      for (const [id, name] of Object.entries(renames())) {
        let result;
        try { result = await call('rename', { id, name }); } catch (e) {
          if (!/Not a book|not found|No item|Invalid file name/i.test(e.message)) return;
          window.log('ERROR', 'sync', `Could not rename to ${name}: ${e.message}`);
        }
        const now = renames();
        if (now[id] === name) { delete now[id]; write('renames', now); }
        const list = read('files', null), file = list?.files.find((f) => f.id === id);
        if (result && file) {
          await rekey(id, file.updated, result.updated).catch(() => {});
          file.updated = result.updated;
          write('files', list);
          emit('files-changed', { id, updated: result.updated, left: Object.keys(renames()).length });
        }
      }
    }).catch(() => {});
    return renaming;
  }
  // Trash, restore and delete forever, 25 books per request.
  async function batch(action, ids, extra = {}, onDone) {
    const done = [], failed = [];
    for (let i = 0; i < ids.length; i += 25) {
      try {
        const r = await call(action, { ids: ids.slice(i, i + 25), ...extra });
        done.push(...r.done); failed.push(...r.failed);
      } catch (e) {
        if (!done.length) throw e;
        failed.push(...ids.slice(i).map((id) => ({ id, error: e.message })));
        break;
      }
    }
    const list = read('files', null);
    if (list) { onDone(list, new Set(done)); write('files', list); }
    if (done.length) emit('files-changed', {});
    return { done, failed };
  }
  const shift = (from, to) => (list, ids) => {
    const moved = (list[from] || []).filter((f) => ids.has(f.id));
    list[from] = (list[from] || []).filter((f) => !ids.has(f.id));
    list[to] = [...(list[to] || []), ...moved];
  };

  const waiting = () => Object.keys(dirty()).length > 0;
  // ---------- the queue goes out in batches, edits before reading positions ----------
  const BATCH = 200 * 1024; // characters per request: a weak connection still makes progress
  const passive = (path) => /^(pos$|page$|days:|sessions:|trail:)/.test(path);
  function nextBatch(pending) {
    const rows = Object.entries(pending).flatMap(([id, fields]) => Object.entries(fields).map(([path, entry]) => [id, path, entry]))
      .sort((a, b) => passive(a[1]) - passive(b[1]));
    const out = {};
    let size = 0, left = 0;
    for (const [id, path, entry] of rows) {
      const cost = JSON.stringify(entry).length + path.length;
      if (size && size + cost > BATCH) { left++; continue; }
      size += cost;
      (out[id] ||= {})[path] = entry;
    }
    return { out, left, size };
  }
  // Highlight text shrinks well. Only used once Code.gs has said it can read it.
  async function zip(text) {
    const bytes = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(binary);
  }
  // One round trip: send changed fields, receive only the fields changed since our cursor. Resolves true if more are queued.
  async function send(urgent) {
    if (!(await connection()).tok) return false;
    if (!urgent && Object.keys(renames()).length) flushRenames(); // never holds up the sync
    const { out: sent, left, size } = nextBatch(dirty());
    const since = read('cursor', 0);
    const changed = Object.keys(sent).length > 0; // a plain look for news stays silent
    if (changed) emit('sync-state', 'saving');
    try {
      // Leaving the app: no time to compress.
      const packed = !urgent && size > 4096 && read('gz', 0) && window.CompressionStream ? await zip(JSON.stringify(sent)) : '';
      const r = await call('delta', { since, now: Date.now(), ...(packed ? { z: packed } : { changes: sent }) }, urgent, 90000);
      write('gz', r.gz ? 1 : 0);
      // An older Code.gs ignores compressed changes: keep them queued and send them plain.
      if (packed && !r.gz) throw new Error('Apps Script cannot read compressed changes; sending them again');
      const meta = localMeta(), pending = dirty();
      for (const [id, fields] of Object.entries(sent)) {
        for (const [path, entry] of Object.entries(fields)) if (same(pending[id]?.[path], entry)) delete pending[id][path];
        if (pending[id] && !Object.keys(pending[id]).length) delete pending[id];
      }
      for (const [id, path, value, t] of r.changes || []) if (!path.startsWith('highlights')) put(meta, id, path, value, t);
      // Edits made while the request was in flight stay on top.
      for (const [id, fields] of Object.entries(pending)) for (const [path, [value, t]] of Object.entries(fields)) put(meta, id, path, value, t);
      // Cursor last: if the app dies here, the same changes are simply fetched again.
      write('meta', meta);
      write('dirty', pending);
      write('cursor', r.rev);
      lastPull = Date.now();
      failures = retryAt = 0;
      if (r.changes?.length) emit('meta-synced', meta);
      if (changed) emit('sync-state', 'saved');
      return left > 0;
    } catch (e) {
      // Backs off to 5 minutes while Drive is unreachable; coming back online or to the app retries at once.
      retryAt = Date.now() + Math.min(300000, 5000 * 2 ** failures++) * (0.8 + Math.random() * 0.4);
      emit('sync-state', 'offline');
      window.log('WARN', 'sync', `Sync failed: ${e.message}`);
      return false;
    }
  }
  // Only one tab of the app talks to Drive at a time, so two never fight over the queue.
  const locked = (job) => (navigator.locks ? navigator.locks.request('bookslibrary-sync', job) : job());
  let queued = null; // a run that has not started yet serves every caller until it does
  function pushMeta() {
    clearTimeout(timer);
    timer = null;
    since1 = 0;
    eager = false;
    if (!queued) queued = syncing = syncing.then(() => { queued = null; return locked(async () => { while (await send()); }); }).catch(() => {});
    return queued;
  }
  // Leaving the app: send at once, without waiting behind an earlier request.
  const flush = () => {
    if (!waiting() || !navigator.onLine) return;
    clearTimeout(timer);
    timer = null;
    since1 = 0;
    eager = false;
    send(true).catch(() => {});
  };
  const pull = (maxAge = 0) => (!navigator.onLine || Date.now() < retryAt || (!waiting() && Date.now() - lastPull < maxAge) ? Promise.resolve() : pushMeta());
  const back = () => { failures = retryAt = 0; pull(2000); };
  document.addEventListener('visibilitychange', () => (document.hidden ? flush() : back()));
  addEventListener('pagehide', flush);
  addEventListener('focus', back);
  addEventListener('online', () => { failures = retryAt = 0; pull(); });
  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(type, () => { lastActive = Date.now(); }, { capture: true, passive: true });
  // Queued edits retry on their own. News from other devices while on screen: every 10 s in use, every minute once idle.
  setInterval(() => {
    const idle = Date.now() - lastActive;
    if (!timer && (waiting() || !document.hidden)) pull(idle < 2 * 60000 ? 10000 : 60000);
  }, 4000);

  async function clearData() {
    clearTimeout(timer);
    ['meta', 'files', 'dirty', 'cursor', 'session', 'renames', 'queue', 'activity', 'settingsDirty', 'settingsRev', 'settingsJoined', 'downloadHeld', 'downloadsPaused'].forEach((k) => localStorage.removeItem(P + k));
    await store('clear');
    emit('account-cleared');
  }

  const toBytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const toBase64 = (blob) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

  function pickFiles() {
    return new Promise((resolve) => {
      const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'application/pdf,.pdf', multiple: true });
      // In the page while the picker is open: a detached input can be discarded before it reports back.
      const done = (files) => { input.remove(); resolve(files); };
      input.hidden = true;
      input.onchange = () => done([...input.files]);
      input.oncancel = () => done([]);
      document.body.append(input);
      input.click();
    });
  }

  // What this device uploads is already here: it becomes the local copy and is never downloaded back.
  // Matched by the checksum Drive reports, so renames and equal sizes cannot mix books up.
  const mine = new Map(), uploadedIds = new Set(); // md5 → File
  function md5() {
    const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
    const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
    const K = Array.from({ length: 64 }, (_, i) => (Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0);
    let total = 0, tail = new Uint8Array(0);
    const blocks = (bytes) => {
      const view = new DataView(bytes.buffer, bytes.byteOffset), end = bytes.length - (bytes.length % 64), M = new Int32Array(16);
      for (let at = 0; at < end; at += 64) {
        for (let j = 0; j < 16; j++) M[j] = view.getInt32(at + j * 4, true);
        let [a, b, c, d] = h;
        for (let i = 0; i < 64; i++) {
          const r = i >> 4;
          const f = r === 0 ? (b & c) | (~b & d) : r === 1 ? (d & b) | (~d & c) : r === 2 ? b ^ c ^ d : c ^ (b | ~d);
          const g = r === 0 ? i : r === 1 ? (5 * i + 1) % 16 : r === 2 ? (3 * i + 5) % 16 : (7 * i) % 16;
          const x = (a + f + K[i] + M[g]) | 0, s = S[r * 4 + (i % 4)];
          a = d; d = c; c = b;
          b = (b + ((x << s) | (x >>> (32 - s)))) | 0;
        }
        h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
      }
      return bytes.slice(end);
    };
    const add = (bytes) => {
      total += bytes.length;
      if (tail.length) { const joined = new Uint8Array(tail.length + bytes.length); joined.set(tail); joined.set(bytes, tail.length); bytes = joined; }
      tail = blocks(bytes);
    };
    const end = () => {
      const last = new Uint8Array(tail.length < 56 ? 64 : 128), view = new DataView(last.buffer);
      last.set(tail);
      last[tail.length] = 0x80;
      view.setUint32(last.length - 8, (total * 8) >>> 0, true);
      view.setUint32(last.length - 4, Math.floor(total / 2 ** 29), true);
      blocks(last);
      return h.map((v) => [0, 8, 16, 24].map((n) => ((v >>> n) & 255).toString(16).padStart(2, '0')).join('')).join('');
    };
    return { add, end };
  }
  const ownCopy = async (info) => (info.md5 && mine.has(info.md5) ? mine.get(info.md5).arrayBuffer().catch(() => null) : null);
  // Saves fresh uploads into the local library before anyone sees them as missing.
  async function keepUploads(list) {
    const here = list.files.filter((f) => f.md5 && mine.has(f.md5));
    if (!here.length) return;
    const entry = (trashed) => (f) => ({ id: f.id, name: f.name, size: f.size, version: version(f), trashed });
    await window.desktop?.mirror?.have([...list.files.map(entry(false)), ...(list.trash || []).map(entry(true))]).catch(() => {});
    for (const f of here) {
      const data = await ownCopy(f);
      if (!data) continue;
      try {
        if (!await keepLocal(f.id, data)) await store('put', data, `${f.id}:${f.updated}`);
        uploadedIds.add(f.id);
      } catch { /* storage full: it downloads like any other book */ }
    }
    for (const f of here) mine.delete(f.md5);
  }

  async function md5Of(file) {
    const hash = md5();
    for (let start = 0; start < file.size; start += CHUNK) hash.add(new Uint8Array(await file.slice(start, start + CHUNK).arrayBuffer()));
    return hash.end();
  }
  // "_OceanofPDF.com_The_Drum [x] - M. Scott Peck.pdf" and "The Drum.pdf" name the same book.
  const titleKey = (name) => {
    const plain = String(name).replace(/\.pdf$/i, '').replace(/^_?OceanofPDF\.com_/i, '').replace(/_+/g, ' ').replace(/\[[^\]]*\]|\(\d+\)|\bcopy\b/gi, ' ');
    const cut = plain.lastIndexOf(' - ');
    return (cut > 0 ? plain.slice(0, cut) : plain).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  };

  const downloads = new Map(), cancelled = new Set();
  const PART = 2 * 1024 * 1024; // download step: small enough to show progress
  let fresh = null; // a file list just fetched by checkDrive
  function note(entries) {
    const at = Date.now();
    write('activity', [...entries.map((a) => ({ ...a, at })), ...read('activity', [])].slice(0, 300));
  }
  // Books added, removed, renamed or restored in Drive since the last list.
  function compare(old, list) {
    const known = new Map([...old.files, ...(old.trash || [])].map((f) => [f.id, f]));
    const was = new Set(old.files.map((f) => f.id)), now = new Set(list.files.map((f) => f.id)), found = [];
    const add = (type, f) => found.push({ type, id: f.id, name: f.name, size: f.size });
    for (const f of list.files) {
      if (!was.has(f.id)) add(uploadedIds.has(f.id) ? 'Uploaded' : known.has(f.id) ? 'Restored' : 'Added', f);
      else if (known.get(f.id).name !== f.name) add('Renamed', f);
    }
    for (const f of old.files) if (!now.has(f.id)) add('Removed', f);
    if (!found.length) return;
    note(found);
    emit('drive-activity', found);
  }
  // A cheap look at Drive: the script answers { same: true } when nothing changed.
  let checking = false, lastCheck = 0;
  async function checkDrive() {
    const old = read('files', null);
    if (checking || !old || !navigator.onLine || !(await connection()).tok) return;
    checking = true;
    lastCheck = Date.now();
    try {
      const list = await call('books', { known: old.hash || '' });
      emit('drive-checked');
      // The listener starts loading at once, and takes this list instead of fetching it again.
      if (!list.same) { fresh = list; emit('drive-changed'); fresh = null; }
    } catch { emit('sync-state', 'offline'); /* logged by call() */ }
    checking = false;
  }
  // Every 2 minutes while the app is in use, every 5 once idle. Opening or refocusing checks at once.
  setInterval(() => {
    const gap = Date.now() - lastActive < 2 * 60000 ? 120000 : 300000;
    if (!document.hidden && Date.now() >= retryAt && Date.now() - lastCheck >= gap - 500) checkDrive();
  }, 5000);
  addEventListener('focus', () => { if (Date.now() - lastCheck > 5000) checkDrive(); });
  function fetchPdf(id, onProgress) {
    if (!downloads.has(id)) downloads.set(id, loadPdf(id, onProgress).finally(() => downloads.delete(id)));
    return downloads.get(id);
  }
  async function loadPdf(id, onProgress = () => {}) {
    const info = read('files', { files: [] }).files.find((f) => f.id === id);
    if (!info) throw new Error('Unknown book');
    const name = `${id}:${info.updated}`;
    const local = window.desktop?.mirror;
    if (local) {
      const file = await local.read(id, version(info), info.size).catch(() => null);
      if (file) return new Uint8Array(file).slice().buffer;
    }
    const hit = await store('get', name);
    if (hit) {
      if (await keepLocal(id, hit)) await store('delete', name); // moved into the folder
      return hit;
    }
    const own = await ownCopy(info);
    if (own) {
      if (!await keepLocal(id, own)) await store('put', own, name).catch(() => {});
      return own;
    }
    const data = new Uint8Array(info.size);
    const report = (state, fraction, error) => emit('download', { id, name: info.name, size: info.size, state, fraction, error });
    cancelled.delete(id);
    report('active', 0);
    const part = (start) => `part:${name}:${start}`;
    try {
      // Four parts at a time: the script answers each slowly, so asking one by one wastes most of the wait.
      let next = 0, received = 0, broken = false;
      const lane = async () => {
        while (next < info.size && !broken) {
          if (cancelled.has(id)) throw new Error('Download cancelled');
          const start = next;
          next += PART;
          let bytes = await store('get', part(start)); // kept from an interrupted download
          if (!bytes) {
            bytes = toBytes((await call('range', { id, start, end: Math.min(start + PART, info.size) })).b64);
            if (info.size > PART) await store('put', bytes, part(start)).catch(() => {});
          }
          data.set(bytes, start);
          received += bytes.length;
          if (cancelled.has(id) || broken) continue;
          onProgress(received / info.size);
          report('active', received / info.size);
        }
      };
      await Promise.all(Array.from({ length: 4 }, () => lane().catch((e) => { broken = true; throw e; })));
    } catch (e) {
      report('error', 0, e.message);
      if (cancelled.has(id)) throw e;
      // Offline and the file changed on Drive: an older copy beats no book.
      const old = (await store('getAllKeys')).find((k) => k.startsWith(id + ':'));
      if (old) return store('get', old);
      throw e;
    }
    const stale = (await store('getAllKeys')).filter((k) => k.startsWith(id + ':') || k.startsWith(`part:${id}:`));
    for (const key of stale) await store('delete', key);
    if (!await keepLocal(id, data.buffer)) await store('put', data.buffer, name).catch(() => {}); // storage full: still open the book
    note([{ type: 'Downloaded', id, name: info.name, size: info.size }]);
    report('done', 1);
    setTimeout(() => window.api.getCover(id).then((url) => showCover(id, url)).catch(() => {}), 500);
    return data.buffer;
  }

  // Desktop: the books folder is the offline copy.
  const version = (f) => f.md5 || `${f.size}:${f.updated}`;
  const keepLocal = async (id, buffer) => Boolean(window.desktop?.mirror) && window.desktop.mirror.write(id, buffer).catch(() => false);

  // Covers for books never opened here: Drive's preview, two requests at a time.
  const thumbs = new Map(), tries = new Map(), lanes = [Promise.resolve(), Promise.resolve()];
  let lane = 0;
  // Fill in one cover wherever it is showing, without redrawing the library.
  function retryCover(id, wait) {
    setTimeout(() => {
      thumbs.delete(id);
      driveCover(id).then((url) => showCover(id, url));
    }, wait);
  }
  function showCover(id, url) {
    if (!url) return;
    covers.set(id, url);
    document.querySelectorAll(`[data-id="${CSS.escape(id)}"] :is(.th, .cover)`).forEach((el) => { el.style.backgroundImage = `url("${url}")`; el.textContent = ''; });
  }
  // A book saved on this device gets its cover from its own first page: no preview from Drive needed, works offline.
  let rendering = Promise.resolve();
  const rendered = new Set();
  async function savedPdf(id) {
    const info = read('files', { files: [] }).files.find((f) => f.id === id);
    if (!info) return null;
    const file = window.desktop?.mirror && await window.desktop.mirror.read(id, version(info), info.size).catch(() => null);
    return file ? new Uint8Array(file).slice().buffer : store('get', `${id}:${info.updated}`);
  }
  function localCover(id) {
    const job = rendering.then(async () => {
      if (covers.has(id)) return covers.get(id);
      if (rendered.has(id)) return null;
      const data = await savedPdf(id);
      if (!data) return null; // not saved yet: try again once it is
      rendered.add(id);
      const pdfjs = await import('./pdfjs/legacy/build/pdf.mjs');
      const base = new URL('./pdfjs/', import.meta.url).href;
      pdfjs.GlobalWorkerOptions.workerSrc = base + 'legacy/build/pdf.worker.mjs';
      const task = pdfjs.getDocument({ data: new Uint8Array(data), cMapUrl: base + 'cmaps/', cMapPacked: true, standardFontDataUrl: base + 'standard_fonts/', wasmUrl: base + 'wasm/' });
      try {
        const page = await (await task.promise).getPage(1);
        const viewport = page.getViewport({ scale: 300 / page.getViewport({ scale: 1 }).width });
        const canvas = Object.assign(document.createElement('canvas'), { width: viewport.width, height: viewport.height });
        await page.render({ canvas, viewport }).promise;
        const url = canvas.toDataURL('image/jpeg', 0.75);
        canvas.width = canvas.height = 0; // Safari keeps canvas memory until it is shrunk
        await store('put', url, `cover:${id}`).catch(() => {});
        return url;
      } finally { task.destroy(); }
    }).catch(() => null);
    rendering = job;
    return job;
  }
  // Saves every cover ahead of time, so the shelf is complete offline.
  let warming = false;
  async function warmCovers() {
    if (warming) return;
    warming = true;
    for (const f of read('files', { files: [] }).files) showCover(f.id, await window.api.getCover(f.id).catch(() => null));
    warming = false;
  }
  addEventListener('drive-checked', () => setTimeout(warmCovers, 3000));
  setTimeout(warmCovers, 4000);
  function driveCover(id) {
    if (thumbs.has(id)) return thumbs.get(id);
    if ((tries.get(id) || 0) >= 4 || !navigator.onLine) return Promise.resolve(null);
    const n = (lane = 1 - lane);
    const job = lanes[n].then(async () => {
      const saved = await store('get', `cover:${id}`);
      if (saved) return saved;
      if (!(await connection()).tok) { retryCover(id, 5000); return null; } // not signed in yet
      const r = await call('thumb', { id });
      if (!r.b64) {   // Drive has not made the preview yet: ask again in a minute
        tries.set(id, (tries.get(id) || 0) + 1);
        retryCover(id, 60000);
        return null;
      }
      const url = `data:${r.type};base64,${r.b64}`;
      await store('put', url, `cover:${id}`).catch(() => {});
      return url;
    }).catch(() => { tries.set(id, (tries.get(id) || 0) + 1); retryCover(id, 15000); return null; });
    lanes[n] = job;
    thumbs.set(id, job);
    return job;
  }

  const covers = new Map(); // already loaded covers, so a redraw shows them at once
  // Everything Drive has not confirmed yet, for the Transfers page.
  function pending() {
    const meta = localMeta(), names = renames();
    const WORDS = { highlights: 'highlights', bookmarks: 'bookmarks', page: 'reading position', pos: 'reading position', days: 'reading time', sessions: 'reading time' };
    const items = Object.entries(dirty()).map(([id, fields]) => ({ id, name: meta.books[id]?.title || (id.startsWith('_') ? 'Library' : read('files', { files: [] }).files.find((f) => f.id === id)?.name || 'Book'),
      what: [...new Set(Object.keys(fields).map((p) => WORDS[p.split(':')[0]] || 'details'))] }));
    for (const [id, name] of Object.entries(names)) items.push({ id, name, what: ['new name'] });
    const marked = window.marks?.count();
    if (marked) items.push({ id: '_marks', name: 'Highlights', what: [`${marked} changed`] });
    const settings = Object.keys(read('settingsDirty', {})).length;
    if (settings) items.push({ id: '_settings', name: 'Settings', what: [`${settings} changed`] });
    return { items, retryAt };
  }
  function syncNow() {
    failures = retryAt = 0;
    emit('sync-now');
    return pushMeta();
  }
  // Highlights now live in their own store (marks.js): hands over what the library record still holds.
  function takeLegacy() {
    const meta = localMeta(), queue_ = dirty(), books = {}, pend = {};
    let found = false;
    for (const [id, rec] of Object.entries(meta.books)) if (rec.highlights) { books[id] = rec.highlights; found = true; }
    for (const [id, fields] of Object.entries(queue_)) for (const [path, [, t]] of Object.entries(fields)) {
      if (!path.startsWith('highlights:')) continue;
      (pend[id] ||= {})[path.slice(11)] = t;
      found = true;
    }
    return { found, books, dirty: pend, commit() {
      const m = localMeta(), q = dirty();
      for (const rec of Object.values(m.books)) delete rec.highlights;
      for (const [id, fields] of Object.entries(q)) {
        for (const path of Object.keys(fields)) if (path.startsWith('highlights')) delete fields[path];
        if (!Object.keys(fields).length) delete q[id];
      }
      write('meta', m);
      write('dirty', q);
    } };
  }
  window.api = {
    rpc: call,
    kv: store,
    takeLegacy,
    pending,
    syncNow,
    coverNow: (id) => covers.get(id),
    pull,
    checkDrive,
    // Shared settings: null while this device is not signed in.
    settings: async (payload, urgent) => ((await connection()).tok ? call('settings', payload, urgent) : null),
    cancel: (id) => { if (downloads.has(id)) cancelled.add(id); },
    cachedLibrary: () => {
      const cached = read('files', null);
      return cached && { ...cached, meta: localMeta() };
    },
    offlineIds: async () => {
      const keys = new Set(await store('getAllKeys'));
      const list = read('files', { files: [] });
      const entry = (trashed) => (f) => ({ id: f.id, name: f.name, size: f.size, version: version(f), trashed });
      const books = [...list.files.map(entry(false)), ...(list.trash || []).map(entry(true))];
      const local = new Map(window.desktop?.mirror ? await window.desktop.mirror.have(books).catch(() => []) : []);
      return new Set(list.files.filter((f) => keys.has(`${f.id}:${f.updated}`) || local.get(f.id) === version(f)).map((f) => f.id));
    },
    removeOffline: async (id) => {
      for (const key of await store('getAllKeys')) if (key.startsWith(id + ':') || key.startsWith(`part:${id}:`)) await store('delete', key);
    },
    // Throws away the saved parts of a cancelled download.
    discard: async (id) => {
      await downloads.get(id)?.catch(() => {});
      for (const key of await store('getAllKeys')) if (key.startsWith(`part:${id}:`)) await store('delete', key);
    },
    // Saves a book on this device without opening it.
    download: async (id, onProgress) => {
      cancelled.delete(id);
      await fetchPdf(id, onProgress);
      if (!(await window.api.offlineIds()).has(id)) throw new Error('Not enough storage on this device to keep this book.');
    },
    getConfig: async () => {
      const c = await connection();
      return { url: c.url || '', hasPass: Boolean(c.pass), signedIn: Boolean(c.url && c.tok) };
    },
    // Returns { ok: true } if this device is already remembered, otherwise { ok: false } and a code is needed.
    connect: async (url, pass) => {
      url = url.trim();
      if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) throw new Error('Paste the web app link that ends in /exec.');
      const old = await connection();
      if (!pass && !old.pass) throw new Error('Enter the password.');
      if (old.url && old.url !== url) {
        if ((waiting() || window.marks?.waiting()) && !await window.sure('Some changes are not synced yet and will be lost. Continue?')) throw new Error('Kept the current connection.');
        await clearData();
      }
      await saveConnection({ url, pass: pass || old.pass, tok: old.url === url ? old.tok : '' });
      const { ok } = await call('mfastatus');
      if (!ok) await saveConnection({ tok: '' });
      return { ok };
    },
    requestCode: (force) => call('mfarequest', { force }),
    verifyCode: async (code) => {
      const { tok } = await call('mfaverify', { code });
      await saveConnection({ tok });
    },
    signOut: async () => {
      await pushMeta();
      await window.marks?.sync();
      if ((waiting() || window.marks?.waiting()) && !await window.sure('Some changes are not synced yet and will be lost. Sign out anyway?')) throw new Error('Not signed out. Your changes are still on this device.');
      if ((await connection()).tok) await call('mfarevoke').catch(() => {});
      await saveConnection({ url: '', pass: '', tok: '' });
      await clearData();
    },
    loadLibrary: async () => {
      try {
        flushRenames();
        const old = read('files', null);
        let list = fresh || await call('books', { known: old?.hash || '' });
        emit('drive-checked');
        if (list.same && old) list = old;
        const renaming = renames();
        for (const f of [...list.files, ...(list.trash || [])]) {
          if (renaming[f.id]) f.name = renaming[f.id];
          const prev = [...(old?.files || []), ...(old?.trash || [])].find((x) => x.id === f.id);
          if (!prev) continue;
          if (prev.md5 ? prev.md5 === f.md5 : prev.size === f.size) await rekey(f.id, prev.updated, f.updated).catch(() => {});
          if (prev.name === f.name) continue;
        }
        await keepUploads(list);
        write('files', list);
        if (old && list !== old) compare(old, list);
        await pushMeta();
        return { ...list, meta: localMeta(), offline: false };
      } catch (e) {
        const cached = read('files', null);
        if (!cached) throw e;
        return { ...cached, meta: localMeta(), offline: true, error: e.message };
      }
    },
    saveMeta: async (meta) => {
      const next = localMeta(), pending = dirty();
      for (const [id, v] of Object.entries(meta.books)) {
        const before = next.books[id];
        if (before && before.updatedAt === v.updatedAt) continue;
        const { highlights: _, ...plain } = v;
        const diff = changes(id, before, plain);
        if (Object.keys(diff).some((p) => !/^(pos$|page$|days:|sessions:)/.test(p))) eager = true;
        queue(pending, id, diff);
        next.books[id] = plain;
      }
      if (meta.categoriesAt && meta.categoriesAt !== next.categoriesAt) {
        queue(pending, '_categories', changes('_categories', { list: next.categories }, { list: meta.categories }));
        next.categories = [...meta.categories];
        next.categoriesAt = meta.categoriesAt;
        eager = true;
      }
      // Both writes happen before the first await: closing the app right now loses nothing.
      write('dirty', pending);
      write('meta', next);
      emit('sync-queue');
      // Edits go out after a short pause, a reading position a little later, so other devices can follow.
      clearTimeout(timer);
      if (!since1) since1 = Date.now();
      const [pause, longest] = eager ? [1200, 5000] : [3000, 10000];
      timer = setTimeout(pushMeta, Math.max(0, Math.min(pause, since1 + longest - Date.now())));
    },
    getPdf: async (id) => {
      const shared = downloads.has(id);
      const data = await fetchPdf(id);
      return shared ? data.slice(0) : data; // pdf.js takes ownership of the buffer it is given
    },
    pickFiles,
    // Bulk upload: one failed file does not stop the rest.
    upload: async (onProgress = () => {}, dropped) => {
      const files = dropped || await pickFiles(); // first, while the tap still counts
      const bytes = files.reduce((n, f) => n + f.size, 0) || 1;
      const failed = [], duplicates = [];
      // Checked against Drive as it is right now (another device may have added books), trash included.
      let drive = null;
      const inDrive = async () => {
        if (drive) return drive;
        const cached = read('files', null);
        const list = await call('books', { known: cached?.hash || '' });
        const now = list.same ? cached : list;
        return (drive = [...now.files.map((f) => ({ ...f, trashed: false })), ...(now.trash || []).map((f) => ({ ...f, trashed: true }))]);
      };
      let before = 0;
      // One event per file, for the Transfers page.
      const emit = (file, state, sent = 0, error = '') => dispatchEvent(new CustomEvent('upload-item', { detail: { file, state, sent, error } }));
      const skip = (window.cancelledUploads ||= new Set());
      const check = (file) => { if (skip.has(file)) throw new Error('Cancelled'); };
      files.forEach((file) => emit(file, 'queued'));
      for (const [index, file] of files.entries()) {
        const report = (sent) => onProgress({ index, count: files.length, name: file.name, fraction: (before + sent) / bytes });
        report(0);
        window.log('INFO', 'sync', `Uploading ${file.name}`);
        try {
          check(file);
          emit(file, 'active');
          const sum = await md5Of(file);
          const known = await inDrive();
          let twin = known.find((f) => f.md5 === sum);
          const refuse = (book, likely = false) => {
            duplicates.push({ name: file.name, as: book.name, id: book.id, trashed: Boolean(book.trashed), likely });
            emit(file, 'duplicate', 0, `${likely ? 'Looks like' : 'Same file as'} "${book.name}"${book.trashed ? ' (in Trash)' : ''}`);
          };
          if (!twin) {
            const key = titleKey(file.name), alike = key && known.find((f) => titleKey(f.name) === key);
            if (alike && !await window.sure(`Possible duplicate. Upload it anyway?\n"${file.name}" has the same title as "${alike.name}"${alike.trashed ? ' in Trash' : ''}, but the contents differ (another edition or scan).\n\nRecommended: Cancel, and keep the copy you already have.`)) twin = { ...alike, likely: true };
          }
          if (twin) refuse(twin, twin.likely);
          else {
            const { session, duplicate } = await call('upbegin', { name: file.name, md5: sum });
            if (duplicate) refuse(duplicate);
            else {
              let extra = null;
              for (let start = 0; start < file.size; start += CHUNK) {
                check(file);
                // Noted before the last part: Drive can list the book as soon as that part lands.
                if (start + CHUNK >= file.size) mine.set(sum, file);
                const b64 = await toBase64(file.slice(start, start + CHUNK));
                const sent = await call('upchunk', { session, start, total: file.size, b64 });
                if (start + CHUNK >= file.size && !sent.done) throw new Error('Drive did not finish the upload. Retry it.');
                extra = sent.duplicate || extra;
                report(Math.min(start + CHUNK, file.size));
                emit(file, 'active', Math.min(start + CHUNK, file.size));
              }
              if (extra) refuse(extra); // another device uploaded it meanwhile; the script removed this copy
              else {
                known.push({ md5: sum, name: file.name, trashed: false });
                emit(file, 'done', file.size);
              }
            }
          }
        } catch (e) {
          if (skip.has(file)) emit(file, 'cancelled');
          else { failed.push({ name: file.name, error: e.message }); emit(file, 'failed', 0, e.message); }
        }
        before += file.size;
      }
      return { total: files.length, failed, duplicates };
    },
    titleKey,
    rename: (names) => { // { bookId: new file name }
      write('renames', { ...renames(), ...names });
      const list = read('files', null);
      if (list) {
        list.hash = '';
        for (const f of [...list.files, ...(list.trash || [])]) if (names[f.id]) f.name = names[f.id];
        write('files', list);
      }
      return flushRenames();
    },
    trash: (ids, on = true) => batch('trash', ids, { on }, on ? shift('files', 'trash') : shift('trash', 'files')),
    purge: async (ids) => {
      const result = await batch('purge', ids, {}, (list, gone) => { list.trash = (list.trash || []).filter((f) => !gone.has(f.id)); });
      for (const id of result.done) {
        await window.api.removeOffline(id);
        await store('delete', `cover:${id}`);
      }
      return result;
    },
    getCover: async (id) => {
      const url = covers.get(id) || (await store('get', `cover:${id}`)) || (await driveCover(id)) || (await localCover(id));
      if (url) covers.set(id, url);
      return url;
    },
    setCover: async (id, url) => { covers.set(id, url); await store('put', url, `cover:${id}`); }
  };

  navigator.storage?.persist?.().catch(() => {});
  if (location.protocol.startsWith('http') && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then((reg) => {
    // A Home Screen app stays alive for days: look for a new version each time it comes back.
    addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
})();
