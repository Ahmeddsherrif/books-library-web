// Settings are the same on every device. They live in settings.json on Drive, next to library.json.
// Every write to a shared localStorage key is noticed here, so the code that changes a setting needs nothing extra.
// Per setting, the newest change wins. Sign-in, device name and caches stay on the device.
(() => {
  const P = 'bookslibrary.', VIEWS = `${P}views`;
  const KEYS = ['theme', 'zoom', 'view', 'flow', 'dimOn', 'dimLevel', 'bl_logs_pick', 'bl_logs_range', 'bl_logs_limit', `${P}autoDownload`, `${P}trashDays`, `${P}hlNames`,
    // Where you are and how the screen is laid out.
    `${P}session`, 'sortBy', 'darkTheme', 'focus', 'spread', 'tabsHidden', 'sideHidden', 'sideOpen', 'sideTab'];
  const FIELDS = ['mode', 'filters', 'group', 'sort', 'dir', 'hidden', 'order', 'widths', 'closed', 'folded', 'tidy', 'gtd'];
  const shared = (key) => KEYS.includes(key) || key.startsWith(`${P}fold.`);
  const set = Storage.prototype.setItem;
  const read = (key, d) => { try { return JSON.parse(localStorage.getItem(P + key)) ?? d; } catch { return d; } };
  const write = (key, v) => set.call(localStorage, P + key, JSON.stringify(v));
  const parse = (text) => { try { return JSON.parse(text) || {}; } catch { return {}; } };
  let applying = false, timer = 0, busy = false, again = false, unsupported = false, last = 0;

  function changed(name, value) {
    if (applying) return;
    write('settingsDirty', { ...read('settingsDirty', {}), [name]: [value, Date.now()] });
    clearTimeout(timer);
    timer = setTimeout(sync, 3000); // a pinch or Ctrl + scroll zoom changes many times: send the last one
  }
  Storage.prototype.setItem = function (key, value) {
    if (this !== localStorage) return set.call(this, key, value);
    const before = this.getItem(key), text = String(value);
    set.call(this, key, text);
    if (before === text) return;
    if (key === VIEWS) {
      const was = parse(before), now = parse(text);
      for (const f of FIELDS) if (f in now && JSON.stringify(was[f]) !== JSON.stringify(now[f])) changed(`views.${f}`, JSON.stringify(now[f]));
    } else if (shared(key)) changed(key, text);
  };

  function snapshot() {
    const out = {};
    for (const key of Object.keys(localStorage)) if (shared(key)) out[key] = localStorage.getItem(key);
    const views = parse(localStorage.getItem(VIEWS));
    for (const f of FIELDS) if (f in views) out[`views.${f}`] = JSON.stringify(views[f]);
    return out;
  }
  // Writes what came from Drive and tells the screens to read it again.
  function apply(values) {
    const pending = read('settingsDirty', {}), views = parse(localStorage.getItem(VIEWS)), local = snapshot();
    const names = [];
    for (const [name, value] of Object.entries(values)) {
      if (pending[name] || local[name] === value || typeof value !== 'string') continue;
      if (name.startsWith('views.')) {
        const f = name.slice(6);
        if (!FIELDS.includes(f)) continue;
        try { views[f] = JSON.parse(value); } catch { continue; }
      } else if (shared(name)) set.call(localStorage, name, value);
      else continue;
      names.push(name);
    }
    if (!names.length) return;
    if (names.some((n) => n.startsWith('views.'))) set.call(localStorage, VIEWS, JSON.stringify(views));
    applying = true; // screens saving what they were just given is not a new change
    try { dispatchEvent(new CustomEvent('settings-synced', { detail: names })); } finally { applying = false; }
  }

  async function sync() {
    if (unsupported || !navigator.onLine || !window.api?.settings) return;
    if (busy) { again = true; return; }
    busy = true;
    last = Date.now();
    try {
      // The first time, Drive wins: this device only adds the settings Drive does not have yet.
      const joined = read('settingsJoined', false), sent = read('settingsDirty', {});
      const r = await window.api.settings({ since: joined ? read('settingsRev', 0) : 0, now: Date.now(), changes: joined ? sent : {}, seed: joined ? undefined : snapshot() });
      if (r) {
        const pending = read('settingsDirty', {});
        for (const [name, entry] of Object.entries(sent)) if (JSON.stringify(pending[name]) === JSON.stringify(entry)) delete pending[name];
        write('settingsDirty', pending);
        if (r.values) apply(r.values);
        write('settingsRev', r.rev);
        write('settingsJoined', true);
      }
    } catch (e) {
      if (/Unknown action/i.test(e.message)) unsupported = true; // Code.gs is not redeployed yet
    }
    busy = false;
    if (again) { again = false; sync(); }
  }

  // Closing the app: send what has not left yet.
  addEventListener('pagehide', () => {
    const changes = read('settingsDirty', {});
    if (navigator.onLine && read('settingsJoined', false) && Object.keys(changes).length) window.api?.settings?.({ since: read('settingsRev', 0), now: Date.now(), changes }, true)?.catch(() => {});
  });
  addEventListener('load', sync);
  addEventListener('online', sync);
  addEventListener('sync-now', sync);
  // Focus and visibility fire together; one look is enough unless something is waiting to go.
  const peek = () => { if (Object.keys(read('settingsDirty', {})).length || Date.now() - last > 10000) sync(); };
  addEventListener('focus', peek);
  addEventListener('drive-checked', () => { if (!read('settingsJoined', false)) sync(); });
  document.addEventListener('visibilitychange', peek); // send when leaving, fetch when returning
  // Changed settings leave within 30 s. News is fetched every 5 minutes, and on opening or returning to the app.
  setInterval(() => {
    const unsent = Object.keys(read('settingsDirty', {})).length > 0;
    if ((unsent || !document.hidden) && Date.now() - last >= (unsent ? 29000 : 299000)) sync();
  }, 5000);
})();
