// Downloads page: what is downloading now, what is and is not on this device, and what changed in Drive.
const api = window.api, lib = window.lib;
const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const get = (k, d) => { try { return JSON.parse(localStorage.getItem(`bookslibrary.${k}`)) ?? d; } catch { return d; } };
const set = (k, v) => localStorage.setItem(`bookslibrary.${k}`, JSON.stringify(v));
let queue = get('queue', []), running = false, checked = 0, offline = new Set(), tab = 'missing';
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
button.onclick = async () => { window.pages.show('sync'); offline = await api.offlineIds(); draw(); };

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
  for (const id of ids) { hold(id, state); api.cancel(id); if (state === 'cancelled') api.discard(id); progress.delete(id); failed.delete(id); planned.delete(id); }
  queue = queue.filter((id) => !ids.includes(id));
  set('queue', queue);
  draw();
}
const busyIds = () => [...new Set([...progress.keys(), ...queue, ...planned])].filter((id) => !held()[id] && !offline.has(id));
function pauseAll() { set('downloadsPaused', true); for (const id of progress.keys()) api.cancel(id); progress.clear(); draw(); }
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

// Live speeds in bytes per second, sampled once a second for the graphs.
const history = { down: [], up: [] }, peak = { down: 0, up: 0 };
const speeds = () => ({
  down: allPaused() ? 0 : [...progress].reduce((n, [id, p]) => n + p.rate * (files().find((f) => f.id === id)?.size || 0), 0),
  up: [...uploads.values()].reduce((n, u) => n + (u.state === 'active' ? u.rate || 0 : 0), 0),
});
setInterval(() => {
  const now = speeds(), moving = progress.size || [...uploads.values()].some((u) => u.state === 'active');
  if (!moving && ![...history.down, ...history.up].some(Boolean)) return;
  for (const way of ['down', 'up']) {
    history[way] = [...history[way], now[way]].slice(-60);
    peak[way] = moving ? Math.max(peak[way], now[way]) : 0;
  }
  if (!panel.hidden) draw();
}, 1000);
function graph(values) {
  const top = Math.max(1, ...values), pad = [...Array(60 - values.length).fill(0), ...values];
  const line = pad.map((v, i) => `${i ? 'L' : 'M'}${((i / 59) * 300).toFixed(1)} ${(46 - (v / top) * 42).toFixed(1)}`).join('');
  const box = el('div', { className: 'sp-graph' });
  box.innerHTML = `<svg viewBox="0 0 300 48" preserveAspectRatio="none" aria-hidden="true"><path class="area" d="${line}L300 48L0 48Z"/><path class="line" d="${line}"/></svg>`;
  return box;
}

let frame = 0;
function draw() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(render);
}
function render() {
  const all = files(), byId = new Map(all.map((f) => [f.id, f])), stopped = held(), paused = allPaused();
  const have = all.filter((f) => offline.has(f.id));
  const busy = busyIds().filter((id) => byId.has(id));
  const pausedIds = Object.keys(stopped).filter((id) => stopped[id].state === 'paused' && byId.has(id) && !offline.has(id));
  const bad = [...failed.keys()].filter((id) => byId.has(id) && !offline.has(id) && !busy.includes(id));
  const current = busy.find((id) => progress.has(id));
  const ups = [...uploads.values()].filter((u) => u.state === 'queued' || u.state === 'active').length;
  button.lastChild.textContent = ups ? `${ups} ↑` : busy.length && !paused ? `${busy.length} · ${Math.round((progress.get(current)?.fraction || 0) * 100)}%` : '';
  if (panel.hidden) return;

  const total = all.reduce((n, f) => n + f.size, 0), saved = have.reduce((n, f) => n + f.size, 0);
  const partial = [...progress].reduce((n, [id, p]) => n + (offline.has(id) ? 0 : (byId.get(id)?.size || 0) * p.fraction), 0);
  const percent = total ? Math.floor(((saved + partial) / total) * 100) : 0;

  const bar = (value, state) => el('div', { className: `dl-bar ${state}` }, el('i', { style: `width:${Math.min(100, value * 100)}%` }));
  const row = (name, note, actions, extra = {}) => {
    const [title, author] = split(name);
    return el('li', { className: extra.state || '' },
      ...(extra.dir ? [el('span', { className: `dl-dir ${extra.dir}`, title: extra.dir === 'up' ? 'Upload' : 'Download', textContent: extra.dir === 'up' ? '↑' : '↓' })] : []),
      el('div', { className: 'dl-text' }, el('strong', { textContent: title, title: clean(name) }),
        el('small', { textContent: [author, note].filter(Boolean).join(' · ') }),
        ...(extra.fraction === undefined ? [] : [el('div', { className: 'dl-line' }, bar(extra.fraction, extra.state), el('b', { textContent: `${Math.floor(extra.fraction * 100)}%` }))])),
      el('div', { className: 'dl-actions' }, ...actions));
  };

  // Downloading now, then waiting, then paused and failed.
  const transfer = (id) => {
    const f = byId.get(id), p = progress.get(id);
    if (stopped[id]) return row(f.name, `Paused · ${size(f.size * stopped[id].fraction)} of ${size(f.size)}`,
      [act('Resume', () => resume(id), 'primary'), act('Cancel', () => stop([id], 'cancelled'), 'quiet')], { dir: 'down', state: 'paused', fraction: stopped[id].fraction });
    if (failed.has(id) && !busy.includes(id)) return row(f.name, `Failed: ${failed.get(id)}`,
      [act('Retry', () => resume(id), 'primary'), act('Dismiss', () => stop([id], 'cancelled'), 'quiet')], { dir: 'down', state: 'failed' });
    let note = !navigator.onLine ? 'Waiting for internet' : paused ? 'Paused' : 'Waiting';
    if (p && !paused) note = [`${size(f.size * p.fraction)} of ${size(f.size)}`, p.rate > 0 ? `${size(p.rate * f.size)}/s` : '', p.rate > 0 ? left((1 - p.fraction) / p.rate) : ''].filter(Boolean).join(' · ');
    else note = `${note} · ${size(f.size)}`;
    return row(f.name, note, paused ? [act('Cancel', () => stop([id], 'cancelled'), 'quiet')]
      : [act('Pause', () => stop([id], 'paused')), act('Cancel', () => stop([id], 'cancelled'), 'quiet')],
      { dir: 'down', state: p && !paused ? 'active' : 'waiting', fraction: p?.fraction ?? (p ? 0 : undefined) });
  };
  const ordered = [...busy.filter((id) => progress.has(id)), ...busy.filter((id) => !progress.has(id)), ...pausedIds, ...bad];

  // Everything not yet on this device, including what is queued, paused or failed.
  const sending = [...uploads].filter(([, u]) => u.state !== 'done');
  sending.sort((a, b) => (b[1].state === 'active') - (a[1].state === 'active'));
  const sent = [...uploads].filter(([, u]) => u.state === 'done').reverse();
  const drop = (file) => { window.cancelledUploads ||= new Set(); window.cancelledUploads.add(file); uploads.delete(file); draw(); };
  const upload = ([file, u]) => (u.state === 'failed'
    ? row(file.name, `Upload failed: ${u.error}`, [act('Retry', () => { uploads.delete(file); window.uploadFiles([file]); }, 'primary'), act('Dismiss', () => { uploads.delete(file); draw(); }, 'quiet')], { dir: 'up', state: 'failed' })
    : row(file.name, u.state === 'active' ? [`${size(u.sent)} of ${size(file.size)}`, u.rate > 0 ? `${size(u.rate)}/s` : '', u.rate > 0 ? left((file.size - u.sent) / u.rate) : ''].filter(Boolean).join(' · ') : `Waiting to upload · ${size(file.size)}`, [act('Cancel', () => drop(file), 'quiet')],
      { dir: 'up', state: u.state === 'active' ? 'active' : 'waiting', fraction: u.state === 'active' ? u.sent / (file.size || 1) : undefined }));
  const count = ordered.length + sending.length;

  const now = speeds();
  const speedCard = (way, title, remaining, waiting) => {
    const rate = now[way];
    return el('div', { className: `pcard sp-card ${way}` },
      el('div', { className: 'sp-top' }, el('span', { className: `dl-dir ${way}`, textContent: way === 'up' ? '↑' : '↓' }), el('small', { textContent: title })),
      el('strong', { textContent: rate ? `${size(rate)}/s` : waiting ? 'Waiting' : 'Idle' }),
      el('small', { textContent: waiting ? [`${waiting} ${waiting === 1 ? 'file' : 'files'}`, `${size(remaining)} left`, rate ? left(remaining / rate) : '', peak[way] ? `peak ${size(peak[way])}/s` : ''].filter(Boolean).join(' · ') : 'Nothing in the queue' }),
      graph(history[way]));
  };
  const downLeft = busy.reduce((n, id) => n + byId.get(id).size * (1 - (progress.get(id)?.fraction || 0)), 0);
  const going = sending.filter(([, u]) => u.state !== 'failed');
  const upLeft = going.reduce((n, [f, u]) => n + f.size - (u.sent || 0), 0);

  const missing = all.filter((f) => !offline.has(f.id));
  const idle = missing.filter((f) => !ordered.includes(f.id));
  const pending = (id) => (stopped[id] ? 'Paused' : bad.includes(id) ? 'Failed' : progress.has(id) && !paused ? 'Downloading' : 'Queued');
  const canReveal = Boolean(window.desktop?.mirror?.reveal);
  const onDevice = (f) => row(f.name, size(f.size), [act('Open', () => lib.open(f.id), 'primary'),
    canReveal ? act('Show in folder', () => window.desktop.mirror.reveal(f.id))
      : act('Remove', async () => { await api.removeOffline(f.id); offline = await api.offlineIds(); window.shelf?.refreshOffline(); draw(); }, 'quiet')]);

  const words = { Added: 'Added in Drive', Removed: 'Removed from Drive', Renamed: 'Renamed in Drive', Restored: 'Restored in Drive', Downloaded: 'Saved to this device' };
  const dayName = (t) => {
    const d = new Date(t).toDateString();
    return d === new Date().toDateString() ? 'Today' : d === new Date(Date.now() - 864e5).toDateString() ? 'Yesterday' : new Date(t).toLocaleDateString([], { month: 'long', day: 'numeric' });
  };
  const days = new Map();
  for (const a of get('activity', [])) days.set(dayName(a.at), [...(days.get(dayName(a.at)) || []), a]);
  const activity = [...days].flatMap(([day, list]) => [el('h3', { textContent: day }), el('ul', { className: 'pcard' }, ...list.map((a) =>
    row(a.name, `${words[a.type] || a.type} · ${new Date(a.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
      offline.has(a.id) && byId.has(a.id) ? [act('Open', () => lib.open(a.id))] : [])))]);

  const list = (rows, empty) => (rows.length ? el('ul', { className: 'pcard' }, ...rows) : el('p', { className: 'pcard empty', textContent: empty }));
  const tabs = [['missing', 'Not downloaded', missing.length], ['device', 'On this device', have.length], ['uploads', 'Uploaded', sent.length], ['activity', 'Activity']];
  const auto = el('input', { type: 'checkbox', checked: get('autoDownload', false), onchange: (e) => set('autoDownload', e.target.checked) });

  panel.replaceChildren(
    el('div', { className: 'dl-head' },
      el('div', {}, el('h2', { textContent: 'Transfers' }), el('p', { textContent: checked ? `Drive checked at ${new Date(checked).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Checking Drive…' })),
      el('div', { className: 'dl-actions' }, act('Check Drive', () => api.checkDrive()),
        ...(window.desktop?.mirror ? [act('Open folder', () => window.desktop.mirror.open())] : []))),
    el('div', { className: 'sp-grid' }, speedCard('down', 'Download speed', downLeft, paused ? 0 : busy.length), speedCard('up', 'Upload speed', upLeft, going.length)),
    el('div', { className: 'pcard dl-drop' },
      el('span', { className: 'dl-dir up', textContent: '↑' }),
      el('div', { className: 'dl-text' }, el('strong', { textContent: 'Drop PDFs or a folder here' }), el('small', { textContent: 'They upload to your Drive folder.' })),
      act('Add PDFs', () => lib.addBooks(), 'primary')),
    el('div', { className: 'pcard dl-summary' },
      el('div', { className: 'dl-figures' }, el('span', { className: 'dl-big', textContent: `${percent}%` }),
        el('span', {}, el('strong', { textContent: `${have.length} of ${all.length} books on this device` }), el('small', { textContent: `${size(saved + partial)} of ${size(total)}` }))),
      bar(percent / 100, paused ? 'paused' : 'active'),
      el('label', {}, auto, ' Download new books automatically')),
    ...(count ? [
      el('div', { className: 'dl-title' }, el('h3', { textContent: `In progress (${count})` }),
        el('div', { className: 'dl-actions' }, ...(ordered.length ? [paused || (!busy.length && pausedIds.length) ? act('Resume all', resumeAll, 'primary') : act('Pause all', pauseAll),
          ...(bad.length ? [act('Retry failed', () => { set('downloadsPaused', false); enqueue(bad); })] : []),
          act('Cancel downloads', () => stop(ordered, 'cancelled'), 'quiet')] : []))),
      el('ul', { className: 'pcard' }, ...sending.map(upload), ...ordered.map(transfer))] : []),
    el('div', { className: 'dl-title' },
      el('div', { className: 'dl-tabs' }, ...tabs.map(([key, label, n]) => act(n === undefined ? label : `${label} (${n})`, () => { tab = key; draw(); }, tab === key ? 'on' : ''))),
      el('div', { className: 'dl-actions' },
        ...(tab === 'missing' && idle.length ? [act(`Download all (${size(idle.reduce((n, f) => n + f.size, 0))})`, () => { set('downloadsPaused', false); enqueue(idle.map((f) => f.id)); }, 'primary')] : []),
        ...(tab === 'activity' && activity.length ? [act('Clear', () => { set('activity', []); draw(); }, 'quiet')] : []))),
    ...(tab === 'missing' ? [list(missing.map((f) => (ordered.includes(f.id) ? row(f.name, `${pending(f.id)} · ${size(f.size)}`, []) : row(f.name, size(f.size), [act('Download', () => resume(f.id), 'primary')]))), 'Every book is on this device.')]
      : tab === 'uploads' ? [list(sent.map(([file]) => row(file.name, `Uploaded · ${size(file.size)}`, [], { dir: 'up' })), 'Files you upload show here until you close the app.')]
      : tab === 'device' ? [list(have.map(onDevice), 'No books saved on this device yet.')]
      : activity.length ? activity : [el('p', { className: 'pcard empty', textContent: 'Changes in Drive and finished downloads show here.' })]));
}

addEventListener('download', async (e) => {
  const { id, state, fraction, error } = e.detail;
  if (state === 'active') {
    if (held()[id]) release([id]); // asked for again, for example by opening the book
    failed.delete(id);
    progress.set(id, measure(id, fraction));
  } else {
    progress.delete(id);
    if (state === 'done') { release([id]); planned.delete(id); offline = await api.offlineIds(); window.shelf?.refreshOffline(); }
    else if (error && !/cancel|network/i.test(error)) failed.set(id, error);
  }
  draw();
});
addEventListener('upload-item', (e) => {
  const { file, ...item } = e.detail;
  if (item.state === 'cancelled') uploads.delete(file); else {
    const at = Date.now();
    const seen = item.state === 'active' ? [...(uploads.get(file)?.seen || []), [at, item.sent]].filter(([t], i, all) => at - t < 20000 || i >= all.length - 2) : [];
    const [t0, b0] = seen[0] || [at, 0];
    uploads.set(file, { ...item, seen, rate: at > t0 ? ((item.sent - b0) * 1000) / (at - t0) : 0 });
  }
  draw();
});
addEventListener('mirror-plan', (e) => { planned.clear(); e.detail.forEach((id) => planned.add(id)); draw(); });
addEventListener('drive-checked', () => { checked = Date.now(); draw(); });
addEventListener('drive-activity', (e) => {
  const added = e.detail.filter((a) => a.type === 'Added' || a.type === 'Restored').map((a) => a.id);
  if (added.length) window.shelf?.toast(`${added.length} new ${added.length === 1 ? 'book' : 'books'} from Drive`);
  if (get('autoDownload', false)) enqueue(added); else draw();
});
addEventListener('online', pump);
addEventListener('offline', draw);
addEventListener('settings-synced', draw);
api.offlineIds().then((ids) => { offline = ids; draw(); pump(); });
