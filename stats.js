// The Statistics page: totals, activity, reading habits and per-book detail (dates and places are in History).
const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.flat(Infinity).filter((k) => k != null && k !== false)); return n; };
const day = (at) => new Date(at).toLocaleDateString('en-CA');
const noon = (key) => new Date(`${key}T12:00:00`);
const back = (n) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - n); return day(d); };
const fmt = (s) => (s < 60 ? `${Math.round(s)}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`);
const time = (at) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const nice = (key, long) => key === back(0) ? 'Today' : key === back(1) ? 'Yesterday'
  : noon(key).toLocaleDateString([], { weekday: long ? 'long' : 'short', day: 'numeric', month: 'short', year: key.slice(0, 4) === back(0).slice(0, 4) ? undefined : 'numeric' });
const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
const hue = (text) => ([...text].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7) * 137) % 360; // spreads similar names apart
const colored = (node, id) => { node.style.setProperty('--h', hue(id)); return node; };
const size = (node, prop, value) => { node.style[prop] = value; return node; };
const RANGES = [['7', '7 days', 7], ['30', '30 days', 30], ['90', '90 days', 90], ['365', '1 year', 365], ['all', 'All time', 0]];
const view = { range: '30', book: '', device: '', rows: 30 };
const unfolded = new Set(['Activity', 'Devices', 'Reading log']); // the other sections open on demand
let drawn = ''; // bars animate when the page opens or the range changes, not on every sync

/* ---------- hover card ---------- */
const tip = h('div', { className: 'st-tip', role: 'tooltip', hidden: true });
document.body.append(tip);
const tips = new WeakMap(); // element -> [heading, ...[label, value] or plain lines]
const hint = (node, ...lines) => { tips.set(node, lines); node.setAttribute('aria-label', lines.map((l) => [l].flat().join(' ')).join(', ')); return node; };
const hideTip = () => { tip.hidden = true; };
function showTip(node, x, y) {
  const [head, ...rest] = tips.get(node);
  tip.replaceChildren(h('strong', { textContent: head }), ...rest.filter(Boolean).map((l) => (Array.isArray(l)
    ? h('div', {}, h('span', { textContent: l[0] }), h('b', { textContent: l[1] })) : h('p', { textContent: l }))));
  tip.hidden = false;
  tip.style.left = `${Math.max(8, Math.min(x - tip.offsetWidth / 2, innerWidth - tip.offsetWidth - 8))}px`;
  tip.style.top = `${y - tip.offsetHeight - 14 < 8 ? y + 18 : y - tip.offsetHeight - 14}px`;
}
const target = (e) => { let n = e.target; while (n && !tips.has(n)) n = n.parentElement; return n; };
document.addEventListener('pointermove', (e) => { const n = target(e); n ? showTip(n, e.clientX, e.clientY) : hideTip(); });
document.addEventListener('focusin', (e) => { const n = target(e); if (n) { const r = n.getBoundingClientRect(); showTip(n, r.left + r.width / 2, r.top); } });
document.addEventListener('focusout', hideTip);
document.addEventListener('scroll', hideTip, true);
document.addEventListener('click', (e) => { if (e.target.closest('#library aside, header')) hideTip(); });

export function renderStats(root, { all, records, devices, redraw, open }) {
  hideTip();
  const books = new Map(all.map((b) => [b.file.id, b]));
  const title = (id) => books.get(id)?.title || 'Removed book';
  // One entry per day and book (all history), plus sessions (with clock times) from all devices.
  const totals = new Map();
  const sessions = [];
  for (const record of records) {
    const device = record.device;
    for (const [d, entry] of Object.entries(record.days || {})) for (const [id, s] of Object.entries(entry)) totals.set(`${d}|${id}|${device}`, (totals.get(`${d}|${id}|${device}`) || 0) + s);
    for (const [start, end, secs, id, p0, p1] of record.sessions || []) sessions.push({ start: start * 1000, end: end * 1000, secs, id, p0, p1, device, day: day(start * 1000) });
  }
  const entries = [...totals].map(([k, secs]) => { const [d, id, device] = k.split('|'); return { day: d, id, device, secs }; });
  const deviceName = (id) => `${devices[id]?.name || `Device ${id.slice(-4).toUpperCase()}`}${id === window.device.id ? ' (this device)' : ''}`;
  const span = RANGES.find((r) => r[0] === view.range)[2];
  const from = span ? back(span - 1) : entries.map((e) => e.day).sort()[0] || back(0);
  const mine = (x) => (!view.book || x.id === view.book) && (!view.device || x.device === view.device);
  const inRange = (x) => x.day >= from && mine(x);
  const now = entries.filter(inRange), runs = sessions.filter(inRange).sort((a, b) => b.start - a.start);
  const perDay = new Map();
  for (const e of entries.filter(mine)) perDay.set(e.day, (perDay.get(e.day) || 0) + e.secs);
  const set = (changes) => { Object.assign(view, changes); redraw(); };

  // Everything known about some days, for the hover cards.
  const about = (keys) => {
    const wanted = new Set(keys), list = entries.filter((e) => wanted.has(e.day) && mine(e)), played = sessions.filter((x) => wanted.has(x.day) && mine(x));
    const secs = sum(list, (e) => e.secs);
    if (!secs) return ['No reading'];
    const per = new Map();
    for (const e of list) per.set(e.id, (per.get(e.id) || 0) + e.secs);
    const ranked = [...per].sort((a, b) => b[1] - a[1]), pages = sum(played, (x) => Math.max(0, (x.p1 || 0) - (x.p0 || 0)));
    return [['Time', fmt(secs)], played.length > 0 && ['Sessions', played.length],
      played.length > 0 && ['Between', `${time(Math.min(...played.map((x) => x.start)))} – ${time(Math.max(...played.map((x) => x.end)))}`],
      pages > 0 && ['Pages advanced', pages], ...ranked.slice(0, 3).map(([id, n]) => [title(id).slice(0, 34), fmt(n)]),
      ranked.length > 3 && `+${ranked.length - 3} more books`];
  };

  /* ---------- totals ---------- */
  const total = sum(now, (e) => e.secs), active = new Set(now.map((e) => e.day)).size;
  const before = span ? sum(entries.filter((e) => mine(e) && e.day < from && e.day >= back(span * 2 - 1)), (e) => e.secs) : 0;
  let streak = 0, best = 0, run = 0, last = null;
  while (perDay.has(back(streak + (perDay.has(back(0)) ? 0 : 1)))) streak++;
  for (const d of [...perDay.keys()].sort()) {
    run = last && Math.round((noon(d) - noon(last)) / 864e5) === 1 ? run + 1 : 1;
    best = Math.max(best, run); last = d;
  }
  const pages = sum(runs, (s) => Math.max(0, (s.p1 || 0) - (s.p0 || 0)));
  const longest = runs.reduce((m, s) => Math.max(m, s.secs), 0);
  const change = before ? Math.round(((total - before) / before) * 100) : null;
  const card = (label, value, note, tone) => h('div', { className: 'st-kpi' }, h('small', { textContent: label }), h('b', { textContent: value }), h('span', { textContent: note, className: tone || '' }));
  const kpis = h('div', { className: 'st-kpis' },
    card('Reading time', fmt(total), change === null ? `${active} active ${active === 1 ? 'day' : 'days'}` : `${change >= 0 ? '▲' : '▼'} ${Math.abs(change)}% vs previous period`, change === null ? '' : change >= 0 ? 'up' : 'down'),
    card('Average per active day', fmt(active ? total / active : 0), `${active}${span ? ` of ${span}` : ''} days read`),
    card('Sessions', runs.length, runs.length ? `avg ${fmt(sum(runs, (s) => s.secs) / runs.length)} · longest ${fmt(longest)}` : 'None recorded yet'),
    card('Current streak', `${streak} ${streak === 1 ? 'day' : 'days'}`, `best ${best}`),
    card('Pages advanced', pages, pages && runs.length ? `${Math.round(pages / Math.max(1 / 60, sum(runs, (s) => s.secs) / 3600))} per hour` : 'from recorded sessions'),
    card('Books', new Set(now.map((e) => e.id)).size, `${all.filter((b) => b.status === 'done').length} finished overall`));

  const panel = (name, note, ...kids) => h('details', { className: 'st-card', open: unfolded.has(name), ontoggle: (e) => {
    unfolded[e.target.open ? 'add' : 'delete'](name);
    const cal = e.target.querySelector('.st-cal');
    if (e.target.open && cal) cal.parentNode.scrollLeft = cal.parentNode.scrollWidth;
  } }, h('summary', {}, h('h3', { textContent: name }), h('small', { textContent: note })), kids);

  /* ---------- activity ---------- */
  const days = [];
  const count = Math.max(7, Math.round((noon(back(0)) - noon(from)) / 864e5) + 1);
  for (let i = count - 1; i >= 0; i--) days.push(back(i));
  const step = count > 90 ? 7 : 1, buckets = [];
  for (let end = days.length; end > 0; end -= step) {
    const keys = days.slice(Math.max(0, end - step), end);
    buckets.unshift({ keys, secs: sum(keys, (d) => perDay.get(d) || 0) });
  }
  const top = Math.max(60, ...buckets.map((b) => b.secs));
  const chart = h('div', { className: 'st-chart' },
    h('div', { className: 'st-y' }, [1, 0.5, 0].map((f) => h('span', { textContent: f ? fmt(top * f) : '0' }))),
    h('div', { className: 'st-bars' }, buckets.map((b, i) => {
      const head = step > 1 ? `Week of ${nice(b.keys[0])}` : nice(b.keys[0], true);
      return hint(h('button', {},
        colored(size(size(h('i'), 'height', `${(b.secs / top) * 100}%`), 'animationDelay', `${(i / buckets.length) * 0.25}s`), '')), head, ...about(b.keys));
    })),
    h('div', { className: 'st-x' }, [0, Math.floor(buckets.length / 2), buckets.length - 1].map((i) => h('span', { textContent: nice(buckets[i].keys[0]) }))));

  /* ---------- calendar: the last 53 weeks ---------- */
  const offset = noon(back(0)).getDay(), cells = [];
  for (let i = 52 * 7 + offset; i >= 0; i--) cells.push(back(i));
  const peak = Math.max(1, ...cells.map((d) => perDay.get(d) || 0));
  const level = (s) => (s ? Math.min(4, 1 + Math.floor((s / peak) * 3.99)) : 0);
  const months = [];
  for (let col = 0, last = -3; col < 53; col++) {
    const first = noon(cells[col * 7]);
    if (first.getDate() <= 7 && col - last >= 3 && col <= 50) {
      months.push(size(h('span', { textContent: first.toLocaleDateString([], { month: 'short' }) }), 'gridColumn', `${col + 1} / span 3`));
      last = col;
    }
  }
  const short = (i) => new Date(2023, 0, 1 + i).toLocaleDateString([], { weekday: 'short' });
  const heat = h('div', { className: 'st-cal' },
    h('div', { className: 'st-months' }, months),
    h('div', { className: 'st-wd' }, Array.from({ length: 7 }, (_, i) => h('span', { textContent: i % 2 ? short(i) : '' }))),
    h('div', { className: 'st-heat' }, cells.map((d) => hint(h('button', { className: `l${level(perDay.get(d))}` }), nice(d, true), ...about([d])))),
    h('div', { className: 'st-legend' }, h('span', { textContent: `${cells.filter((d) => perDay.has(d)).length} days with reading` }), h('span', { className: 'spacer' }),
      h('span', { textContent: 'Less' }), [0, 1, 2, 3, 4].map((n) => h('i', { className: `l${n}` })), h('span', { textContent: 'More' })));

  /* ---------- habits ---------- */
  const hours = Array(24).fill(0), week = Array(7).fill(0);
  for (const s of runs) {
    // Spread a session over the clock hours it covered.
    const length = Math.max(1, s.end - s.start);
    for (let at = s.start; at < s.end;) {
      const next = Math.min(s.end, new Date(at).setMinutes(60, 0, 0));
      hours[new Date(at).getHours()] += (s.secs * (next - at)) / length;
      at = next;
    }
  }
  for (const e of now) week[noon(e.day).getDay()] += e.secs;
  const columns = (values, labels, heads, extra, empty) => {
    const max = Math.max(1, ...values), whole = sum(values, (v) => v);
    if (!whole) return h('p', { className: 'st-empty', textContent: empty });
    return h('div', { className: 'st-cols' }, values.map((v, i) => hint(h('div', { tabIndex: 0 },
      h('span', {}, size(size(h('i', { className: v === max ? 'peak' : '' }), 'height', `${(v / max) * 100}%`), 'animationDelay', `${(i / values.length) * 0.25}s`)), h('small', { textContent: labels[i] })),
      heads[i], ['Time', fmt(v)], ['Share', `${Math.round((v / whole) * 100)}%`], ...extra(i))));
  };
  const clockLabel = (i) => new Date(2020, 0, 1, i).toLocaleTimeString([], { hour: 'numeric' });
  const names = Array.from({ length: 7 }, (_, i) => new Date(2023, 0, 1 + i).toLocaleDateString([], { weekday: 'short' }));
  const peakHour = hours.indexOf(Math.max(...hours)), peakDay = week.indexOf(Math.max(...week));

  const bookChip = (id) => h('button', { className: 'st-book', title: 'Show only this book', onclick: () => set({ book: id }) }, colored(h('i'), id), h('span', { textContent: title(id) }));

  /* ---------- who read: devices, then every sitting ---------- */
  const inSpan = (x) => x.day >= from && (!view.book || x.id === view.book);
  const everyone = entries.filter(inSpan), whole = sum(everyone, (e) => e.secs);
  const perDevice = [...new Set(everyone.map((e) => e.device))].map((id) => {
    const list = everyone.filter((e) => e.device === id), played = sessions.filter((s) => s.device === id && inSpan(s));
    return { id, secs: sum(list, (e) => e.secs), days: new Set(list.map((e) => e.day)).size, sessions: played.length,
      pages: sum(played, (s) => Math.max(0, (s.p1 || 0) - (s.p0 || 0))), last: Math.max(0, ...played.map((s) => s.end)) };
  }).sort((a, b) => b.secs - a.secs);
  const deviceChip = (id) => h('button', { className: 'st-book', title: 'Show only this device', onclick: () => set({ device: id, rows: 30 }) }, colored(h('i'), id), h('span', { textContent: deviceName(id) }));
  const when = (at) => `${nice(day(at))}, ${time(at)}`;
  const item = (head, ...lines) => h('div', { className: 'st-item' }, head, lines.filter(Boolean).map((t) => h('small', { textContent: t })));
  const count1 = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const deviceList = perDevice.map((r) => item(deviceChip(r.id),
    `${fmt(r.secs)} (${whole ? Math.round((r.secs / whole) * 100) : 0}%) · ${count1(r.sessions, 'session')} · ${count1(r.days, 'day')} · ${count1(r.pages, 'page')}`,
    [devices[r.id]?.kind, devices[r.id]?.user, r.last ? `last read ${when(r.last)}` : ''].filter(Boolean).join(' · ')));
  const log = runs.slice(0, view.rows).map((s) => item(bookChip(s.id),
    [`${nice(s.day)}, ${time(s.start)} – ${time(s.end)}`, fmt(s.secs), s.p1 ? (s.p1 !== s.p0 ? `pages ${s.p0} → ${s.p1}` : `page ${s.p1}`) : ''].filter(Boolean).join(' · '),
    deviceName(s.device)));

  /* ---------- books, categories, labels ---------- */
  const rows = [...new Set(now.map((e) => e.id))].map((id) => {
    const list = now.filter((e) => e.id === id), played = runs.filter((s) => s.id === id);
    return { id, b: books.get(id), secs: sum(list, (e) => e.secs), days: new Set(list.map((e) => e.day)).size, sessions: played.length,
      pages: sum(played, (s) => Math.max(0, (s.p1 || 0) - (s.p0 || 0))), first: list.map((e) => e.day).sort()[0], last: list.map((e) => e.day).sort().at(-1) };
  }).sort((a, b) => b.secs - a.secs);
  const bookList = rows.map((r) => item(h('div', {}, bookChip(r.id), r.b && h('button', { className: 'st-open', textContent: 'Open', onclick: () => open(r.id) })),
    `${fmt(r.secs)} (${total ? Math.round((r.secs / total) * 100) : 0}%) · ${count1(r.sessions, 'session')} · ${count1(r.days, 'day')} · ${count1(r.pages, 'page')}`,
    `${fmt(r.secs / r.days)} per day · ${nice(r.first)} to ${nice(r.last)} · ${r.b?.pages ? Math.round((r.b.page / r.b.pages) * 100) : 0}% read`));
  const shares = (keys) => {
    const out = new Map();
    for (const e of now) { const b = books.get(e.id); for (const k of keys(b)) out.set(k, (out.get(k) || 0) + e.secs); }
    const list = [...out].sort((a, b) => b[1] - a[1]);
    return list.length ? list.slice(0, 10).map(([name, s]) => h('div', { className: 'st-share' }, h('span', { textContent: name, title: name }),
      h('div', { className: 'st-meter' }, colored(size(h('i'), 'width', `${(s / list[0][1]) * 100}%`), name)), h('b', { textContent: fmt(s) }),
      h('small', { textContent: `${total ? Math.round((s / total) * 100) : 0}%` }))) : h('p', { className: 'muted', textContent: 'Nothing in this period.' });
  };

  const exportCsv = () => {
    const quote = (v) => `"${String(v ?? '').replace(/^(?=[=+@-])/, "'").replace(/"/g, '""')}"`;
    const out = [['date', 'start', 'end', 'minutes', 'book', 'from_page', 'to_page', 'device', 'device_type', 'user'],
      ...runs.map((s) => [s.day, time(s.start), time(s.end), (s.secs / 60).toFixed(1), title(s.id), s.p0, s.p1, devices[s.device]?.name || deviceName(s.device), devices[s.device]?.kind, devices[s.device]?.user])];
    const link = h('a', { href: URL.createObjectURL(new Blob(['\ufeff', out.map((r) => r.map(quote).join(',')).join('\r\n')], { type: 'text/csv' })), download: `reading-timeline-${back(0)}.csv` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  const key = `${view.range}|${view.book}|${view.device}`, enter = !root.offsetParent || !root.firstChild || key !== drawn;
  drawn = key;
  root.replaceChildren(h('div', { className: enter ? 'st enter' : 'st' },
    h('div', { className: 'st-bar' },
      h('div', { className: 'st-ranges' }, RANGES.map(([v, label]) => h('button', { className: view.range === v ? 'on' : '', textContent: label, onclick: () => set({ range: v }) }))),
      view.book && h('button', { className: 'st-filter', textContent: `${title(view.book)}  ×`, onclick: () => set({ book: '' }) }),
      view.device && h('button', { className: 'st-filter', textContent: `${deviceName(view.device)}  ×`, onclick: () => set({ device: '', rows: 30 }) }),
      h('span', { className: 'spacer' }), h('button', { textContent: 'Export sessions', disabled: !runs.length, onclick: exportCsv })),
    kpis,
    panel('Activity', step > 1 ? 'Per week' : 'Per day. Hover for details.', chart),
    panel('Reading calendar', 'Last 12 months. Hover for details.', h('div', { className: 'st-scroll' }, heat)),
    h('div', { className: 'st' },
      panel('Time of day', runs.length ? `Most reading around ${clockLabel(peakHour)}` : '', columns(hours, hours.map((_, i) => (i % 6 ? '' : clockLabel(i))),
        hours.map((_, i) => `${clockLabel(i)} – ${clockLabel((i + 1) % 24)}`), (i) => [['Sessions started', runs.filter((x) => new Date(x.start).getHours() === i).length]],
        'No clock times yet. Sessions you read from now on appear here.')),
      panel('Day of week', total ? `${names[peakDay]} is your top day` : '', columns(week, names, names.map((_, i) => new Date(2023, 0, 1 + i).toLocaleDateString([], { weekday: 'long' })),
        (i) => { const n = new Set(now.filter((e) => noon(e.day).getDay() === i).map((e) => e.day)).size; return [['Days read', n], ['Average', fmt(n ? week[i] / n : 0)]]; },
        'Nothing read in this period.'))),
    panel('Devices', 'Click a device to see only its reading', perDevice.length ? deviceList : h('p', { className: 'muted', textContent: 'Nothing in this period.' })),
    panel('Reading log', 'What, when and on which device. Newest first.', runs.length ? log : h('p', { className: 'muted', textContent: 'No sessions in this period.' }),
      runs.length > view.rows && h('button', { className: 'st-more', textContent: `Show more (${runs.length - view.rows} left)`, onclick: () => set({ rows: view.rows + 100 }) })),
    panel('Books', 'Click a title to focus on it', rows.length ? bookList : h('p', { className: 'muted', textContent: 'Read a book to see it here.' })),
    h('div', { className: 'st' },
      panel('By category', 'Share of time', shares((b) => [b?.category || 'Uncategorized'])),
      panel('By label', 'A book counts in each of its labels', shares((b) => (b?.tags.length ? b.tags : ['No label']))))));
  const scroller = root.querySelector('.st-cal')?.parentNode;
  if (scroller) scroller.scrollLeft = scroller.scrollWidth;
}
