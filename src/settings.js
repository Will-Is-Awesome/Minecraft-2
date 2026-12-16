// Player settings: what they are, their defaults and limits, and saving them.
// The Settings screen is built from SETTINGS (see settings-ui.js), so adding a
// setting here adds it to the screen.

const STORAGE_KEY = 'blockhaven-settings';

// Actions that can be bound to a key. Values are KeyboardEvent.code.
export const KEY_ACTIONS = [
  ['forward', 'Walk forward', 'KeyW'],
  ['back', 'Walk backward', 'KeyS'],
  ['left', 'Strafe left', 'KeyA'],
  ['right', 'Strafe right', 'KeyD'],
  ['jump', 'Jump / swim up', 'Space'],
  ['sneak', 'Sneak / fly down', 'ShiftLeft'],
  ['sprint', 'Sprint', 'ControlLeft'],
  ['inventory', 'Inventory & crafting', 'KeyE'],
  ['achievements', 'Achievements', 'KeyJ'],
  ['drop', 'Drop item', 'KeyQ'],
  ['fly', 'Toggle flying (creative)', 'KeyF'],
  ['hideHud', 'Hide HUD', 'F1'],
  ['debug', 'Debug screen', 'F3'],
  ['chat', 'Chat (on a server)', 'KeyT'],
  ['playerList', 'Player list (on a server, hold)', 'Tab'],
];
export const DEFAULT_KEYS = Object.fromEntries(KEY_ACTIONS.map(([a, , k]) => [a, k]));

const pct = (v) => `${v}%`;

// type: range | toggle | select | keys | custom. `live: false` settings aren't saved.
export const SETTINGS = [
  // ---------- Video ----------
  { tab: 'Video', key: 'renderDist', label: 'Render distance', type: 'range', min: 3, max: 32, default: 8, fmt: (v) => `${v} chunks`, hint: 'Above 16 needs a fast computer and plenty of memory.' },
  { tab: 'Video', key: 'fov', label: 'Field of view', type: 'range', min: 50, max: 110, default: 72, fmt: (v) => `${v}°` },
  { tab: 'Video', key: 'brightness', label: 'Brightness', type: 'range', min: 0, max: 100, default: 50, fmt: (v) => (v === 0 ? 'Moody' : v === 100 ? 'Bright' : `${v}%`), hint: 'Lifts dark areas: caves, night and shadows.' },
  { tab: 'Video', key: 'renderScale', label: 'Resolution scale', type: 'range', min: 40, max: 100, step: 5, default: 100, fmt: pct, hint: 'Lower renders fewer pixels: faster on slow computers, blurrier.' },
  { tab: 'Video', key: 'maxFps', label: 'Max framerate', type: 'select', default: 0, options: [[0, 'Match display (VSync)'], [30, '30 FPS'], [60, '60 FPS'], [90, '90 FPS'], [120, '120 FPS'], [144, '144 FPS'], [240, '240 FPS']], hint: 'The game can\'t draw faster than your display refreshes. A lower limit saves power.' },
  { tab: 'Video', key: 'clouds', label: 'Clouds', type: 'toggle', default: true },
  { tab: 'Video', key: 'particles', label: 'Particles', type: 'select', default: 'all', options: [['all', 'All'], ['decreased', 'Decreased'], ['minimal', 'Minimal']], hint: 'Block breaking bits, rain and snow.' },
  { tab: 'Video', key: 'waving', label: 'Waving plants and water', type: 'toggle', default: true },
  { tab: 'Video', key: 'mipmaps', label: 'Smooth distant textures', type: 'toggle', default: true, hint: 'Mipmaps: less shimmering on far-away blocks.' },
  { tab: 'Video', key: 'viewBobbing', label: 'View bobbing', type: 'toggle', default: true, hint: 'The camera sways as you walk.' },
  { tab: 'Video', key: 'fovEffects', label: 'FOV effects', type: 'toggle', default: true, hint: 'Widen the view while sprinting or flying fast.' },
  { tab: 'Video', key: 'fullscreen', label: 'Fullscreen', type: 'toggle', default: false, live: false, hint: 'F11 also switches it. The desktop game remembers it.' },

  // ---------- Controls ----------
  { tab: 'Controls', key: 'sens', label: 'Mouse sensitivity', type: 'range', min: 10, max: 300, default: 100, fmt: pct },
  { tab: 'Controls', key: 'invertY', label: 'Invert mouse', type: 'toggle', default: false },
  { tab: 'Controls', key: 'sneakMode', label: 'Sneak', type: 'select', default: 'hold', options: [['hold', 'Hold'], ['toggle', 'Toggle']] },
  { tab: 'Controls', key: 'sprintMode', label: 'Sprint', type: 'select', default: 'hold', options: [['hold', 'Hold'], ['toggle', 'Toggle']] },
  { tab: 'Controls', key: 'keys', label: 'Key bindings', type: 'keys', default: DEFAULT_KEYS },
  // Mods' keys (mod API 1.4), by "<mod id>:<name>": shown with the key bindings, under Mods.
  { tab: 'Controls', key: 'modKeys', type: 'modKeys', default: {} },

  // ---------- Audio ----------
  { tab: 'Audio', key: 'vol', label: 'Master volume', type: 'range', min: 0, max: 100, default: 80, fmt: pct },
  { tab: 'Audio', key: 'music', label: 'Music', type: 'range', min: 0, max: 100, default: 50, fmt: pct },
  { tab: 'Audio', key: 'sfx', label: 'Blocks, creatures & player', type: 'range', min: 0, max: 100, default: 100, fmt: pct },
  { tab: 'Audio', key: 'ambient', label: 'Weather', type: 'range', min: 0, max: 100, default: 100, fmt: pct, hint: 'Rain and thunder.' },

  // ---------- Interface ----------
  { tab: 'Interface', key: 'uiScale', label: 'UI scale', type: 'select', default: 'auto', options: [['auto', 'Auto (fits the window)'], [75, '75%'], [90, '90%'], [100, '100%'], [110, '110%'], [125, '125%'], [150, '150%'], [175, '175%'], [200, '200%']], hint: 'Size of the hotbar, menus, inventory and text.' },
  { tab: 'Interface', key: 'showFps', label: 'Show FPS', type: 'toggle', default: false },
  { tab: 'Interface', key: 'showCoords', label: 'Show coordinates', type: 'toggle', default: false },
  { tab: 'Interface', key: 'crosshair', label: 'Crosshair', type: 'toggle', default: true },
  { tab: 'Interface', key: 'hurtFlash', label: 'Damage screen flash', type: 'toggle', default: true, hint: 'The red tint at the screen edges when you are hurt.' },

  // ---------- Game (per world; filled in by main.js) ----------
  { tab: 'Game', key: 'world', type: 'custom' },
];

export const TABS = [...new Set(SETTINGS.map((s) => s.tab))];

export function defaults() {
  const out = {};
  for (const s of SETTINGS) if (s.default !== undefined && s.live !== false) out[s.key] = structuredClone(s.default);
  return out;
}

// Bring a stored value into range; anything unusable falls back to the default.
export function clean(s, value) {
  switch (s.type) {
    case 'range': {
      const n = Number(value);
      if (!Number.isFinite(n)) return s.default;
      const step = s.step || 1;
      return Math.min(s.max, Math.max(s.min, Math.round(n / step) * step));
    }
    case 'toggle': return typeof value === 'boolean' ? value : s.default;
    case 'select': return s.options.some(([v]) => v === value) ? value : s.default;
    case 'keys': {
      // An action the stored bindings lack (one added since) gets its default key, unless a
      // stored action already has that key: then it is left not bound ('').
      if (!value || typeof value !== 'object') return { ...DEFAULT_KEYS };
      const out = {};
      for (const a of Object.keys(DEFAULT_KEYS)) if (typeof value[a] === 'string') out[a] = value[a].slice(0, 32);
      const taken = new Set(Object.values(out));
      for (const [a, k] of Object.entries(DEFAULT_KEYS)) if (!(a in out)) out[a] = taken.has(k) ? '' : k;
      return Object.fromEntries(Object.keys(DEFAULT_KEYS).map((a) => [a, out[a]]));
    }
    case 'modKeys': {
      const out = {};
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        for (const [id, code] of Object.entries(value)) if (typeof code === 'string' && id.length <= 120) out[id] = code.slice(0, 32);
      }
      return out;
    }
    default: return value;
  }
}

/**
 * The bindings of mods' keys (mod API 1.4): what `stored` has for each, else its default unless a
 * game action or an earlier mod key already has that key (then it starts not bound: ''). `list` is
 * [{ id, defaultKey }] in load order.
 */
export function assignModKeys(stored, list, gameKeys) {
  const out = {};
  // Right-hand modifiers count as the left ones, as the game reads them (Shift is Shift).
  const norm = (code) => (/^(Shift|Control|Alt|Meta)Right$/.test(code) ? code.replace(/Right$/, 'Left') : code);
  const taken = new Set(Object.values(gameKeys).filter(Boolean).map(norm));
  // R also sprints while no game action has it, so it is never a mod's default either.
  taken.add('KeyR');
  const free = (code) => code && bindable(code) && !taken.has(norm(code));
  for (const k of list) if (typeof stored[k.id] === 'string') { out[k.id] = stored[k.id]; if (stored[k.id]) taken.add(norm(stored[k.id])); }
  for (const k of list) {
    if (k.id in out) continue;
    out[k.id] = free(k.defaultKey) ? k.defaultKey : '';
    if (out[k.id]) taken.add(norm(out[k.id]));
  }
  return { ...stored, ...out };
}

export function loadSettings() {
  let stored = {};
  try { stored = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; } catch { stored = {}; }
  const out = defaults();
  for (const s of SETTINGS) if (s.key in out && s.key in stored) out[s.key] = clean(s, stored[s.key]);
  return out;
}

export function saveSettings(settings) {
  const out = {};
  for (const s of SETTINGS) if (s.live !== false && s.key in settings) out[s.key] = settings[s.key];
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(out)); } catch { /* storage full or blocked */ }
}

// Readable names for KeyboardEvent.code values.
export function keyLabel(code) {
  if (!code) return 'Not bound';
  const named = {
    Space: 'Space', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl',
    AltLeft: 'Left Alt', AltRight: 'Right Alt', MetaLeft: 'Left Meta', MetaRight: 'Right Meta', Tab: 'Tab', CapsLock: 'Caps Lock',
    Enter: 'Enter', Backspace: 'Backspace', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
    Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';',
    Quote: "'", Comma: ',', Period: '.', Slash: '/',
  };
  if (named[code]) return named[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad/.test(code)) return `Num ${code.slice(6)}`;
  return code;
}

// Keys that can't be bound: Escape opens the menu, digits pick hotbar slots, F11 is fullscreen.
export function bindable(code) {
  return code !== 'Escape' && code !== 'F11' && !/^Digit[1-9]$/.test(code);
}
