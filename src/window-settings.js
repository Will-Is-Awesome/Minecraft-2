// Settings about the window rather than the world, shared by the title screen and the game.

const host = typeof window !== 'undefined' ? window.blockhavenHost : null;

// Fullscreen follows the window. The desktop app sets and remembers it itself (desktop/main.js);
// a browser tab uses the page's fullscreen, which browsers only allow after a click.
export const liveSettings = {
  get: (key) => {
    if (key !== 'fullscreen') return undefined;
    return host?.isFullscreen ? host.isFullscreen() : Boolean(document.fullscreenElement);
  },
  set: (key, on) => {
    if (key !== 'fullscreen') return;
    if (host?.setFullscreen) { host.setFullscreen(on); return; }
    const p = on ? document.documentElement.requestFullscreen?.() : document.exitFullscreen?.();
    if (p && p.catch) p.catch(() => {});
  },
};

/** Calls cb whenever the window goes in or out of fullscreen. */
export function onFullscreenChange(cb) {
  document.addEventListener('fullscreenchange', cb);
  host?.onFullscreenChange?.(cb);
}

/** Sets the --ui scale menus and the HUD are drawn at. */
export function applyUiScale(settings) {
  const v = settings.uiScale;
  // Auto: 100% at 1280×760, larger on big windows, never below 80%.
  const scale = v === 'auto' ? Math.max(0.8, Math.min(2, Math.min(innerWidth / 1280, innerHeight / 760))) : v / 100;
  document.documentElement.style.setProperty('--ui', String(Math.round(scale * 100) / 100));
}

/** The desktop app switches the framerate limit off at startup, so it keeps this choice. */
export function rememberFramerate(settings) {
  host?.setUnlimitedFps?.(settings.maxFps === -1);
}
