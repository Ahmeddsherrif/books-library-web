// What Sync Hub's logs.js expects from its host app, plus the log store for Books Library.
const $ = (s) => document.querySelector(s);
const IC={
  sliders:'<path d="M4 6h9"/><path d="M17 6h3"/><circle cx="15" cy="6" r="2"/><path d="M4 12h3"/><path d="M11 12h9"/><circle cx="9" cy="12" r="2"/><path d="M4 18h11"/><path d="M19 18h1"/><circle cx="17" cy="18" r="2"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert:'<path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>',
  panel:'<rect x="3" y="4" width="18" height="16" rx="3.5"/><path d="M9.5 4v16"/>',
  more:'<circle cx="12" cy="5" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="12" cy="19" r="1.2"/>',
  wand:'<path d="m15 4 1 2 2 1-2 1-1 2-1-2-2-1 2-1Z"/><path d="m4 20 11-11"/><path d="M18 14l.6 1.4L20 16l-1.4.6L18 18l-.6-1.4L16 16l1.4-.6Z"/>',
  tune:'<path d="M4 7h10"/><path d="M18 7h2"/><circle cx="16" cy="7" r="2"/><path d="M4 17h2"/><path d="M10 17h10"/><circle cx="8" cy="17" r="2"/>',
  journal:'<path d="M7 3h11v18H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 8h6M9 12h6M9 16h4"/>',
  term:'<path d="m5 8 4 4-4 4"/><path d="M12 17h7"/>',
  fold:'<path d="m7 5 5 5 5-5"/><path d="m7 19 5-5 5 5"/>',
  unfold:'<path d="m7 9 5-5 5 5"/><path d="m7 15 5 5 5-5"/>',
  copy:'<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  edit:'<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  pin:'<path d="M12 17v5"/><path d="M9 3h6l-1 7 3 3v2H7v-2l3-3Z"/>',
  dl:'<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
  code:'<path d="m8 8-4 4 4 4"/><path d="m16 8 4 4-4 4"/><path d="m14 5-4 14"/>',
  mic:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/>',
  x:'<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  sync:'<path d="M21 12a9 9 0 0 0-15.5-6.2L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 15.5 6.2L21 16"/><path d="M16 16h5v5"/>',
  gear:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
  search:'<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  paste:'<path d="M9 4h6v3H9z"/><path d="M15 5.5h2a2 2 0 0 1 2 2V20a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7.5a2 2 0 0 1 2-2h2"/>',
  upload:'<path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M5 20h14"/>',
  folder:'<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  plus:'<path d="M12 5v14"/><path d="M5 12h14"/>',
  expand:'<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/>',
  check:'<path d="m5 12 5 5 9-10"/>',
  hub:'<path d="M4 4h16v10h-4l-2 3h-4l-2-3H4Z"/><path d="M4 18v2h16v-2"/>',
  drive:'<path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 8.5a4.5 4.5 0 0 1-.5 9.5Z"/>',
  fsync:'<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M9.5 14.5a3 3 0 0 1 5-1.2l.5.7"/><path d="M15 11.5V14h-2.5"/>',
  text:'<path d="M5 6h14"/><path d="M5 12h14"/><path d="M5 18h9"/>',
  image:'<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="1.7"/><path d="m21 16-5-5-8 8"/>',
  file:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/>',
  lock:'<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  tray:'<path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5 5h14l2 8v6H3v-6Z"/>',
  chev:'<path d="m9 6 6 6-6 6"/>',
  archive:'<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8"/><path d="M10 12h4"/>',
  back:'<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',
  trash:'<path d="M4 7h16"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="m6 7 1 13h10l1-13"/><path d="M9 7V4h6v3"/>',
  page:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="M9 13h6"/><path d="M9 17h4"/>',
  rich:'<path d="M4 5h16v11H10l-4 4v-4H4Z"/><path d="M8 9h8"/><path d="M8 12h5"/>',
  down:'<path d="m6 9 6 6 6-6"/>',
  up:'<path d="M9 14 4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>',
  pause:'<path d="M7 4h3v16H7z"/><path d="M14 4h3v16h-3z"/>',
  play:'<path d="m8 5 12 7-12 7z"/>',
  eye:'<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff:'<path d="m3 3 18 18"/><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.9 5.2A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a15.7 15.7 0 0 1-3.2 4.1"/><path d="M6.6 6.6C3.6 8.5 2 12 2 12s3.5 7 10 7c1.2 0 2.3-.2 3.3-.6"/>',
  group:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  sort:'<path d="M7 4v16"/><path d="m3 16 4 4 4-4"/><path d="M17 20V4"/><path d="m13 8 4-4 4 4"/>',
  link:'<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  power:'<path d="M12 3v9"/><path d="M6.4 6.4a8 8 0 1 0 11.2 0"/>',
  keys:'<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M7 14h10"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon:'<path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z"/>',
  monitor:'<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  palette:'<path d="M12 3a9 9 0 1 0 0 18h1.5a2 2 0 0 0 1.4-3.4 1.8 1.8 0 0 1 1.3-3.1H18a3 3 0 0 0 3-3A8.5 8.5 0 0 0 12 3Z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7.5" r="1"/><circle cx="15" cy="8" r="1"/>',
};
const icon=(n,s=16)=>{const w=document.createElement('span');w.className='ic';w.innerHTML=`<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${IC[n]||''}</svg>`;return w};
function el(t,a={},...k){const e=document.createElement(t);for(const[x,v]of Object.entries(a)){if(x==='class')e.className=v;else if(x.startsWith('on'))e.addEventListener(x.slice(2),v);else if(v!==false&&v!=null)e.setAttribute(x,v)}k.flat().forEach(c=>c!=null&&c!==false&&e.append(c));return e}
const LOG_KEY = 'bookslibrary.log';
let logStore = [];
try { logStore = JSON.parse(localStorage.getItem(LOG_KEY)) || []; } catch { /* start empty */ }
let logTimer;
// Retention: entries older than the chosen days go, then the oldest until the log fits the chosen size.
const keep = (key, fallback) => Number(localStorage.getItem(key)) || fallback;
function prune() {
  const cutoff = Date.now() - keep('bookslibrary.logDays', 30) * 864e5;
  let room = keep('bookslibrary.logMb', 2) * 1048576, from = logStore.length;
  while (from > 0) {
    const entry = logStore[from - 1];
    room -= JSON.stringify(entry).length + 1;
    if (room < 0 || Date.parse(entry.time) < cutoff) break;
    from--;
  }
  if (from) logStore.splice(0, from);
}
window.pruneLogs = () => { prune(); flushLog(); };
const flushLog = () => {
  prune();
  clearTimeout(logTimer);
  logTimer = null;
  try { localStorage.setItem(LOG_KEY, JSON.stringify(logStore)); }
  catch { logStore = logStore.slice(-1000); }
};
window.log = (level, kind, message) => {
  logStore.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, time: new Date().toISOString(), level, source: window.device.name, kind, message: String(message) });
  logTimer ||= setTimeout(flushLog, 300);
};
addEventListener('pagehide', flushLog);

const S = { view: 'books', selected: new Set() };
const SET = { log_retention_days: 0, connected: false };
const GATE = { ok: true };
const ACT_LABELS = {};
const redact = (text) => String(text).replace(/https:\/\/script\.google\.com\/\S+/g, '[web app link]');
const desk = {
  writeLog: (m) => window.log('ERROR', 'system', m),
  readLogs: async (n) => ({ entries: logStore.slice(-n), truncated: logStore.length > n }),
  clearLogs: async () => { logStore = []; flushLog(); return { removed: 1 }; },
  clipWrite: ({ text }) => navigator.clipboard.writeText(text),
  openLogFolder: async () => {}, call: async () => ({})
};
function toast(text) {
  const node = el('div', { class: 'toast', role: 'status' }, text);
  document.body.append(node);
  setTimeout(() => node.remove(), 2600);
}
const ask = async ({ title, msg }) => await window.sure(`${title}\n\n${msg}`);
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
function triggerDownload(blob, name) {
  const link = el('a', { href: URL.createObjectURL(blob), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
const dlg = { close() {} };
const openCfg = async () => {}, sdTab = () => {};
function render() {
  const on = S.view === 'logs';
  $('#library').classList.toggle('show-logs', on);
  $('#library').classList.remove('nav-open');
  $('#logs').hidden = !on;
  $('#open-logs').classList.toggle('on', on);
}
window.hideLogs = () => { S.view = 'books'; render(); };
document.querySelectorAll('#logs [data-ic]').forEach((n) => n.prepend(icon(n.dataset.ic, +n.dataset.size || 16)));
$('#open-logs').prepend(icon('journal', 20));
window.log('INFO', 'system', 'App started');
