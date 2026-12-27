import './duplicates.js';
// Downloads page: what is downloading now, what is and is not on this device, and what changed in Drive.
const api = window.api, lib = window.lib;
const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const get = (k, d) => { try { return JSON.parse(localStorage.getItem(`bookslibrary.${k}`)) ?? d; } catch { return d; } };
const set = (k, v) => localStorage.setItem(`bookslibrary.${k}`, JSON.stringify(v));
let queue = get('queue', []), running = false, checked = 0, offline = new Set(), way = 'down', only = 'all';
const uploads = new Map(); // File → { state, sent, error }
const progress = new Map(), failed = new Map(), planned = new Set();
// held: what you paused or cancelled, { id: { state: 'paused' | 'cancelled', fraction } }
const held = () => get('downloadHeld', {});
const hold = (id, state) => set('downloadHeld', { ...held(), [id]: { state, fraction: progress.get(id)?.fraction ?? held()[id]?.fraction ?? 0 } });
const release = (ids) => { const h = held(); for (const id of ids) delete h[id]; set('downloadHeld', h); };
const allPaused = () => get('downloadsPaused', false);

const button = el('button', { className: 'navbtn', id: 'syncBtn' }, el('span', { className: 'ic', innerHTML: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11m-5-5l5 5 5-5M5 20h14"/></svg>' }), el('span', { className: 'label', textContent: 'Transfers' }), el('span', { className: 'n' }));
button.title = 'Uploads and downloads';
$('#manage').prepend(button);
const panel = el('div', { id: 'syncPanel', className: 'page', hidden: true });
$('#library main').append(panel);
button.onclick = () => window.pages.show('sync');

const size = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.ceil((b || 0) / 1024)} KB`);
const files = () => api.cachedLibrary()?.files || [];
const clean = (n) => n.replace(/\.pdf$/i, '').replace(/^_?OceanofPDF\.com_/i, '').replace(/_+/g, ' ');
const split = (n) => { const t = clean(n), at = t.lastIndexOf(' - '); return at > 0 ? [t.slice(0, at), t.slice(at + 3)] : [t, '']; };
const act = (text, onclick, kind = '') => el('button', { type: 'button', textContent: text, onclick, className: kind });

function enqueue(ids) {
  release(ids);
  for (const id of ids) { failed.delete(id); if (!queue.includes(id) && !offline.has(id)) queue.push(id); }
  set('queue', queue);
  draw();
  pump();
}
function stop(ids, state) {
  for (const id of ids) { hold(id, state); api.cancel(id); if (state === 'cancelled') api.discard(id); progress.delete(id); flights.delete(id); failed.delete(id); planned.delete(id); }
  queue = queue.filter((id) => !ids.includes(id));
  set('queue', queue);
  draw();
}
const busyIds = () => [...new Set([...progress.keys(), ...queue, ...planned])].filter((id) => !held()[id] && !offline.has(id) && !failed.has(id));
function pauseAll() { set('downloadsPaused', true); for (const id of progress.keys()) { api.cancel(id); flights.delete(id); } progress.clear(); draw(); }
function resumeAll() {
  set('downloadsPaused', false);
  const mine = Object.entries(held()).filter(([, h]) => h.state === 'paused').map(([id]) => id);
  enqueue([...new Set([...mine, ...queue])]);
  pump();
  dispatchEvent(new Event('downloads-resumed'));
}
const resume = (id) => { set('downloadsPaused', false); enqueue([id]); dispatchEvent(new Event('downloads-resumed')); };

async function pump() {
  if (running) return;
  running = true;
  while (queue.length && navigator.onLine && !allPaused()) {
    const id = queue[0];
    try { await api.download(id); } catch (e) {
      if (/network/i.test(e.message)) break; // stays queued until the connection returns
      if (!/cancel/i.test(e.message)) failed.set(id, e.message);
      else if (allPaused()) break; // stays queued for "Resume all"
    }
    queue = queue.filter((x) => x !== id);
    set('queue', queue);
    offline = await api.offlineIds();
    window.shelf?.refreshOffline();
    draw();
  }
  running = false;
  draw();
}

// Speed over the last few seconds, for the time left.
function measure(id, fraction) {
  const at = Date.now(), seen = [...(progress.get(id)?.seen || []), [at, fraction]].filter(([t]) => at - t < 20000);
  const [t0, f0] = seen[0];
  return { fraction, seen, rate: at - t0 > 1000 ? (fraction - f0) / ((at - t0) / 1000) : 0 };
}
const left = (s) => (s < 60 ? `${Math.max(1, Math.round(s))} s left` : `${Math.round(s / 60)} min left`);

// Keeps speeds and time left ticking while something is moving.
setInterval(() => {
  if (!panel.hidden && (progress.size || [...uploads.values()].some((u) => u.state === 'active'))) draw();
}, 1000);
// Drive confirms a transfer only block by block (most books are a single block), so between
// confirmations the bar is estimated from how long earlier blocks took. It never claims completion.
const BLOCK = 8 * 1024 * 1024;
const flights = new Map(); // book id or File → { done, at, shown }
const pace = { down: 500000, up: 300000 }; // bytes per second, learned as blocks land
function confirm(key, done, way) {
  const f = flights.get(key), at = Date.now();
  if (!f) return flights.set(key, { done, at, shown: 0 });
  if (done <= f.done) return;
  const seen = (done - f.done) / Math.max(0.5, (at - f.at) / 1000 - 1.5);
  pace[way] = Math.min(5e6, Math.max(5e4, pace[way] * 0.6 + seen * 0.4));
  Object.assign(f, { done, at });
}
function estimate(key, total, way) {
  const f = flights.get(key);
  if (!f || !total) return 0;
  const block = Math.min(BLOCK, total - f.done), expected = 1.5 + block / pace[way];
  const part = block * Math.min(0.95, 1 - Math.exp((-1.6 * (Date.now() - f.at)) / 1000 / expected));
  return (f.shown = Math.max(f.shown, Math.min(0.99, (f.done + part) / total), f.done / total));
}
// Moves the bars in place, so they glide instead of waiting for the next redraw.
let bars = [];
setInterval(() => {
  if (panel.hidden) return;
  for (const { fill, label, read } of bars) {
    const value = read();
    fill.style.width = `${value * 100}%`;
    label.textContent = `${Math.floor(value * 100)}%`;
  }
}, 200);
const covers = new Map();
function thumb(id, title) {
  const box = el('div', { className: 'tx-thumb', textContent: title.charAt(0).toUpperCase() });
  const show = (url) => { box.style.backgroundImage = `url("${url}")`; box.textContent = ''; };
  if (covers.has(id)) show(covers.get(id));
  else if (id) api.getCover(id).then((url) => { if (url) { covers.set(id, url); show(url); } }).catch(() => {});
  return box;
}
let frame = 0;
function draw() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(render);
}
const ICONS = {
  down: 'M12 4v12m-5-5 5 5 5-5M5 20h14', up: 'M12 20V8m-5 5 5-5 5 5M5 4h14', top: 'M12 19V5m-6 6 6-6 6 6', pause: 'M9 5v14M15 5v14', play: 'M7 5l12 7-12 7z',
  close: 'M6 6l12 12M18 6 6 18', retry: 'M20 11a8 8 0 1 0-2.3 6.7M20 5v6h-6', check: 'M5 12.5 10 17l9-10', chev: 'M6 9l6 6 6-6',
  open: 'M3 6c3-1 6-1 9 1 3-2 6-2 9-1v13c-3-1-6-1-9 1-3-2-6-2-9-1zM12 7v13',
};
const icon = (name) => el('span', { className: 'tx-ic', innerHTML: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name]}"/></svg>` });
const tool = (name, text, onclick, kind = '') => { const b = el('button', { type: 'button', title: text, ariaLabel: text, onclick, className: `tx-icon ${kind}` }); b.append(icon(name)); return b; };
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const when = (t) => (new Date(t).toDateString() === new Date().toDateString() ? clock(t) : `${new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${clock(t)}`);

// The panel keeps its two columns between redraws, so neither loses its scroll position.
const main = el('div', { className: 'tx-main' }), side = el('div', { className: 'tx-side', role: 'complementary' });
panel.append(main, side);
const view = () => ({ sort: 'new', grouped: true, compact: false, shut: [], ...get('transfersView', {}) });
const look = (changes) => { set('transfersView', { ...view(), ...changes }); draw(); };
const SORTS = { new: 'Newest first', name: 'Name A to Z', size: 'Largest first' };
const STATUS = [['all', 'All'], ['run', 'In progress'], ['bad', 'Needs attention'], ['missing', 'Not on device'], ['done', 'Completed'], ['drive', 'Changed in Drive']];

function render() {
  const all = files(), byId = new Map(all.map((f) => [f.id, f])), stopped = held(), paused = allPaused(), shown = view();
  const have = all.filter((f) => offline.has(f.id));
  const busy = busyIds().filter((id) => byId.has(id));
  const pausedIds = Object.keys(stopped).filter((id) => stopped[id].state === 'paused' && byId.has(id) && !offline.has(id));
  const bad = [...failed.keys()].filter((id) => byId.has(id) && !offline.has(id) && !busy.includes(id));
  const current = busy.find((id) => progress.has(id));
  const ups = [...uploads.values()].filter((u) => u.state === 'queued' || u.state === 'active').length;
  const queued = api.pending();
  button.lastChild.textContent = ups ? `${ups} ↑` : busy.length && !paused ? `${busy.length} · ${Math.round((progress.get(current)?.fraction || 0) * 100)}%` : !navigator.onLine && queued.items.length ? `${queued.items.length} ⇅` : '';
  if (panel.hidden) return;

  const ids = new Map(all.map((f) => [f.name, f.id]));
  bars = [];
  // One card: cover, title, status line, tags, then progress and its stages while it moves.
  const card = (name, note, actions, extra = {}) => {
    const [title, author] = split(name);
    const { state = '', fraction, read, tags = [], stages, step } = extra;
    const text = el('div', { className: 'tx-text' }, el('strong', { textContent: title, title: clean(name) }),
      el('span', { className: 'tx-note', textContent: note }),
      el('div', { className: 'tx-tags' }, ...[author, ...tags].filter(Boolean).map((t) => el('span', { textContent: t }))));
    if (fraction !== undefined) {
      const fill = el('i', { style: `width:${Math.min(100, fraction * 100)}%` });
      const label = el('span', { textContent: `${Math.floor(fraction * 100)}%` });
      if (read) bars.push({ fill, label, read });
      text.append(el('div', { className: 'tx-line' }, el('div', { className: 'tx-bar' }, fill), label));
    }
    if (stages) text.append(el('div', { className: 'tx-stages' }, ...stages.map((t, i) => el('span', { textContent: t, className: i < step ? 'past' : i === step ? 'on' : '' }))));
    return el('li', { className: `tx-card ${state}` }, thumb(ids.get(name), title), text, el('div', { className: 'tx-actions' }, ...actions));
  };

  const first = (id) => { queue = queue.filter((x) => x !== id); queue.splice(progress.has(queue[0]) ? 1 : 0, 0, id); set('queue', queue); draw(); pump(); };
  const download = (id) => {
    const f = byId.get(id), p = progress.get(id), tags = [`PDF · ${size(f.size)}`];
    const cancel = tool('close', 'Cancel', () => stop([id], 'cancelled'), 'danger');
    if (stopped[id]) return card(f.name, `Paused at ${size(f.size * stopped[id].fraction)}`, [tool('play', 'Resume', () => resume(id)), cancel], { state: 'paused', fraction: stopped[id].fraction, tags });
    if (bad.includes(id)) return card(f.name, `Failed: ${failed.get(id)}`, [tool('retry', 'Retry', () => resume(id)), tool('close', 'Dismiss', () => stop([id], 'cancelled'), 'danger')], { state: 'failed', tags });
    const moving = p && !paused;
    const note = moving ? [p.rate > 0 ? `${size(p.rate * f.size)}/s` : '', p.rate > 0 ? left((1 - p.fraction) / p.rate) : ''].filter(Boolean).join(' · ') || 'Downloading'
      : !navigator.onLine ? 'Waiting for internet' : paused ? 'Paused' : 'Queued';
    return card(f.name, note, [...(!moving && queue.includes(id) && queue[0] !== id ? [tool('top', 'Download next', () => first(id))] : []),
      ...(paused ? [] : [tool('pause', 'Pause', () => stop([id], 'paused'))]), cancel],
      { state: moving ? 'active' : 'waiting', tags, ...(moving ? { fraction: estimate(id, f.size, 'down'), read: () => estimate(id, f.size, 'down'), stages: ['Queued', 'Downloading', 'Saving'], step: p.fraction >= 1 ? 2 : 1 } : {}) });
  };
  const drop = (file) => { window.cancelledUploads ||= new Set(); window.cancelledUploads.add(file); uploads.delete(file); draw(); };
  const upload = ([file, u]) => {
    const tags = [`PDF · ${size(file.size)}`];
    if (u.state === 'duplicate') return card(file.name, `Not uploaded. ${u.error}`, [tool('close', 'Dismiss', () => { uploads.delete(file); draw(); })], { state: 'paused', tags: ['Duplicate', ...tags] });
    if (u.state === 'failed') return card(file.name, `Upload failed: ${u.error}`, [tool('retry', 'Retry', () => { uploads.delete(file); window.uploadFiles([file]); }), tool('close', 'Dismiss', () => { uploads.delete(file); draw(); }, 'danger')], { state: 'failed', tags });
    const moving = u.state === 'active';
    const note = moving ? [`${size(file.size)}`, u.rate > 0 ? `${size(u.rate)}/s` : '', u.rate > 0 ? left((file.size - u.sent) / u.rate) : ''].filter(Boolean).join(' · ') : 'Waiting to upload';
    return card(file.name, note, [tool('close', 'Cancel', () => drop(file), 'danger')],
      { state: moving ? 'active' : 'waiting', tags, ...(moving ? { fraction: estimate(file, file.size, 'up'), read: () => estimate(file, file.size, 'up'), stages: ['Queued', 'Uploading', 'Finishing'], step: u.sent >= file.size ? 2 : 1 } : {}) });
  };

  // Groups for the chosen direction. An entry carries what sorting and searching need.
  const query = ($('#search')?.value || '').trim().toLowerCase();
  const log = get('activity', []);
  const entry = (name, bytes, make) => ({ name: clean(name), bytes: bytes || 0, make });
  const WORDS = { Added: 'Added in Drive', Uploaded: 'Uploaded', Removed: 'Removed from Drive', Renamed: 'Renamed in Drive', Restored: 'Restored in Drive', Downloaded: 'Downloaded' };
  const past = (types) => log.filter((a) => types.includes(a.type)).map((a) => entry(a.name, a.size, () => card(a.name, `${WORDS[a.type]} · ${when(a.at)}`,
    offline.has(a.id) && byId.has(a.id) ? [tool('open', 'Open', () => lib.open(a.id))] : [], { state: a.type === 'Removed' ? 'failed' : 'done', tags: a.size ? [`PDF · ${size(a.size)}`] : [] })));
  const forget = (types) => { set('activity', get('activity', []).filter((a) => !types.includes(a.type))); draw(); };
  const fromId = (id) => entry(byId.get(id).name, byId.get(id).size, () => download(id));
  const fromUpload = ([file, u]) => entry(file.name, file.size, () => upload([file, u]));

  const ordered = [...busy.filter((id) => progress.has(id)), ...queue.filter((id) => busy.includes(id) && !progress.has(id)), ...busy.filter((id) => !progress.has(id) && !queue.includes(id)), ...pausedIds];
  const idle = all.filter((f) => !offline.has(f.id) && !ordered.includes(f.id) && !bad.includes(f.id));
  const sending = [...uploads].filter(([, u]) => u.state === 'queued' || u.state === 'active').sort((a, c) => (c[1].state === 'active') - (a[1].state === 'active'));
  const broken = [...uploads].filter(([, u]) => u.state === 'failed' || u.state === 'duplicate');

  const act = (text, onclick) => el('button', { type: 'button', textContent: text, onclick });
  const resumable = paused || (!busy.length && pausedIds.length);
  const downloadAll = () => { set('downloadsPaused', false); enqueue(idle.map((f) => f.id)); };
  const groups = way === 'down' ? [
    { key: 'run', title: 'In progress', items: ordered.map(fromId), actions: [resumable ? act('Resume', resumeAll) : act('Pause', pauseAll), act('Cancel', () => stop(ordered, 'cancelled'))] },
    { key: 'bad', title: 'Needs attention', items: bad.map(fromId), actions: [act('Retry all', () => { set('downloadsPaused', false); enqueue(bad); }), act('Dismiss', () => stop(bad, 'cancelled'))] },
    { key: 'missing', title: 'Not on device', items: idle.map((f) => entry(f.name, f.size, () => card(f.name, 'Only in Drive', [tool('down', 'Download', () => resume(f.id))], { tags: [`PDF · ${size(f.size)}`] }))), actions: [act('Download all', downloadAll)] },
    { key: 'done', title: 'Completed', items: past(['Downloaded']), actions: [act('Clear', () => forget(['Downloaded']))] },
    { key: 'drive', title: 'Changed in Drive', items: past(['Added', 'Removed', 'Renamed', 'Restored']), actions: [act('Clear', () => forget(['Added', 'Removed', 'Renamed', 'Restored']))] },
  ] : [
    { key: 'run', title: 'In progress', items: [...sending.map(fromUpload), ...queued.items.map((q) => entry(q.name, 0, () => card(q.name,
      !navigator.onLine ? 'Saved on this device, waiting for internet' : queued.retryAt > Date.now() ? `Retrying in ${Math.ceil((queued.retryAt - Date.now()) / 1000)} s` : 'Syncing shortly', [], { state: 'waiting', tags: q.what })))],
      actions: [...(queued.items.length ? [act('Sync now', () => api.syncNow())] : []), ...(sending.length ? [act('Cancel', () => sending.forEach(([file]) => drop(file)))] : [])] },
    { key: 'bad', title: 'Needs attention', items: broken.map(fromUpload), actions: [act('Dismiss', () => { broken.forEach(([file]) => uploads.delete(file)); draw(); })] },
    { key: 'done', title: 'Completed', items: past(['Uploaded']), actions: [act('Clear', () => forget(['Uploaded']))] },
  ];
  if (only !== 'all' && !groups.some((g) => g.key === only)) only = 'all';
  const counts = { all: groups.reduce((n, g) => n + g.items.length, 0), ...Object.fromEntries(groups.map((g) => [g.key, g.items.length])) };

  const order = (items) => (shown.sort === 'name' ? [...items].sort((a, c) => a.name.localeCompare(c.name)) : shown.sort === 'size' ? [...items].sort((a, c) => c.bytes - a.bytes) : items);
  const visible = groups.filter((g) => only === 'all' || g.key === only).map((g) => ({ ...g, list: order(g.items.filter((x) => !query || x.name.toLowerCase().includes(query))) })).filter((g) => g.list.length);
  const cards = (items) => el('ul', { className: 'tx-list' }, ...items.map((x) => x.make()));
  const section = (g) => {
    const key = `${way}.${g.key}`, shut = shown.shut.includes(key);
    const toggle = el('button', { type: 'button', className: `tx-toggle${shut ? ' shut' : ''}`, onclick: () => look({ shut: shut ? shown.shut.filter((k) => k !== key) : [...shown.shut, key] }) }, icon('chev'), el('span', { textContent: g.title }), el('b', { textContent: g.list.length }));
    toggle.setAttribute('aria-expanded', String(!shut));
    return el('section', {}, el('div', { className: 'tx-head' }, toggle, el('div', { className: 'tx-tools' }, ...g.actions)), ...(shut ? [] : [cards(g.list)]));
  };
  const nothing = el('div', { className: 'tx-empty' }, icon(query ? 'close' : 'check'), el('strong', { textContent: query ? 'No matches' : 'All caught up' }),
    el('p', { textContent: query ? 'Nothing here matches your search.' : way === 'up' ? 'Drop PDFs or folders anywhere to upload them.' : 'No downloads to show.' }));

  const busyCount = { down: ordered.length, up: sending.length + queued.items.length };
  const switcher = el('nav', { className: 'tx-tabs', ariaLabel: 'Transfer direction' }, ...[['down', 'Downloads'], ['up', 'Uploads']].map(([key, label]) => {
    const b = el('button', { type: 'button', className: way === key ? 'on' : '', onclick: () => { way = key; main.scrollTop = 0; draw(); } }, icon(key), label, el('b', { textContent: busyCount[key] }));
    b.setAttribute('aria-pressed', String(way === key));
    return b;
  }));
  main.className = `tx-main${shown.compact ? ' compact' : ''}`;
  main.replaceChildren(switcher, ...(!visible.length ? [nothing] : shown.grouped ? visible.map(section) : [cards(visible.flatMap((g) => g.list))]));

  const block = (title, ...kids) => el('div', { className: `tx-block ${title.toLowerCase()}` }, el('h3', { textContent: title }), ...kids);
  const total = all.reduce((n, f) => n + f.size, 0), saved = have.reduce((n, f) => n + f.size, 0);
  const sorts = Object.keys(SORTS);
  const auto = el('input', { type: 'checkbox', role: 'switch', checked: get('autoDownload', false), onchange: (e) => set('autoDownload', e.target.checked) });
  const finished = way === 'down' ? ['Downloaded', 'Added', 'Removed', 'Renamed', 'Restored'] : ['Uploaded'];
  side.replaceChildren(
    block('Status', el('div', { className: 'tx-status' }, ...STATUS.filter(([key]) => key in counts).map(([key, label]) => {
      const b = el('button', { type: 'button', className: `${key}${only === key ? ' on' : ''}`, onclick: () => { only = key; main.scrollTop = 0; draw(); } }, el('span', { textContent: label }), el('b', { textContent: counts[key] }));
      return b;
    }))),
    block('Organize',
      el('button', { type: 'button', className: 'tx-wide', textContent: shown.grouped ? 'Group by status' : 'No grouping', onclick: () => look({ grouped: !shown.grouped }) }),
      el('button', { type: 'button', className: 'tx-wide', textContent: SORTS[shown.sort], onclick: () => look({ sort: sorts[(sorts.indexOf(shown.sort) + 1) % sorts.length] }) })),
    block('View', el('div', { className: 'tx-pair' }, act('Expand all', () => look({ shut: [] })), act(shown.compact ? 'Full view' : 'Compact view', () => look({ compact: !shown.compact })))),
    block('Library',
      el('small', { textContent: `${have.length} of ${all.length} books on this device · ${size(saved)} of ${size(total)}` }),
      el('label', { className: 'tx-auto' }, el('span', { textContent: 'Auto-download new books' }), auto),
      el('div', { className: 'tx-pair' }, act('Check Drive', () => api.checkDrive()), ...(window.desktop?.mirror ? [act('Open folder', () => window.desktop.mirror.open())] : [])),
      el('small', { textContent: checked ? `Drive checked ${clock(checked)}` : 'Checking Drive…' })),
    el('div', { className: 'tx-foot' },
      act(window.dupes?.count() ? `Review duplicates (${window.dupes.count()})` : 'Find duplicates', () => window.dupes.open()),
      ...(way === 'down' && (ordered.length || paused) ? [act(resumable ? 'Resume all' : 'Pause all', resumable ? resumeAll : pauseAll)] : []),
      act('Clear finished', () => forget(finished))));

  const count = busyCount.down + busyCount.up + bad.length + broken.length;
  $('#viewSub').textContent = count ? `${count} in queue` : `${have.length} of ${all.length} on device`;
}

addEventListener('download', async (e) => {
  const { id, state, fraction, error } = e.detail;
  if (state === 'active') {
    if (held()[id]) release([id]); // asked for again, for example by opening the book
    failed.delete(id);
    progress.set(id, measure(id, fraction));
    confirm(id, fraction * (e.detail.size || 0), 'down');
  } else {
    flights.delete(id);
    progress.delete(id);
    if (state === 'done') { release([id]); planned.delete(id); offline = await api.offlineIds(); window.shelf?.refreshOffline(); }
    else if (error && !/cancel|network/i.test(error)) failed.set(id, error);
  }
  draw();
});
addEventListener('upload-item', (e) => {
  const { file, ...item } = e.detail;
  if (item.state === 'active') confirm(file, item.sent, 'up'); else flights.delete(file);
  if (item.state === 'cancelled') uploads.delete(file); else {
    const at = Date.now();
    const seen = item.state === 'active' ? [...(uploads.get(file)?.seen || []), [at, item.sent]].filter(([t], i, all) => at - t < 20000 || i >= all.length - 2) : [];
    const [t0, b0] = seen[0] || [at, 0];
    uploads.set(file, { ...item, seen, rate: at > t0 ? ((item.sent - b0) * 1000) / (at - t0) : 0 });
  }
  draw();
});
addEventListener('mirror-plan', async (e) => {
  planned.clear(); e.detail.forEach((id) => planned.add(id)); draw();
  offline = await api.offlineIds(); // the folder may already hold books
  window.shelf?.refreshOffline();
  draw();
});
addEventListener('drive-checked', () => { checked = Date.now(); draw(); });
addEventListener('drive-activity', async (e) => {
  offline = await api.offlineIds(); // fresh uploads are already saved here
  const added = e.detail.filter((a) => a.type === 'Added' || a.type === 'Restored').map((a) => a.id);
  if (added.length) window.shelf?.toast(`${added.length} new ${added.length === 1 ? 'book' : 'books'} from Drive`);
  if (get('autoDownload', false)) enqueue(added); else draw();
});
for (const type of ['sync-queue', 'sync-state', 'online']) addEventListener(type, draw);
setInterval(() => { if (!panel.hidden && api.pending().items.length) draw(); }, 1000);
addEventListener('online', pump);
addEventListener('offline', draw);
addEventListener('settings-synced', draw);
addEventListener('transfers-open', async () => {
  // Open on whichever side is working.
  if (progress.size || queue.length) way = 'down';
  else if ([...uploads.values()].some((u) => u.state !== 'done')) way = 'up';
  offline = await api.offlineIds();
  draw();
});
$('#search').addEventListener('input', draw);
document.addEventListener('rendered', draw);
api.offlineIds().then((ids) => { offline = ids; draw(); pump(); });
