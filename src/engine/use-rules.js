// Right-click and the held stack: the engine's side of a right-click press (mods' useItem, screens,
// doors, buckets), eating, picking a block, and throwing items. Each function takes the engine and
// the player's state (`ps`); hits arrive as plain objects (see blocks-rules.js toHit).
import { BLOCKS, B, isBlockId } from '../blocks.js';
import { ITEMS, I, isFood, pickItem } from '../items.js';
import { raycast, raycastSource } from '../physics.js';
import { scoop, pour, pourCell } from '../buckets.js';
import { WH } from '../consts.js';
import { emitServer as emitModEvent } from '../modding.js';
import { EV } from './events.js';
import { REACH, toHit, fromHit, inReach, toggleBlock, denied } from './blocks-rules.js';

export const EAT_SECONDS = 1.4;
// An `eat` counts once this share of EAT_SECONDS has passed since `eatStart`.
const EAT_SLACK = 0.8;

/** Mods hear of a right-click press (useItem); returns whether one prevented the game's action. */
export function fireUseItem(ps, b) {
  const s = ps.inv.slots[ps.selected];
  let prevented = false;
  emitModEvent('useItem', {
    player: ps,
    item: s ? s.id : null, count: s ? s.count : 0,
    hit: b ? { x: b.hit[0], y: b.hit[1], z: b.hit[2], id: b.id, normal: [...b.normal] } : null,
    preventDefault: () => { prevented = true; },
    // 1.4: has a mod that heard this click before already prevented the game's action?
    get defaultPrevented() { return prevented; },
  });
  return prevented;
}

/** The held stack's item when it is a bucket (empty: `scoops`; full: `pours`), else null. */
export function heldBucket(ps) {
  const s = ps.inv.slots[ps.selected];
  const it = s && !isBlockId(s.id) ? ITEMS[s.id] : null;
  return it && (it.scoops || it.pours !== undefined) ? it : null;
}

/**
 * One right-click press with a bucket. An empty one scoops the first source in reach where the
 * player looks (flowing fluid is passed over): the stack loses one, and the full bucket goes into
 * that slot if it is now empty, else into the inventory, else to the player's feet. A full one
 * pours a source where a block would be placed against b (default: the block in reach where the
 * player looks) and the slot becomes an Iron Bucket. In Creative only the world changes. Returns
 * whether it did something.
 */
export function useBucket(engine, ps, b) {
  const it = heldBucket(ps);
  if (!it || ps.body.dead) return false;
  const world = engine.world, body = ps.body, inv = ps.inv;
  if (it.scoops) {
    const src = raycastSource(world, body.eye(), body.look(), REACH);
    if (src && denied(engine, ps, src.x, src.y, src.z)) return false;
    const got = scoop(world, body.eye(), body.look(), REACH);
    if (!got) return false;
    // Mods hear of the scooped source (in any mode): never as blockBroken, no fluid is broken as a block.
    emitModEvent('bucketFilled', { x: got.x, y: got.y, z: got.z, id: ITEMS[got.filled].pours, item: got.filled, player: ps });
    const pos = [got.x + 0.5, got.y + 0.5, got.z + 0.5];
    engine.broadcast(EV.SOUND, got.filled === I.LAVA_BUCKET ? { name: 'place', opts: { mat: 'stone', pos } } : { name: 'splash', opts: { pos } });
    if (body.survival) {
      inv.takeOne(ps.selected);
      if (!inv.slots[ps.selected]) { inv.slots[ps.selected] = { id: got.filled, count: 1 }; inv.seen.add(got.filled); engine.track(ps, 'item', got.filled); }
      else if (inv.add(got.filled, 1) > 0) engine.dropAtFeet(ps, got.filled, 1);
    }
  } else {
    const target = b === undefined ? raycast(world, body.eye(), body.look(), REACH) : b;
    if (target && !inReach(ps, ...target.hit)) return false;
    if (target && Array.isArray(target.hit) && Array.isArray(target.normal) && denied(engine, ps, ...pourCell(world, target))) return false;
    const p = pour(world, target, it.pours);
    if (!p) return false;
    // Mods hear of the poured source as of any placed block (water from the palette sends the same).
    // Scooping sends bucketFilled instead of blockBroken: no fluid is ever broken as a block.
    emitModEvent('blockPlaced', { x: p[0], y: p[1], z: p[2], id: it.pours, by: null, player: ps });
    engine.track(ps, 'place', { id: it.pours, y: p[1], top: WH - 1 });
    const pos = [p[0] + 0.5, p[1] + 0.5, p[2] + 0.5];
    engine.broadcast(EV.SOUND, it.pours === B.LAVA ? { name: 'place', opts: { mat: 'stone', pos } } : { name: 'splash', opts: { pos } });
    if (body.survival) {
      const left = inv.useUp(ps.selected);
      if (left) engine.dropAtFeet(ps, left.id, left.count);
    }
  }
  engine.send(ps.id, EV.INVENTORY);
  return true;
}

/**
 * One right-click press on the block hit (or null): mods' useItem first; then a block with a
 * screen opens it (unless sneaking), a door opens or closes (unless sneaking), a bucket scoops or
 * pours. Returns { spent, screen }: spent when the press did something and holding on must not go
 * on to place or eat; screen { kind, pos } for the player's game to open. A press a mod prevented
 * also carries prevented: true; a door or a bucket, acted: whether it did something.
 */
export function use(engine, ps, h, sneaking = false) {
  const b = toHit(h);
  if (ps.body.dead) return { spent: false, screen: null };
  if (b && (engine.world.getBlock(...b.hit) !== b.id || !inReach(ps, ...b.hit))) return { spent: false, screen: null };
  if (fireUseItem(ps, b)) return { spent: true, prevented: true, screen: null };
  const def = b && BLOCKS[b.id];
  if (def?.use && !sneaking) return { spent: true, screen: { kind: def.use, pos: [...b.hit] } };
  // A press on a door is spent on it: holding on does not go on to build (or eat) behind it.
  if (def?.toggle && !sneaking) return { spent: true, screen: null, acted: toggleBlock(engine, b) };
  // A bucket acts once per press: holding on neither pours what it scooped nor scoops what it
  // poured. A press with a bucket that did nothing is not spent.
  if (heldBucket(ps)) { const acted = useBucket(engine, ps, b ?? undefined); return { spent: acted, screen: null, acted }; }
  return { spent: false, screen: null };
}

/** The player started holding right-click with food (the clock for `eat`). */
export function eatStart(engine, ps) { ps.eatStart = engine.clock(); }

/** The player held right-click with food long enough: eat it. Returns whether they ate. */
export function eat(engine, ps) {
  const s = ps.inv.slots[ps.selected], body = ps.body;
  if (!s || !isFood(s.id) || !body.survival || body.dead || body.hunger >= 20) return false;
  if (ps.eatStart === undefined || ps.eatStart === null || engine.clock() - ps.eatStart < EAT_SLACK * EAT_SECONDS) return false;
  ps.eatStart = engine.clock();
  const f = ITEMS[s.id];
  body.eat(f.food, f.sat);
  // A bowl that does not fit back in drops at the feet.
  const left = ps.inv.useUp(ps.selected);
  if (left) engine.dropAtFeet(ps, left.id, left.count);
  engine.send(ps.id, EV.SOUND, { name: 'burp', opts: {} });
  engine.send(ps.id, EV.INVENTORY);
  return true;
}

/**
 * Pick the block hit: select the hotbar slot that holds what it gives, or in Creative put a stack
 * of 64 in the selected slot. Returns the slot selected, or -1.
 */
export function pick(engine, ps, h) {
  const b = toHit(h);
  if (!b) return -1;
  const id = pickItem(engine.world.getBlock(...b.hit), ps.body.survival);
  const at = ps.inv.slots.findIndex((s, i) => i < 9 && s && s.id === id);
  if (at >= 0) ps.selected = at;
  else if (!ps.body.survival) ps.inv.slots[ps.selected] = { id, count: 64 };
  else return -1;
  engine.send(ps.id, EV.INVENTORY);
  return ps.selected;
}

/** Throw count of an item the way the player looks. */
export function throwItem(engine, ps, id, count, dur) {
  const e = ps.body.eye(), d = ps.body.look();
  engine.entities.spawnItem(id, count, e[0] + d[0] * 0.6, e[1] - 0.3 + d[1] * 0.6, e[2] + d[2] * 0.6, dur);
  const it = engine.entities.items[engine.entities.items.length - 1];
  if (it) { it.body.vel = [d[0] * 6, d[1] * 6 + 2, d[2] * 6]; it.age = -0.8; }
}

/** Throw one of the held stack, or all of it. In Creative the stack stays. */
export function throwHeld(engine, ps, all) {
  const s = ps.inv.slots[ps.selected];
  if (!s || ps.body.dead) return false;
  const n = all ? s.count : 1;
  throwItem(engine, ps, s.id, n, s.dur);
  if (ps.body.survival) { s.count -= n; if (s.count <= 0) ps.inv.slots[ps.selected] = null; }
  engine.send(ps.id, EV.INVENTORY);
  return true;
}

export { fromHit };
