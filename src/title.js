// The title screen, shown when the game starts: Singleplayer (pick, create, rename or delete
// a world), Settings and, in the desktop app, Quit. No world is loaded until one is picked;
// boot.js then starts the game in it (main.js plays the current world, see worlds.js).
import * as worlds from './worlds.js';
import { loadSettings, saveSettings } from './settings.js';
import { buildSettingsScreen } from './settings-ui.js';
import { liveSettings, onFullscreenChange, applyUiScale } from './window-settings.js';
import { loadedMods } from './modding.js';

const $ = (id) => document.getElementById(id);
const host = window.blockhavenHost || null;
const PANELS = ['t-main', 't-worlds', 't-newworld', 't-settings'];

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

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
        const details = [w.mode === 'creative' ? 'Creative' : 'Survival', worlds.DIFFICULTY_LABELS[w.difficulty] || 'Normal', timeAgo(w.lastPlayed)];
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
    $('open-newworld').addEventListener('click', () => {
      $('nw-name').value = '';
      $('nw-name').placeholder = worlds.uniqueName();
      $('nw-seed').value = '';
      show('t-newworld');
      $('nw-name').focus();
    });
    $('create-world').addEventListener('click', () => {
      const s = $('nw-seed').value.trim();
      const entry = worlds.createWorld({
        name: worlds.cleanName($('nw-name').value, worlds.uniqueName()),
        mode: document.querySelector('input[name=nw-mode]:checked').value,
        difficulty: $('nw-difficulty').value,
        seed: s || null,
      });
      open(entry.id);
    });
    for (const id of ['nw-name', 'nw-seed']) {
      $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') $('create-world').click(); });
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
