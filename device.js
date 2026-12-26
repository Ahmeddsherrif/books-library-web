// Who this device is: a stable id, a detected name (hostname on the PC, model and browser on the web) and the name you give it.
(() => {
  let id = localStorage.getItem('bookslibrary.device');
  if (!id) localStorage.setItem('bookslibrary.device', (id = Math.random().toString(36).slice(2, 10)));
  const ua = navigator.userAgent;
  const iPad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const system = /Android/.test(ua) ? 'Android' : /iPhone/.test(ua) ? 'iOS' : iPad ? 'iPadOS' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Unknown system';
  const form = iPad || (/Android/.test(ua) && !/Mobile/.test(ua)) ? 'tablet' : /Mobi|iPhone/.test(ua) ? 'phone' : 'computer';
  const browser = /Edg/.test(ua) ? 'Edge' : /OPR/.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'browser';
  // A website cannot read the hostname, so part of the id keeps two similar devices apart.
  const webName = (model) => `${model || (/iPhone/.test(ua) ? 'iPhone' : iPad ? 'iPad' : `${system} ${form}`)} ${browser} ${id.slice(-4).toUpperCase()}`;
  const stored = (key) => localStorage.getItem(`bookslibrary.${key}`) || '';
  const device = window.device = {
    id,
    user: stored('deviceUser'),
    get custom() { return stored('deviceName'); },
    get auto() { return stored('autoName') || webName(); },
    get name() { return this.custom || this.auto; },
    get kind() { return stored('deviceKind') || `${system} ${form} · ${window.desktop ? 'desktop app' : browser}`; },
    rename(value) {
      const name = value.trim().slice(0, 40);
      if (name) localStorage.setItem('bookslibrary.deviceName', name); else localStorage.removeItem('bookslibrary.deviceName');
      dispatchEvent(new Event('device-name'));
    }
  };
  async function detect() {
    let auto, kind;
    if (window.desktop?.info) {
      const info = await window.desktop.info();
      auto = info.host;
      kind = `${info.os} · desktop app`;
      device.user = info.user;
      localStorage.setItem('bookslibrary.deviceUser', info.user);
    } else {
      const data = await navigator.userAgentData?.getHighEntropyValues(['model']).catch(() => null);
      auto = webName(data?.model);
      kind = `${system} ${form} · ${browser}`;
    }
    if (auto) localStorage.setItem('bookslibrary.autoName', auto.slice(0, 40));
    localStorage.setItem('bookslibrary.deviceKind', kind);
    dispatchEvent(new Event('device-name'));
  }
  detect().catch(() => { /* the fallback name stays */ });
})();
