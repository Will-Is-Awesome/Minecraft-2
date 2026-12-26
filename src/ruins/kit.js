// The canvas a ruin is drawn on. Builders (surface.js) draw in local cells: x and z from the
// ruin's middle, its front to the north (-z), y 0 the first cell above its floor level and y -1
// the floor. The kit turns everything (blocks that face a way too) by the ruin's quarter turn and
// keeps the last block written to each cell. Pure.
import { B, BLOCKS, withState } from '../blocks.js';
import { FACINGS } from '../shapes.js';

const turnFacing = (f, turn) => FACINGS[(FACINGS.indexOf(f) + turn) & 3];
/** Block id turned by quarter turns clockwise seen from above (n -> e -> s -> w). */
export function turnBlock(id, turn) {
  const b = BLOCKS[id];
  if (!turn) return id;
  if (b.facings) return b.facings[turnFacing(b.facing, turn)];
  if (b.stairs) return b.stairs[turnFacing(b.facing, turn)];
  if (b.state && b.state.facing) return withState(id, { facing: turnFacing(b.state.facing, turn) });
  return id;
}

export class Kit {
  /**
   * hash(k): the ruin's random stream, 0..1 for a whole number k. ground(x, z): the ground's height
   * at a local column, as a local y (-1: level with the floor).
   */
  constructor({ turn = 0, hash, ground = () => -1 }) {
    this.turn = turn;
    this.hash = hash;
    this.groundAt = ground;
    this.cells = new Map(); // "x,y,z" (turned) -> [x, y, z, id]
    this.chests = [];       // { x, y, z, level } (turned)
  }

  /** A local column turned to the world's axes. */
  static turnXZ(x, z, turn) {
    return turn === 0 ? [x, z] : turn === 1 ? [-z, x] : turn === 2 ? [-x, -z] : [z, -x];
  }

  /** A random number 0..1 of a cell; salt: another one for the same cell. */
  rnd(x, y, z, salt = 0) { return this.hash(1000 + (((x + 64) * 128 + z + 64) * 128 + y + 64) * 8 + salt); }

  set(x, y, z, id) {
    const [tx, tz] = Kit.turnXZ(x, z, this.turn);
    this.cells.set(tx + ',' + y + ',' + tz, [tx, y, tz, turnBlock(id, this.turn)]);
  }

  get(x, y, z) {
    const [tx, tz] = Kit.turnXZ(x, z, this.turn);
    return this.cells.get(tx + ',' + y + ',' + tz)?.[3];
  }

  /** Every cell of a box; id: a block, or (x, y, z) -> a block or null (left alone). */
  box(x0, y0, z0, x1, y1, z1, id) {
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) {
      const v = typeof id === 'function' ? id(x, y, z) : id;
      if (v !== null && v !== undefined) this.set(x, y, z, v);
    }
  }

  clear(x0, y0, z0, x1, y1, z1) { this.box(x0, y0, z0, x1, y1, z1, B.AIR); }

  /** A chest facing a side, with loot of a level (loot.js). */
  chest(x, y, z, facing, level) {
    this.set(x, y, z, BLOCKS[B.CHEST].facings[facing]);
    const [tx, tz] = Kit.turnXZ(x, z, this.turn);
    this.chests.push({ x: tx, y, z: tz, level });
  }

  /**
   * Steps from a door at the front (z: the wall it is in) down to the ground, columns x0..x1, at most
   * n of them; ground above the floor is cut away in front of the door instead.
   */
  steps(z, x0, x1, n, key) {
    for (let x = x0; x <= x1; x++) for (let i = 1; i <= n; i++) {
      const g = this.groundAt(x, z - i);
      if (g >= 0) { this.clear(x, 0, z - i, x, Math.max(2, g), z - i); continue; }
      if (g >= -i) break;
      this.set(x, -i, z - i, B[`${key}_STAIRS_S`]);
    }
  }

  /** Takes away every block that hangs in the air: joined, side to side, to nothing at the ground. */
  prune() {
    const solid = (k) => { const c = this.cells.get(k); return c && c[3] !== B.AIR; };
    const held = new Set(), queue = [];
    const groundAt = (tx, tz) => { const [x, z] = Kit.turnXZ(tx, tz, (4 - this.turn) & 3); return this.groundAt(x, z); };
    for (const [k, [x, y, z, id]] of this.cells) if (id !== B.AIR && (y <= 0 || y <= groundAt(x, z) + 1)) { held.add(k); queue.push([x, y, z]); }
    while (queue.length) {
      const [x, y, z] = queue.pop();
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const k = (x + dx) + ',' + (y + dy) + ',' + (z + dz);
        if (!held.has(k) && solid(k)) { held.add(k); queue.push([x + dx, y + dy, z + dz]); }
      }
    }
    for (const [k, c] of this.cells) if (c[3] !== B.AIR && !held.has(k)) c[3] = B.AIR;
  }

  /** A ladder in a cell, hung on the wall on side `f` of it. */
  ladder(x, y, z, f) { this.set(x, y, z, BLOCKS[B.LADDER].facings[f]); }
}
