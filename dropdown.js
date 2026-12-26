// Styled menu for every <select>. The select keeps its value and change events; touch screens keep the native picker.
import { states, stateColor, categoryColor } from './states.js';
// The coloured drop-down shared by status and category.
const KINDS = { status: { color: stateColor, edit: 'Edit statuses…' }, category: { color: categoryColor, edit: 'Edit categories…' } };
export function pill(select, kind) {
  select.className = 'pill';
  select.dataset.kind = kind;
  select.style.setProperty('--c', select.value ? KINDS[kind].color(select.value) : 'var(--muted)');
  return select;
}
let menu = null, owner = null;
const close = (focus) => { if (!menu) return; menu.remove(); menu = null; if (focus && owner.isConnected) owner.focus(); };
function open(select) {
  close();
  owner = select;
  const all = [...select.options];
  const kind = select.dataset.kind || (all.every((o) => states().some((s) => s.id === o.value)) ? 'status' : ''); // colour the choices
  const list = Object.assign(document.createElement('div'), { className: 'dd-list', role: 'listbox' });
  menu = Object.assign(document.createElement('div'), { className: 'dd' });
  const pick = (value) => {
    const changed = value !== select.value;
    close(true);
    if (!changed) return;
    select.value = value;
    for (const type of ['input', 'change']) select.dispatchEvent(new Event(type, { bubbles: true }));
  };
  const draw = (q = '') => list.replaceChildren(...all.filter((o) => o.text.toLowerCase().includes(q)).map((o) => {
    const item = Object.assign(document.createElement('button'), { type: 'button', role: 'option', textContent: o.text, className: o.value === select.value ? 'on' : '', onclick: () => pick(o.value) });
    item.ariaSelected = String(o.value === select.value);
    if (kind && o.value) { item.classList.add('state'); item.style.setProperty('--c', KINDS[kind].color(o.value)); }
    return item;
  }));
  if (all.length > 8) menu.append(Object.assign(document.createElement('input'), { placeholder: 'Search', ariaLabel: 'Search options', oninput: (e) => draw(e.target.value.trim().toLowerCase()) }));
  menu.append(list);
  draw();
  if (select.dataset.kind) menu.append(Object.assign(document.createElement('button'), { type: 'button', className: 'dd-edit', textContent: KINDS[kind].edit, onclick: () => { close(); window.lib.manage(kind); } }));
  (select.closest('dialog') || document.body).append(menu); // a modal dialog hides anything outside it
  const box = select.getBoundingClientRect();
  menu.style.minWidth = `${Math.max(box.width, 170)}px`;
  const below = innerHeight - box.bottom - 12, up = below < Math.min(menu.offsetHeight, 220) && box.top > below;
  menu.style.maxHeight = `${Math.min(320, up ? box.top - 12 : below)}px`;
  menu.style.left = `${Math.max(8, Math.min(box.left, innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${up ? box.top - menu.offsetHeight - 6 : box.bottom + 6}px`;
  (menu.querySelector('input') || list.querySelector('.on') || list.firstChild)?.focus();
}
const custom = (t) => t.tagName === 'SELECT' && !t.disabled && !t.multiple && !matchMedia('(pointer: coarse)').matches;
document.addEventListener('mousedown', (e) => {
  if (menu?.contains(e.target)) return;
  const again = menu && e.target === owner;
  close();
  if (e.button === 0 && custom(e.target)) { e.preventDefault(); if (!again) open(e.target); }
}, true);
document.addEventListener('keydown', (e) => {
  if (!menu) {
    if (custom(e.target) && ['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); e.stopPropagation(); open(e.target); }
    return;
  }
  if (e.key === 'Tab') return close(true);
  const items = [...menu.querySelectorAll('[role=option], .dd-edit')], at = items.indexOf(document.activeElement);
  if (e.key === 'Escape') close(true);
  else if (e.key === 'ArrowDown') items[Math.min(at + 1, items.length - 1)]?.focus();
  else if (e.key === 'ArrowUp') items[Math.max(at - 1, 0)]?.focus();
  else if (e.key === 'Enter') (items[at] || items[0])?.click();
  else return void e.stopPropagation(); // typing in the search box must not trigger app shortcuts
  e.preventDefault();
  e.stopPropagation();
}, true);
addEventListener('scroll', (e) => { if (menu && !menu.contains(e.target)) close(); }, true);
addEventListener('resize', () => close());
