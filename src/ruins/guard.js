// What a save says about its ruins (save.ruins), so ruins never appear through something built:
//   { v: 1 }                             a world made in 2.7 or later: ruins anywhere
//   { v: 1, old: true, guard: [cx, cz, ...] }  a world from before: no ruin near the chunks changed by
//                                        the time it was first opened in 2.7, and its small towers and
//                                        wells stay where they were
// The list is worked out once and then saved as it is: a ruin must not vanish because someone built
// beside it later.

const LIMIT = 30000000 / 16; // no chunk of a real world is further out

/** save.ruins made safe, or worked out for a save from before 2.7 (null: a new world). */
export function ruinsOf(save) {
  if (!save) return { v: 1 };
  const r = save.ruins;
  if (r && typeof r === 'object' && r.v === 1) {
    if (!r.old) return { v: 1 };
    const g = Array.isArray(r.guard) ? r.guard : [], guard = [];
    for (let i = 0; i + 1 < g.length; i += 2) {
      if (Number.isInteger(g[i]) && Number.isInteger(g[i + 1]) && Math.abs(g[i]) < LIMIT && Math.abs(g[i + 1]) < LIMIT) guard.push(g[i], g[i + 1]);
    }
    return { v: 1, old: true, guard };
  }
  const guard = [];
  const add = (cx, cz) => { if (Number.isInteger(cx) && Number.isInteger(cz)) guard.push(cx, cz); };
  for (const [k, list] of Object.entries(save.mods || {})) if (list && list.length) add(...k.split(',').map(Number));
  // Where players arrive and where this one stands may be a base with nothing changed yet.
  if (Array.isArray(save.spawn)) add(Math.floor(save.spawn[0] / 16), Math.floor(save.spawn[1] / 16));
  if (save.player && Number.isFinite(save.player.x)) add(Math.floor(save.player.x / 16), Math.floor(save.player.z / 16));
  return { v: 1, old: true, guard };
}
