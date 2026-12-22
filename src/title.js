// The title screen, shown when the game starts: Singleplayer (pick, create, rename or delete
// a world), Achievements, Settings and, in the desktop app, Quit. No world is loaded until one is picked;
// boot.js then starts the game in it (main.js plays the current world, see worlds.js).
import * as worlds from './worlds.js';
import { loadSettings, saveSettings } from './settings.js';
import { buildSettingsScreen } from './settings-ui.js';
import { liveSettings, onFullscreenChange, applyUiScale } from './window-settings.js';
import { loadedMods } from './modding.js';
import { readRecord } from './achievement-record.js';
import { renderAchievements } from './achievements-ui.js';
import { WORLD_TYPES, DEFAULT_GEN, GEN_RANGES, normalizeGen, genLabel } from './gensettings.js';
import { SURFACE_BIOME_KEYS, BIOME_KEYS, BIOME_NAMES } from './biomes.js';
import { buildMultiplayer } from './client/multiplayer.js';

const $ = (id) => document.getElementById(id);
const host = window.blockhavenHost || null;
const PANELS = ['t-main', 't-worlds', 't-newworld', 't-settings', 't-ach', 't-multi-panel'];

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const biomeName = (key) => BIOME_NAMES[BIOME_KEYS.indexOf(key)] || key;

// How the Custom ranges read: whole blocks, multipliers, signed offsets.
const trim = (v) => String(Number(v.toFixed(2)));
const READOUT = {
  sea: (v) => String(Math.round(v)),
  heightScale: (v) => `${trim(v)}×`, roughness: (v) => `${trim(v)}×`, biomeSize: (v) => `${trim(v)}×`,
  caveDensity: (v) => `${trim(v)}×`, oreRichness: (v) => `${trim(v)}×`, treeDensity: (v) => `${trim(v)}×`,
  tempBias: (v) => (v > 0 ? `+${trim(v)}` : trim(v)), humBias: (v) => (v > 0 ? `+${trim(v)}` : trim(v)),
};
const RANGE_KEYS = Object.keys(READOUT);
const BIOME_GROUPS = [
  ['Water', ['Ocean', 'Deep Ocean', 'Warm Reef', 'Frozen Ocean', 'River', 'Beach']],
  ['Temperate', ['Plains', 'Meadow', 'Forest', 'Birch Forest', 'Redwood Rainforest', 'Swamp']],
  ['Warm and dry', ['Savanna', 'Shrubland', 'Desert', 'Badlands', 'Salt Flats']],
  ['Tropical', ['Rainforest', 'Mangrove Coast']],
  ['Cold', ['Taiga', 'Tundra', 'Glacier']],
  ['High', ['Mountains', 'Alpine Peaks', 'Highland Steppe']],
  ['Invented', ['Skyglass Spires', 'Glowcap Hollow', 'Ashlands', 'Amber Woods', 'Petrified Forest', 'Skyreach']],
];

const timeAgo = (t) => {
  if (!t) return 'not played yet';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'played just now';
  if (m < 60) return `played ${m} min ago`;
  if (m < 60 * 24) return `played ${Math.round(m / 60)} h ago`;
  return `played ${new Date(t).toLocaleDateString()}`;
};

/**
 * Shows the title screen. The returned promise resolves once a world was picked (and made
 * the current world), with the title screen gone.
 */
export function showTitle() {
  return new Promise((resolve) => {
    const settings = loadSettings();
    applyUiScale(settings);
    const onResize = () => { if (settings.uiScale === 'auto') applyUiScale(settings); };
    window.addEventListener('resize', onResize);

    const title = $('title');
    title.hidden = false;
    const show = (id) => { for (const p of PANELS) $(p).hidden = p !== id; };
    show('t-main');

    // Picking a world ends the title screen.
    const open = (id) => {
      worlds.setCurrentWorld(id);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('keydown', onKey);
      title.hidden = true;
      resolve(id);
    };

    // ---------- Main ----------
    $('t-single').disabled = false;
    $('t-single').addEventListener('click', () => { renderWorldList(); show('t-worlds'); });
    $('t-open-settings').addEventListener('click', () => { settingsScreen.refresh(); show('t-settings'); });
    // Multiplayer: joining starts the page afresh on the server.
    const refreshMulti = buildMultiplayer({ go: (query) => { location.href = location.pathname + query; } });
    $('t-multi').addEventListener('click', () => { refreshMulti(); show('t-multi-panel'); });
    // The installation's record: what was earned in any world, and where first.
    $('t-achievements').addEventListener('click', () => {
      renderAchievements($('t-ach-screen'), { record: readRecord(), tracker: null });
      show('t-ach');
    });
    if (host) {
      $('t-quit').hidden = false;
      $('t-quit').addEventListener('click', () => window.close());
    }
    $('t-version').textContent = host?.gameVersion ? `Blockhaven ${host.gameVersion}` : '';
    if (loadedMods.length) {
      const failed = loadedMods.filter((m) => !m.ok);
      const status = $('t-status');
      status.hidden = false;
      status.textContent = `${loadedMods.length - failed.length} mod${loadedMods.length - failed.length === 1 ? '' : 's'} loaded`
        + (failed.length ? ` · ${failed.length} failed: ${failed.map((m) => m.name).join(', ')}` : '');
      status.classList.toggle('warn', failed.length > 0);
    }
    document.querySelectorAll('#title .back').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.back === 't-worlds') renderWorldList();
      show(b.dataset.back);
    }));

    // ---------- Settings ----------
    // The same screen as in game. The game puts the settings into effect when a world loads;
    // here only the ones about the window matter.
    const settingsScreen = buildSettingsScreen($('t-settings-screen'), {
      settings,
      live: liveSettings,
      renderCustom: (key, box) => {
        if (key === 'world') box.append(el('p', 'hint', 'Open a world to change its name, game mode and difficulty.'));
      },
      onChange: (key) => {
        if (key === 'uiScale') applyUiScale(settings);
        saveSettings(settings);
      },
    });
    onFullscreenChange(() => { if (!$('t-settings').hidden) settingsScreen.refresh(); });

    // ---------- Worlds ----------
    function renderWorldList() {
      const list = $('world-list');
      list.replaceChildren();
      const all = worlds.listWorlds();
      const old = worlds.listOldWorlds();
      $('world-empty').hidden = all.length + old.length > 0;
      list.hidden = all.length + old.length === 0;
      for (const w of all) {
        const row = el('div', 'world-row');
        const info = el('div', 'world-text');
        const gen = normalizeGen(w.gen, SURFACE_BIOME_KEYS);
        const details = [w.mode === 'creative' ? 'Creative' : 'Survival', worlds.DIFFICULTY_LABELS[w.difficulty] || 'Normal',
          genLabel(gen, biomeName(gen.biomes?.[0])), timeAgo(w.lastPlayed)];
        info.append(el('b', 'world-title', w.name), el('span', 'world-meta', details.join(' · ')));
        const actions = el('div', 'world-actions');
        const play = el('button', 'small primary', 'Play');
        play.addEventListener('click', () => open(w.id));
        const rename = el('button', 'small secondary', 'Rename');
        rename.addEventListener('click', () => startRename(w, info, actions));
        const del = el('button', 'small danger', 'Delete');
        del.addEventListener('click', () => confirmDelete(w, actions));
        actions.append(play, rename, del);
        // Double-clicking a world plays it.
        info.addEventListener('dblclick', () => open(w.id));
        row.append(info, actions);
        list.append(row);
      }
      for (const w of old) {
        const row = el('div', 'world-row old');
        const info = el('div', 'world-text');
        info.append(el('b', 'world-title', w.name), el('span', 'world-meta', 'Made in 2.4 or earlier — play it with game 2.4'));
        row.append(info);
        list.append(row);
      }
    }

    function startRename(w, info, actions) {
      const input = el('input', 'world-rename');
      input.type = 'text';
      input.maxLength = worlds.MAX_NAME;
      input.value = w.name;
      input.setAttribute('aria-label', 'World name');
      info.firstChild.replaceWith(input);
      actions.hidden = true;
      input.focus();
      input.select();
      let done = false;
      const finish = (keep) => {
        if (done) return;
        done = true;
        if (keep) worlds.renameWorld(w.id, input.value);
        renderWorldList();
      };
      input.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(true);
        if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      });
      input.addEventListener('blur', () => finish(true));
    }

    function confirmDelete(w, actions) {
      const ask = el('div', 'world-confirm');
      ask.append(el('span', null, `Delete "${w.name}" forever?`));
      const yes = el('button', 'small danger', 'Delete');
      const no = el('button', 'small secondary', 'Cancel');
      ask.append(yes, no);
      actions.replaceWith(ask);
      no.addEventListener('click', renderWorldList);
      yes.addEventListener('click', () => { worlds.deleteWorld(w.id); renderWorldList(); });
    }

    // ---------- Create a world ----------
    const typeSel = $('nw-type');
    for (const t of WORLD_TYPES) typeSel.append(Object.assign(el('option', null, t.label), { value: t.key }));
    for (const k of SURFACE_BIOME_KEYS) $('nw-biome').append(Object.assign(el('option', null, biomeName(k)), { value: k }));
    for (const k of RANGE_KEYS) {
      const input = $(`nw-g-${k}`);
      const [lo, hi] = GEN_RANGES[k];
      input.min = lo; input.max = hi; input.step = k === 'sea' ? 1 : 0.05;
      input.addEventListener('input', () => { $(`nw-o-${k}`).textContent = READOUT[k](Number(input.value)); });
    }
    // The biome list, grouped; every box is a surface biome.
    const biomeBoxes = [];
    const listBox = $('nw-g-biomes');
    const placed = new Set();
    const addGroup = (title, names) => {
      const group = el('fieldset', 'gen-group');
      group.append(el('legend', null, title));
      for (const n of names) {
        const key = BIOME_KEYS[BIOME_NAMES.indexOf(n)];
        if (!key || !SURFACE_BIOME_KEYS.includes(key) || placed.has(key)) continue;
        placed.add(key);
        const label = el('label', 'gen-biome');
        const box = Object.assign(el('input'), { type: 'checkbox', value: key, checked: true });
        box.addEventListener('change', refreshForm);
        biomeBoxes.push(box);
        label.append(box, el('span', null, n));
        group.append(label);
      }
      listBox.append(group);
    };
    for (const [title, names] of BIOME_GROUPS) addGroup(title, names);
    const rest = SURFACE_BIOME_KEYS.filter((k) => !placed.has(k));
    if (rest.length) addGroup('Other', rest.map(biomeName));

    const ticked = () => biomeBoxes.filter((b) => b.checked).map((b) => b.value);
    const customEmpty = () => typeSel.value === 'custom' && ticked().length === 0;
    function refreshForm() {
      const type = typeSel.value;
      $('nw-type-hint').textContent = WORLD_TYPES.find((t) => t.key === type)?.hint || '';
      $('nw-biome-row').hidden = type !== 'single_biome';
      $('nw-custom').hidden = type !== 'custom';
      const empty = ticked().length === 0;
      $('nw-g-warn').textContent = type === 'custom' && empty ? 'Pick at least one biome' : '';
      $('create-world').disabled = customEmpty();
    }
    function resetCustom() {
      for (const k of RANGE_KEYS) {
        const input = $(`nw-g-${k}`);
        input.value = DEFAULT_GEN[k];
        $(`nw-o-${k}`).textContent = READOUT[k](DEFAULT_GEN[k]);
      }
      for (const k of ['structures', 'skyIslands']) $(`nw-g-${k}`).checked = DEFAULT_GEN[k];
      for (const b of biomeBoxes) b.checked = true;
      refreshForm();
    }
    typeSel.addEventListener('change', refreshForm);
    $('nw-g-reset').addEventListener('click', resetCustom);
    $('nw-g-all').addEventListener('click', () => { for (const b of biomeBoxes) b.checked = true; refreshForm(); });
    $('nw-g-none').addEventListener('click', () => { for (const b of biomeBoxes) b.checked = false; refreshForm(); });

    function collectGen() {
      const type = typeSel.value;
      const gen = { type };
      if (type === 'single_biome') gen.biomes = [$('nw-biome').value];
      if (type === 'custom') {
        for (const k of RANGE_KEYS) gen[k] = Number($(`nw-g-${k}`).value);
        for (const k of ['structures', 'skyIslands']) gen[k] = $(`nw-g-${k}`).checked;
        const on = ticked();
        gen.biomes = on.length === biomeBoxes.length ? null : on;
      }
      return gen;
    }

    $('open-newworld').addEventListener('click', () => {
      $('nw-name').value = '';
      $('nw-name').placeholder = worlds.uniqueName();
      $('nw-seed').value = '';
      typeSel.value = 'standard';
      $('nw-biome').value = 'plains';
      resetCustom();
      document.querySelector('#t-newworld .nw-body').scrollTop = 0;
      show('t-newworld');
      $('nw-name').focus();
    });
    $('create-world').addEventListener('click', () => {
      if (customEmpty()) return;
      const s = $('nw-seed').value.trim();
      const entry = worlds.createWorld({
        name: worlds.cleanName($('nw-name').value, worlds.uniqueName()),
        mode: document.querySelector('input[name=nw-mode]:checked').value,
        difficulty: $('nw-difficulty').value,
        seed: s || null,
        gen: collectGen(),
      });
      open(entry.id);
    });
    for (const id of ['nw-name', 'nw-seed']) {
      $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter' && !$('create-world').disabled) $('create-world').click(); });
    }

    // Esc goes back a screen.
    function onKey(e) {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (!$('t-newworld').hidden) { renderWorldList(); show('t-worlds'); } else if (!$('t-main').hidden) return;
      else show('t-main');
    }
    document.addEventListener('keydown', onKey);
  });
}
