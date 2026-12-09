// The Settings screen, built from SETTINGS in settings.js: one tab per group, a
// control per setting, key rebinding, and resetting to defaults.
import { SETTINGS, TABS, KEY_ACTIONS, DEFAULT_KEYS, defaults, keyLabel, bindable, assignModKeys } from './settings.js';

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

/**
 * root: the element to fill.
 * opts.settings: the live settings object (changed in place).
 * opts.onChange(key): called after a setting changes (main.js applies and saves it).
 * opts.renderCustom(key, el): fills a 'custom' setting's area.
 * opts.live: { get(key), set(key, value) } for settings that aren't stored (fullscreen).
 * opts.modKeys(): mods' keys (mod API 1.4), [{ id, label, defaultKey }], listed under Mods.
 * Returns { refresh() } to redraw values changed elsewhere.
 */
export function buildSettingsScreen(root, opts) {
  const { settings, onChange, renderCustom, live } = opts;
  const modKeys = opts.modKeys || (() => []);
  let tab = TABS[0];
  let capture = null; // the key action waiting for a key press
  const tabBar = h('div', { class: 'tabs', role: 'tablist' });
  const body = h('div', { class: 'settings-body' });
  const footer = h('div', { class: 'settings-foot' },
    h('button', { class: 'link', type: 'button', onclick: resetAll }, 'Reset all to defaults'));
  root.replaceChildren(tabBar, body, footer);

  const value = (s) => (s.live === false ? live.get(s.key) : settings[s.key]);
  const set = (s, v) => {
    if (s.live === false) live.set(s.key, v);
    else settings[s.key] = v;
    onChange(s.key);
  };

  function resetAll() {
    const d = defaults();
    d.modKeys = assignModKeys({}, modKeys(), d.keys);
    for (const k of Object.keys(d)) settings[k] = d[k];
    for (const k of Object.keys(d)) onChange(k);
    render();
  }

  function rangeRow(s) {
    const out = h('b');
    const input = h('input', { type: 'range', min: s.min, max: s.max, step: s.step || 1 });
    input.value = value(s);
    out.textContent = s.fmt ? s.fmt(value(s)) : value(s);
    input.addEventListener('input', () => {
      set(s, Number(input.value));
      out.textContent = s.fmt ? s.fmt(value(s)) : value(s);
    });
    return h('label', { class: 'range' }, s.label, out, input);
  }

  function toggleRow(s) {
    const input = h('input', { type: 'checkbox', class: 'switch' });
    input.checked = Boolean(value(s));
    input.addEventListener('change', () => set(s, input.checked));
    return h('label', { class: 'toggle' }, h('span', {}, s.label), input);
  }

  function selectRow(s) {
    const select = h('select', {}, s.options.map(([v, label]) => h('option', { value: String(v) }, label)));
    select.value = String(value(s));
    select.addEventListener('change', () => {
      const opt = s.options.find(([v]) => String(v) === select.value);
      set(s, opt ? opt[0] : s.default);
    });
    return h('label', { class: 'select' }, h('span', {}, s.label), select);
  }

  function keysRow(s) {
    const binds = settings[s.key];
    const mods = modKeys(), modBinds = settings.modKeys || {};
    const used = {};
    for (const [a] of KEY_ACTIONS) if (binds[a]) used[binds[a]] = (used[binds[a]] || 0) + 1;
    for (const k of mods) if (modBinds[k.id]) used[modBinds[k.id]] = (used[modBinds[k.id]] || 0) + 1;
    const row = (target, label, code, emptyHint) => {
      const waiting = capture === target;
      const conflict = code && used[code] > 1;
      const button = h('button', {
        type: 'button',
        class: `keybind${waiting ? ' waiting' : ''}${conflict ? ' conflict' : ''}`,
        title: conflict ? 'Another action uses this key too' : !code && emptyHint ? emptyHint : 'Click, then press a key. Backspace clears it.',
        onclick: () => { capture = waiting ? null : target; render(); },
      }, waiting ? 'Press a key…' : keyLabel(code));
      return h('div', { class: 'keyrow' }, h('span', {}, label), button);
    };
    const rows = KEY_ACTIONS.map(([action, label]) => row(action, label, binds[action]));
    // A mod key whose default was taken when it was first seen starts not bound, and says why.
    const modRows = mods.map((k) => row(`mod:${k.id}`, k.label, modBinds[k.id],
      k.defaultKey && !modBinds[k.id] ? `Its key (${keyLabel(k.defaultKey)}) was taken. Click, then press a key.` : ''));
    const reset = () => {
      settings[s.key] = { ...DEFAULT_KEYS };
      settings.modKeys = assignModKeys({}, mods, settings[s.key]);
      capture = null; onChange(s.key); onChange('modKeys'); render();
    };
    return h('div', { class: 'keys' },
      h('div', { class: 'keys-head' }, h('span', {}, s.label),
        h('button', { class: 'link', type: 'button', onclick: reset }, 'Reset keys')),
      rows,
      modRows.length ? h('div', { class: 'keys-head mod-keys-head' }, h('span', {}, 'Mods')) : null,
      modRows,
      h('p', { class: 'hint' }, 'Number keys 1–9 and the mouse wheel pick hotbar slots. Esc opens the menu.'));
  }

  // Key capture for rebinding: runs before the game's own key handling.
  window.addEventListener('keydown', (e) => {
    if (!capture) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.code === 'Escape') { capture = null; render(); return; }
    if (!bindable(e.code)) return;
    const code = e.code === 'Backspace' ? '' : e.code;
    if (capture.startsWith('mod:')) {
      settings.modKeys = { ...settings.modKeys, [capture.slice(4)]: code };
      capture = null;
      onChange('modKeys');
    } else {
      settings.keys = { ...settings.keys, [capture]: code };
      capture = null;
      onChange('keys');
    }
    render();
  }, true);

  function render() {
    tabBar.replaceChildren(...TABS.map((t) => h('button', {
      type: 'button', role: 'tab', class: `tab${t === tab ? ' active' : ''}`, 'aria-selected': t === tab ? 'true' : 'false',
      onclick: () => { tab = t; capture = null; render(); },
    }, t)));
    const rows = [];
    for (const s of SETTINGS.filter((x) => x.tab === tab)) {
      let row;
      if (s.type === 'range') row = rangeRow(s);
      else if (s.type === 'toggle') row = toggleRow(s);
      else if (s.type === 'select') row = selectRow(s);
      else if (s.type === 'keys') row = keysRow(s);
      else if (s.type === 'modKeys') continue; // shown in the key bindings' row
      else { row = h('div', { class: 'custom' }); renderCustom(s.key, row); }
      rows.push(row);
      if (s.hint) rows.push(h('p', { class: 'hint' }, s.hint));
    }
    body.replaceChildren(...rows);
  }

  render();
  return { refresh: render, get capturing() { return Boolean(capture); } };
}
