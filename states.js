// Reading states: add, rename, recolor, reorder or delete any of them; one always remains.
// The ids unread, reading and done are what the app sets on its own, while those states exist.
// The starting set follows Getting Things Done. `limit` warns when a state holds too many.
export const DEFAULTS = [
  { id: 'unread', name: 'Inbox', color: '#6b8cff' },
  { id: 'next', name: 'Next', color: '#b18cff', limit: 5 },
  { id: 'reading', name: 'Reading', color: '#f2a65a', limit: 3 },
  { id: 'someday', name: 'Someday-Maybe', color: '#e0c04c' },
  { id: 'reference', name: 'Reference', color: '#4cc3e0' },
  { id: 'done', name: 'Finished', color: '#3fd0b6' },
  { id: 'dropped', name: 'Dropped', color: '#ff6b6b' }
];
export const states = () => {
  const saved = window.lib?.state.meta.books._config?.states;
  return saved?.length ? saved : DEFAULTS;
};
export const hasState = (id) => states().some((s) => s.id === id);
// A book whose state no longer exists shows in the first one.
// Books paused before the GTD set count as Someday; nothing is rewritten.
export const stateOf = (id) => (hasState(id) ? id : id === 'paused' && hasState('someday') ? 'someday' : states()[0].id);
const find = (id) => states().find((s) => s.id === stateOf(id));
export const stateName = (id) => find(id).name;
export const stateColor = (id) => find(id).color;
// A category keeps the colour you picked; otherwise one derived from its name.
const hex = (h, s, l) => `#${[0, 8, 4].map((n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }).join('')}`;
export const categoryColor = (name) => window.lib?.state.meta.books._config?.categoryColors?.[name]
  || hex([...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7), 0.7, 0.62);
