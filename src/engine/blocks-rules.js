// Breaking and placing blocks, tools, drops and attacking creatures: the engine's side of a
// player's left and right clicks. Each function takes the engine and the player's state (`ps`).
//
// A hit (a block looked at) arrives as a plain object, { x, y, z, id, normal, point, box }; inside,
// the old shape { hit: [x, y, z], id, normal, point, box } is used (see toHit).
import { BLOCKS, B, REPLACEABLE, isFluid, blockDrops, wallTorchFacing, isBlockId, blockBoxes, solidFace, faceOf, hangsFrom } from '../blocks.js';
import { facingFromLook } from '../shapes.js';
import { ITEMS, canHarvest as canHarvestWith } from '../items.js';
import { tillAt, isFarmland } from '../farming.js';
import { doorPlacement, toggleAt, trapdoorPlacement, ladderPlacement } from '../doors.js';
import { WH } from '../consts.js';
import { CROPS } from '../content.js';
import { emitServer as emitModEvent } from '../modding.js';
import { EV } from './events.js';

export const REACH = 5;
// How far a block's centre may be from the eye: reach, plus half a block's diagonal.
const BLOCK_REACH = REACH + 1;
// A survival break counts once this share of the break time has passed since digging started.
const BREAK_SLACK = 0.8;
// The game counts the frame in which digging starts; the engine hears of it at that frame's end.
const FRAME_SLACK = 0.05;
const ATTACK_COOLDOWN = 0.45;

/** A hit as the functions here use it: { hit: [x, y, z], id, normal, point, box }, or null. */
export function toHit(h) {
  if (!h) return null;
  if (Array.isArray(h.hit)) return h;
  return { hit: [h.x, h.y, h.z], id: h.id, normal: [...h.normal], point: h.point ? [...h.point] : null, box: h.box ?? null };
}
/** A hit as sent between the engine and a player's game. */
export function fromHit(b) {
  if (!b) return null;
  return { x: b.hit[0], y: b.hit[1], z: b.hit[2], id: b.id, normal: [...b.normal], point: b.point ? [...b.point] : null, box: b.box ?? null };
}

/** Is the block at x, y, z within the player's reach? */
export function inReach(ps, x, y, z) {
  const e = ps.body.eye();
  return Math.hypot(e[0] - (x + 0.5), e[1] - (y + 0.5), e[2] - (z + 0.5)) <= BLOCK_REACH;
}

/** The held stack's tool: { slot, type, speed, dmg, tier }, or null. */
export function heldTool(ps) {
  const s = ps.inv.slots[ps.selected];
  return s && ITEMS[s.id]?.tool ? { slot: s, ...ITEMS[s.id].tool } : null;
}

/** Wear the held tool by one use (survival only); a tool that wears out goes, with a toast. */
export function useTool(engine, ps) {
  if (!ps.body.survival) return;
  const t = heldTool(ps);
  if (!t) return;
  t.slot.dur--;
  if (t.slot.dur <= 0) {
    ps.inv.slots[ps.selected] = null;
    engine.send(ps.id, EV.SOUND, { name: 'break', opts: { mat: 'wood' } });
    engine.send(ps.id, EV.TOAST, { text: 'Your tool broke!' });
  }
  engine.send(ps.id, EV.INVENTORY);
}

export const canHarvest = (ps, def) => canHarvestWith(def, heldTool(ps));

export function breakTime(ps, def) {
  if (def.hardness <= 0) return 0.05;
  const t = heldTool(ps);
  const speed = t && t.type === def.tool ? t.speed : 1;
  return (def.hardness * (canHarvest(ps, def) ? 1.5 : 5)) / speed;
}

// The crop key a broken block was harvested as: a field crop's last stage (one with a ripe drop).
const RIPE_CROPS = new Set(CROPS.filter((c) => c.ripe).map((c) => c.key));
export const harvestKey = (def) => (def.crop && def.crop.next === null && RIPE_CROPS.has(def.crop.key) ? def.crop.key : null);

/** Start digging the block hit (the clock for the survival break check). */
/**
 * Whether a player may not change the block at x, y, z (a server's spawn protection, engine.mayBuild).
 * Asked for a player's own building: breaking, placing, tilling, pouring and scooping. Doors, chests
 * and what mods do are not asked about.
 */
export const denied = (engine, ps, x, y, z) => Boolean(ps && engine.mayBuild && !engine.mayBuild(ps, x, y, z));

export function dig(engine, ps, h) {
  const b = toHit(h);
  ps.mineStart = b ? { key: b.hit.join(','), at: engine.clock() } : null;
}

/** A player's break of the block hit: checked, then broken. Returns whether it broke. */
export function playerBreak(engine, ps, h) {
  const b = toHit(h);
  if (!b || ps.body.dead) return false;
  const [x, y, z] = b.hit;
  const id = engine.world.getBlock(x, y, z);
  if (id !== b.id || !inReach(ps, x, y, z)) return false;
  if (denied(engine, ps, x, y, z)) return false;
  const def = BLOCKS[id];
  if (def.hardness < 0) return false;
  if (ps.body.survival) {
    const m = ps.mineStart;
    if (!m || m.key !== b.hit.join(',') || engine.clock() - m.at < BREAK_SLACK * breakTime(ps, def) - FRAME_SLACK) return false;
  }
  ps.mineStart = null;
  return breakBlock(engine, ps, b);
}

/** Break the block hit as the player: drops, tool wear, sounds, mods and achievements. */
export function breakBlock(engine, ps, b) {
  const [x, y, z] = b.hit;
  const def = BLOCKS[b.id];
  if (!engine.world.setBlock(x, y, z, B.AIR)) return false;
  emitModEvent('blockBroken', { x, y, z, id: b.id, by: null, player: ps });
  engine.track(ps, 'break', { id: b.id });
  const crop = harvestKey(def);
  if (crop) engine.track(ps, 'harvest', crop);
  engine.broadcast(EV.SOUND, { name: 'break', opts: { mat: def.sound, pos: [x + 0.5, y + 0.5, z + 0.5] } });
  engine.broadcast(EV.PARTICLES, { block: b.id, x, y, z });
  if (ps.body.survival) {
    if (canHarvest(ps, def)) for (const [id, n] of blockDrops(b.id)) engine.entities.spawnItem(id, n, x + 0.5, y + 0.3, z + 0.5);
    else if (def.tool && def.tier) {
      // Say why nothing dropped, each message once a session: no tool of the kind, or one too weak.
      const t = heldTool(ps);
      const msg = t && t.type === def.tool ? `This needs a better ${def.tool}.` : `This needs a ${def.tool}.`;
      ps.hints ??= new Set();
      if (!ps.hints.has(msg)) { ps.hints.add(msg); engine.send(ps.id, EV.TOAST, { text: msg }); }
    }
    ps.body.exhaustion += 0.005;
    if (def.hardness > 0) useTool(engine, ps);
  }
  return true;
}

/** Hit the creature with id mobId with the held item. Returns whether it was hit. */
export function attack(engine, ps, mobId) {
  if (ps.body.dead) return false;
  const m = engine.entities.mobs.find((mob) => mob.id === mobId);
  if (!m) return false;
  const now = engine.clock();
  if (now - (ps.attackAt ?? -Infinity) < ATTACK_COOLDOWN * 0.8) return false;
  const e = ps.body.eye();
  if (Math.hypot(m.pos[0] - e[0], m.pos[1] + m.def.height / 2 - e[1], m.pos[2] - e[2]) > REACH + m.def.half + 1) return false;
  ps.attackAt = now;
  const t = heldTool(ps);
  engine.killer = ps;
  try { engine.entities.hurtMob(m, t ? t.dmg : 1, ps.body.pos); } finally { engine.killer = null; }
  engine.broadcast(EV.SOUND, { name: 'hit', opts: { pos: m.pos } });
  ps.body.exhaustion += 0.1;
  if (t) useTool(engine, ps);
  return true;
}

/**
 * Hit another player with the held item, where the server's PvP rule is on. Both must be alive, the
 * other in Survival and within reach. Armor takes its share, as of a creature's hit. Returns whether
 * the hit landed.
 */
export function attackPlayer(engine, ps, playerId) {
  if (!engine.rules.pvp || ps.body.dead || typeof playerId !== 'string' || playerId === ps.id) return false;
  const other = engine.players.get(playerId);
  if (!other || other.body.dead || !other.body.survival) return false;
  const now = engine.clock();
  if (now - (ps.attackAt ?? -Infinity) < ATTACK_COOLDOWN * 0.8) return false;
  const e = ps.body.eye(), o = other.body.pos;
  if (Math.hypot(o[0] - e[0], o[1] + 0.9 - e[1], o[2] - e[2]) > REACH + 1.5) return false;
  ps.attackAt = now;
  const t = heldTool(ps);
  const dx = o[0] - ps.body.pos[0], dz = o[2] - ps.body.pos[2], l = Math.hypot(dx, dz) || 1;
  other.hitBy = ps.name;
  other.body.damage(t ? t.dmg : 1, [dx / l, 0, dz / l], 'player');
  engine.broadcast(EV.SOUND, { name: 'hit', opts: { pos: [...o] } });
  ps.body.exhaustion += 0.1;
  if (t) useTool(engine, ps);
  return true;
}

/** Bodies a placed block must not overlap: every player's and every creature's. */
function blocked(engine, q, boxes) {
  for (const p of engine.players.values()) if (!p.body.dead && p.body.overlapsBlock(...q, boxes)) return true;
  return engine.entities.mobs.some((m) => m.overlapsBlock(...q, boxes));
}

/** Opens or closes the door hit, unless its new panel would overlap a player or a creature. */
export function toggleBlock(engine, b) {
  const [x, y, z] = b.hit;
  const r = toggleAt(engine.world, x, y, z, (p, boxes) => blocked(engine, p, boxes));
  if (!r) return false;
  engine.broadcast(EV.SOUND, { name: 'door', opts: { mat: BLOCKS[b.id].sound === 'wood' ? 'wood' : 'metal', open: r.open, pos: [x + 0.5, y + 0.5, z + 0.5] } });
  return true;
}

/** What a stack places: a block's own id, or the crop stage an item plants (its `plants`), else null. */
export function placeableId(stack) {
  if (!stack) return null;
  if (isBlockId(stack.id)) return stack.id;
  return ITEMS[stack.id]?.plants ?? null;
}

/**
 * Where and as what a held block goes when placed against the block hit: { p, id, def } or null,
 * plus `also: { p, id }` for a second block placed with it (a door's upper half). Slabs go in the
 * top or bottom half, and one slab on the other half of the same kind of slab makes the full block;
 * stairs face away from the placer, and blocks with a front (furnace, chest) towards them; doors,
 * trapdoors and ladders as doors.js says. `look` is the way the placer looks; `exact` (a mod
 * placing) puts it in the cell beside b.hit even where the block hit is replaceable.
 */
export function placement(world, b, id, look, exact = false) {
  let def = BLOCKS[id];
  if (def.door) {
    const d = doorPlacement(world, b, id, look);
    return d && { p: d.lower.p, id: d.lower.id, def: BLOCKS[d.lower.id], also: d.upper };
  }
  if (def.shape === 'trapdoor') {
    const d = trapdoorPlacement(world, b, id, look);
    return d && { p: d.p, id: d.id, def: BLOCKS[d.id] };
  }
  if (def.shape === 'ladder') {
    const d = ladderPlacement(world, b, id);
    return d && { p: d.p, id: d.id, def: BLOCKS[d.id] };
  }
  // A slab onto the inner face of the same kind of slab (the same halves, def.slabs) fills that
  // block, if it has one (def.base): a mod slab whose full block is Stone does not join Stone Slab.
  // A mod placing exactly (api.world.placeBlock) only ever fills its own cell.
  const hitDef = BLOCKS[b.id];
  if (!exact && def.shape === 'slab' && def.base !== undefined && hitDef.slabs === def.slabs && b.normal[1] === (hitDef.half === 'bottom' ? 1 : -1)) {
    return { p: b.hit, id: def.base, def: BLOCKS[def.base], merge: true };
  }
  let p = b.hit.map((v, i) => v + b.normal[i]);
  if (REPLACEABLE[b.id] && !isFluid(b.id) && !exact) p = b.hit;
  const cur = world.getBlock(...p);
  let placeId = id;
  if (def.shape === 'slab') {
    // Top half when clicking a block's underside or the upper half of its side.
    const up = b.normal[1] < 0 || (b.normal[1] === 0 && b.point && b.point[1] - b.hit[1] > 0.5);
    placeId = def.slabs[up ? 'top' : 'bottom'];
    const curDef = BLOCKS[cur];
    if (def.base !== undefined && curDef.slabs === def.slabs && curDef.half !== BLOCKS[placeId].half) {
      return { p, id: def.base, def: BLOCKS[def.base], merge: true };
    }
    def = BLOCKS[placeId];
  } else if (def.shape === 'stairs') {
    const [lx, , lz] = look;
    placeId = def.stairs[facingFromLook(lx, lz)];
    def = BLOCKS[placeId];
  } else if (def.pillars) {
    // A mod pillar (1.4) lies along the axis of the face clicked.
    placeId = def.pillars[b.normal[0] ? 'x' : b.normal[2] ? 'z' : 'y'];
    def = BLOCKS[placeId];
  } else if (def.facings) {
    // A furnace or chest: its front towards the placer (the opposite way to stairs).
    const [lx, , lz] = look;
    placeId = def.facings[facingFromLook(-lx, -lz)];
    def = BLOCKS[placeId];
  }
  if (!REPLACEABLE[cur]) return null;
  // A torch goes on the side of a block too (not on the underside).
  if (id === B.TORCH && p !== b.hit && b.normal[1] === 0) {
    if (!solidFace(b.id, faceOf(b.normal))) return null;
    placeId = wallTorchFacing(-b.normal[0], -b.normal[2]);
    def = BLOCKS[placeId];
  } else if (id === B.TORCH && p !== b.hit && b.normal[1] < 0) return null;
  return { p, id: placeId, def };
}

/**
 * Places block `id` against the block hit; returns whether it did. `by` is the mod placing it
 * (api.world.placeBlock, with its `look` and an exact cell), null for the player `ps`.
 */
export function placeBlock(engine, ps, b, id, look, by = null) {
  const world = engine.world;
  const pl = placement(world, b, id, look, by !== null);
  if (!pl) return false;
  const { p, def } = pl;
  // Every block it places (both halves of a door) must be clear of the players and the creatures.
  for (const [q, qid] of [[p, pl.id], ...(pl.also ? [[pl.also.p, pl.also.id]] : [])]) {
    if (!BLOCKS[qid].solid) continue;
    if (blocked(engine, q, blockBoxes(qid))) return false;
  }
  if (def.support) {
    const below = world.getBlock(p[0], p[1] - 1, p[2]);
    // It stands on a block whose top is whole (not on a bottom slab or the low side of stairs).
    if (!solidFace(below, 2)) return false;
    if (def.shape === 'cross' && ![B.GRASS, B.DIRT, B.SNOW, B.SAND, B.RED_SAND, B.COARSE_DIRT, B.MUD, B.MOSS, B.BLACK_SAND].includes(below)) return false;
  }
  if (def.hang && !hangsFrom(world.getBlock(p[0], p[1] + 1, p[2]))) return false;
  if (def.crop && !isFarmland(world.getBlock(p[0], p[1] - 1, p[2]))) return false; // crops are planted on farmland only
  if (by === null && (denied(engine, ps, ...p) || (pl.also && denied(engine, ps, ...pl.also.p)))) return false;
  const before = world.getBlock(...p);
  if (!world.setBlock(...p, pl.id)) return false;
  if (pl.also && !world.setBlock(...pl.also.p, pl.also.id)) { world.setBlock(...p, before); return false; }
  if (by !== null) emitModEvent('blockPlaced', { x: p[0], y: p[1], z: p[2], id: pl.id, by, player: null });
  else {
    emitModEvent('blockPlaced', { x: p[0], y: p[1], z: p[2], id: pl.id, by: null, player: ps });
    engine.track(ps, 'place', { id: pl.id, y: p[1], top: WH - 1 });
  }
  engine.broadcast(EV.SOUND, { name: 'place', opts: { mat: def.sound, pos: p } });
  return true;
}

/**
 * api.world.placeBlock (mod API 1.4): what the item places goes into cell x, y, z as a player would
 * place it against the side `face` of that cell ([dx, dy, dz] towards the block it rests on),
 * looking along `look`. Nothing is taken from an inventory.
 */
export function placeAs(engine, by, item, x, y, z, face, look) {
  const id = placeableId({ id: item });
  if (id === null || id === undefined) return false;
  const hit = [x + face[0], y + face[1], z + face[2]];
  const b = { hit, normal: [-face[0], -face[1], -face[2]], id: engine.world.getBlock(...hit) };
  return placeBlock(engine, null, b, id, look, by);
}

/**
 * One right-click action on the block hit (a held right-click): a hoe tills grass or dirt;
 * anything else places the held block or plants the held seed. Returns whether it did something.
 */
export function useOn(engine, ps, h) {
  const b = toHit(h);
  if (!b || ps.body.dead) return false;
  const [x, y, z] = b.hit;
  if (engine.world.getBlock(x, y, z) !== b.id || !inReach(ps, x, y, z)) return false;
  if (heldTool(ps)?.type === 'hoe') {
    // Aiming at a plant (tall grass) tills the ground under it; the plant goes.
    const under = REPLACEABLE[b.id] && !isFluid(b.id) ? 1 : 0;
    if (denied(engine, ps, x, y - under, z)) return false;
    if (!tillAt(engine.world, x, y - under, z)) return false;
    useTool(engine, ps);
    engine.broadcast(EV.SOUND, { name: 'dig', opts: { mat: 'dirt', pos: b.hit } });
    return true;
  }
  const id = placeableId(ps.inv.slots[ps.selected]);
  if (id === null || !placeBlock(engine, ps, b, id, ps.body.look())) return false;
  if (ps.body.survival) { ps.inv.takeOne(ps.selected); engine.send(ps.id, EV.INVENTORY); }
  return true;
}
