(() => {
// iPad and phone: hold = right-click menu, hold then move = drag, and no Safari zoom.
const HOLD = '[data-id].card, [data-id].hero, #views [data-id], #categories .navbtn, #tags .navbtn, #statuses .navbtn, #filters .navbtn, #thumbs [data-thumb], #bookmarks li, #outline li, #highlightsPage .hl-card:not(.editing), #cardsPage .hl-card, #hlList li[data-page], .hl-slide';
const stop = (e) => e.preventDefault();
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, stop, { passive: false });
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
const css = document.createElement('style');
css.textContent = `html,body{touch-action:pan-x pan-y;-webkit-text-size-adjust:100%;text-size-adjust:100%;overscroll-behavior:none}
@media (pointer:coarse){input,select,textarea{font-size:16px!important}
${HOLD}{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none;-webkit-user-drag:none}}
.touch-ghost{position:fixed;z-index:9999;pointer-events:none;opacity:.85;margin:0}`;
document.head.append(css);

let s = null, touching = false;
const fire = (node, type, data) => { const e = new Event(type, { bubbles: true, cancelable: true }); Object.defineProperty(e, 'dataTransfer', { value: data }); node.dispatchEvent(e); return e; };
const under = (x, y) => document.elementFromPoint(x, y) || document.body;
function reset() {
  if (!s) return;
  clearTimeout(s.timer); clearInterval(s.scroller); s.ghost?.remove(); s = null;
}
document.addEventListener('touchstart', (e) => {
  touching = true;
  reset();
  const t = e.target, item = t.closest?.(HOLD);
  if (e.touches.length !== 1 || !item || t.closest('input, select, textarea, .ctx, .grip, .grip2, .drag')) return;
  if (item.draggable) { item.draggable = false; item.dataset.drags = '1'; }
  const { clientX: x, clientY: y } = e.touches[0];
  s = { item, target: t, x, y, px: x, py: y };
  s.timer = setTimeout(() => { s.armed = true; navigator.vibrate?.(15); }, 420);
}, { capture: true, passive: true });

document.addEventListener('touchmove', (e) => {
  if (!s) return;
  const { clientX: x, clientY: y } = e.touches[0];
  const far = Math.hypot(x - s.x, y - s.y) > 10;
  if (!s.armed) { if (far) reset(); return; } // an ordinary scroll
  e.preventDefault();
  s.px = x; s.py = y;
  if (!s.mode) {
    if (!far) return;
    if (s.item.dataset.drags || s.item.matches('.card, .hero, #views [data-id], #categories .navbtn')) {
      const store = {};
      s.data = { types: ['text/plain'], files: [], setData: (k, v) => { store[k] = v; }, getData: (k) => store[k] || '' };
      s.mode = 'dnd';
      fire(s.item, 'dragstart', s.data);
      const box = s.item.getBoundingClientRect();
      s.ghost = s.item.cloneNode(true);
      s.ghost.removeAttribute('data-id');
      s.ghost.classList.add('touch-ghost');
      s.ghost.style.width = `${Math.min(box.width, 180)}px`;
      document.body.append(s.ghost);
      s.scroller = setInterval(() => {
        const step = s.py < 70 ? -14 : s.py > innerHeight - 70 ? 14 : 0;
        if (!step) return;
        let n = under(s.px, s.py);
        while (n && !(n.scrollHeight > n.clientHeight && /auto|scroll/.test(getComputedStyle(n).overflowY))) n = n.parentElement;
        (n || document.scrollingElement).scrollTop += step;
      }, 30);
    } else return;
  }
  {
    s.ghost.style.left = `${x - 40}px`; s.ghost.style.top = `${y - 40}px`;
    fire(under(x, y), 'dragover', s.data);
  }
}, { capture: true, passive: false });

function end(e) {
  touching = e.touches.length > 0;
  if (!s) return;
  if (s.armed) {
    if (e.cancelable) e.preventDefault(); // no click after a hold
    const cancelled = e.type === 'touchcancel';
    if (s.mode === 'dnd') {
      if (!cancelled) fire(under(s.px, s.py), 'drop', s.data);
      fire(s.item, 'dragend', s.data);
    } else if (!cancelled) s.target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: s.x, clientY: s.y }));
  }
  reset();
}
document.addEventListener('touchend', end, { capture: true, passive: false });
document.addEventListener('touchcancel', end, { capture: true, passive: false });
// Android fires its own menu on a long press; ours is the one that counts.
window.addEventListener('contextmenu', (e) => { if (e.isTrusted && touching && e.target.closest?.(HOLD)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
})();
