// The world in parts (format 3): what a world folder holds (see src/server/folder.js).
//   world:   { format: 3, seed, gen, spawn, mode, difficulty, time, weather, tiles, growth, ruins, ids,
//            modData } (gen: the generation settings, so a server can open the folder alone; a
//            converted 2.5 file has none until the game saves it; ids: the mods' block and item ids,
//            modData: what mods keep, by mod id)
//   players: { <id>: record }, a record being what PlayerState.serializeInto writes; the
//            single-player (and a host's own) player is 'host'
//   regions: { 'rx,rz': { 'cx,cz': [[index, blockId], ...] } }, the edits of 32 x 32 chunks
// split and join convert a format 2 save (one object, one player) to parts and back.

export const FORMAT3 = 3;
export const REGION = 32; // chunks a side
export const HOST = 'host';

/** The region key of a chunk key 'cx,cz'. */
export function regionOf(chunkKey) {
  const [cx, cz] = chunkKey.split(',').map(Number);
  return `${Math.floor(cx / REGION)},${Math.floor(cz / REGION)}`;
}

/** Chunk edits ({ 'cx,cz': list }) grouped into regions. */
export function toRegions(mods) {
  const regions = {};
  for (const k of Object.keys(mods)) (regions[regionOf(k)] ||= {})[k] = mods[k];
  return regions;
}

const PLAYER_FIELDS = ['mode', 'inv', 'selected', 'seen', 'grid', 'cursor', 'armor', 'spill', 'player', 'achievements'];

/** A player's record from a format 2 save. */
export function playerOf(save) {
  const rec = {};
  for (const f of PLAYER_FIELDS) if (save[f] !== undefined) rec[f] = save[f];
  return rec;
}

/** A format 2 save as parts. */
export function split(save) {
  const parts = {
    world: {
      format: FORMAT3, seed: save.seed, spawn: save.spawn, mode: save.mode, difficulty: save.difficulty,
      time: save.time, weather: save.weather, tiles: save.tiles, growth: save.growth, ruins: save.ruins, ids: save.ids, modData: save.modData,
    },
    players: { [HOST]: playerOf(save) },
    regions: toRegions(save.mods || {}),
  };
  for (const k of Object.keys(parts.world)) if (parts.world[k] === undefined) delete parts.world[k];
  return parts;
}

/** Parts as a format 2 save, with the host's player (or `playerId`'s). */
export function join(parts, playerId = HOST) {
  const w = parts.world, p = parts.players?.[playerId] || {};
  const mods = {};
  for (const r of Object.values(parts.regions || {})) for (const [k, list] of Object.entries(r)) if (list.length) mods[k] = list;
  const save = {
    format: 2, seed: w.seed, spawn: w.spawn, mode: p.mode ?? w.mode, difficulty: w.difficulty,
    inv: p.inv, selected: p.selected, time: w.time, weather: w.weather, seen: p.seen, grid: p.grid,
    ...(p.cursor ? { cursor: p.cursor } : {}),
    armor: p.armor,
    ...(p.spill ? { spill: p.spill } : {}),
    player: p.player, mods, tiles: w.tiles, growth: w.growth, ruins: w.ruins, achievements: p.achievements, ids: w.ids, modData: w.modData,
  };
  for (const k of Object.keys(save)) if (save[k] === undefined) delete save[k];
  return save;
}
