// The Achievements screen, drawn into the pause menu (this world's tracker) and the title screen
// (the installation's record only). Every row comes from viewRows(); text goes in with
// textContent only, since world names are the player's own text.
import { viewRows, GROUPS } from './achievements.js';

const GROUP_KEYS = new Map([...GROUPS.map(([key, title]) => [title, key]), ['Mods', 'mods']]);

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/**
 * Fills `root` with the count line and, per group, a heading and its rows. `record` is the
 * installation's record (readRecord()); `tracker` the open world's, or null on the title screen.
 */
export function renderAchievements(root, { record, tracker = null }) {
  const view = viewRows(record, tracker);
  const count = el('p', 'ach-count', `${view.earned} of ${view.total}${tracker ? ' in this world' : ''}`);
  const parts = [count];
  for (const group of view.groups) {
    const key = GROUP_KEYS.get(group.title) || 'mods';
    const list = el('div', 'ach-list');
    for (const r of group.rows) {
      const row = el('div', `ach-row ${r.state}`);
      row.dataset.id = r.id;
      const badge = el('i', `ach-badge g-${key}`);
      badge.setAttribute('aria-hidden', 'true');
      const words = el('div', 'ach-words');
      const name = el('b', 'ach-name', r.name);
      if (r.tag) name.append(' ', el('span', 'ach-tag', r.tag));
      words.append(name, el('span', 'ach-text', r.text));
      row.append(badge, words);
      list.append(row);
    }
    parts.push(el('h3', `ach-group g-${key}`, group.title), list);
  }
  root.replaceChildren(...parts);
  root.scrollTop = 0;
  return view;
}
