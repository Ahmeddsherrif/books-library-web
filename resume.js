// Desktop only: Chromium writes localStorage to disk lazily, so ask for it right after every change.
if (window.desktop?.flush) {
  let timer = 0;
  for (const name of ['setItem', 'removeItem']) {
    const real = Storage.prototype[name];
    Storage.prototype[name] = function (...args) {
      real.apply(this, args);
      if (!timer) timer = setTimeout(() => { timer = 0; window.desktop.flush(); }, 50);
    };
  }
}
