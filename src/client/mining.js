// Holding the mouse on a block (the player's game side of digging). The crack grows by frame time
// over the block's break time; the engine is told when digging starts (`dig`) and asked to break
// the block once the crack is full (`break`). The engine checks the time itself, so a refused
// break is tried again next frame without starting the dig over.

/** A new mining state: the block being dug (key), the crack (progress 0-1), the dig sound timer. */
export const newMining = () => ({ key: null, progress: 0, digTimer: 0, creativeCd: 0, hit: null });

/**
 * One frame of digging. hit: the block looked at ({ hit:[x,y,z], id }) or null; held: the button
 * is down; survival; breakTime(): seconds for this block with the held tool; act(action); toHit(b):
 * the block as an action's hit; sound(): the dig sound, every 0.24 s.
 */
export function mineStep(m, dt, { hit, held, survival, hardness, breakTime, act, toHit, sound }) {
  m.creativeCd -= dt;
  if (!held || !hit) { m.key = null; m.progress = 0; m.hit = null; return; }
  const key = hit.hit.join(',');
  if (key !== m.key) { m.key = key; m.progress = 0; act({ t: 'dig', hit: toHit(hit) }); }
  m.hit = hit;
  if (hardness < 0) return;
  if (!survival) {
    if (m.creativeCd <= 0) { act({ t: 'break', hit: toHit(hit) }); m.creativeCd = 0.22; m.key = null; }
    return;
  }
  m.progress = Math.min(1, m.progress + dt / breakTime());
  m.digTimer -= dt;
  if (m.digTimer <= 0) { m.digTimer = 0.24; if (sound) sound(); }
  // Broken: start over on whatever is looked at next. Refused (too soon for the engine): keep
  // the full crack and ask again next frame.
  if (m.progress >= 1 && act({ t: 'break', hit: toHit(hit) })) { m.key = null; m.progress = 0; }
}
