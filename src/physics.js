// Shared AABB physics for the player and creatures, plus raycasting helpers.
import { BLOCKS, B, SOLID, BOXES, isLava, isFluid } from './blocks.js';
import { toFrame, dirToFrame, dirFromFrame, axisNormal } from './tilt.js';

const SKIN = 0.0005;

export class Body {
  constructor(world, half, height) {
    this.world = world;
    this.half = half;
    this.height = height;
    this.pos = [0, 0, 0];
    this.vel = [0, 0, 0];
    this.onGround = false;
    this.hitWall = false;
    this.inWater = false; // in water or lava: swims
    this.inLava = false;
    this.fallDist = 0;
    this.landedFall = 0;
    this.stepHeight = 0; // how high a step it walks up without jumping (player and creatures: 0.5)
  }

  // Calls fn(x0, y0, z0, x1, y1, z1) for each solid box the body overlaps (a whole cell, or a
  // slab's or stair's own boxes) until fn returns true. Returns whether it did.
  eachBox(fn) {
    const [px, py, pz] = this.pos;
    const h = this.half;
    const bx0 = px - h, bx1 = px + h, by0 = py, by1 = py + this.height, bz0 = pz - h, bz1 = pz + h;
    const x0 = Math.floor(bx0), x1 = Math.floor(bx1 - 1e-7);
    const y0 = Math.floor(by0), y1 = Math.floor(by1 - 1e-7);
    const z0 = Math.floor(bz0), z1 = Math.floor(bz1 - 1e-7);
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const id = this.world.getBlock(x, y, z);
      if (!SOLID[id]) continue;
      const boxes = BOXES[id];
      if (!boxes) { if (fn(x, y, z, x + 1, y + 1, z + 1)) return true; continue; }
      for (const [lo, hi] of boxes) {
        const ax = x + lo[0], ay = y + lo[1], az = z + lo[2], cx = x + hi[0], cy = y + hi[1], cz = z + hi[2];
        if (cx > bx0 && ax < bx1 && cy > by0 && ay < by1 && cz > bz0 && az < bz1 && fn(ax, ay, az, cx, cy, cz)) return true;
      }
    }
    return false;
  }

  collides() {
    return this.eachBox(() => true);
  }

  // Would a block with these boxes (null: the whole cell) at (x, y, z) overlap the body?
  overlapsBlock(x, y, z, boxes = null) {
    const [px, py, pz] = this.pos, h = this.half;
    for (const [lo, hi] of boxes || [[[0, 0, 0], [1, 1, 1]]]) {
      if (px + h > x + lo[0] && px - h < x + hi[0] && py + this.height > y + lo[1] && py < y + hi[1] && pz + h > z + lo[2] && pz - h < z + hi[2]) return true;
    }
    return false;
  }

  // Which blocks the body is touching (for cactus damage etc).
  touching(id) {
    return this.touches((b) => b === id);
  }

  // Is the body touching a block for which test(id) is true?
  touches(test) {
    const [px, py, pz] = this.pos, h = this.half + 0.02;
    for (let y = Math.floor(py - 0.02); y <= Math.floor(py + this.height); y++) {
      for (let z = Math.floor(pz - h); z <= Math.floor(pz + h); z++) {
        for (let x = Math.floor(px - h); x <= Math.floor(px + h); x++) if (test(this.world.getBlock(x, y, z))) return true;
      }
    }
    return false;
  }

  // Does the body's box overlap a lava cell (contact damage)?
  touchingLava() {
    const [px, py, pz] = this.pos, h = this.half;
    for (let y = Math.floor(py); y <= Math.floor(py + this.height - 1e-7); y++) {
      for (let z = Math.floor(pz - h); z <= Math.floor(pz + h - 1e-7); z++) {
        for (let x = Math.floor(px - h); x <= Math.floor(px + h - 1e-7); x++) if (isLava(this.world.getBlock(x, y, z))) return true;
      }
    }
    return false;
  }

  // Moves along axis a; on hitting something, stops against the nearest box in the way.
  moveAxis(a, delta) {
    if (delta === 0) return false;
    if (this.collides()) return this.moveStuck(a, delta);
    const ext = a === 1 ? this.height : this.half;
    const lo0 = a === 1 ? this.pos[1] : this.pos[a] - this.half; // the body's low side before the move
    const hi0 = lo0 + (a === 1 ? this.height : 2 * this.half);
    const start = this.pos[a];
    this.pos[a] += delta;
    let stop = delta > 0 ? Infinity : -Infinity;
    this.eachBox((x0, y0, z0, x1, y1, z1) => {
      const bmin = a === 0 ? x0 : a === 1 ? y0 : z0, bmax = a === 0 ? x1 : a === 1 ? y1 : z1;
      if (delta > 0 && bmin >= hi0 - 1e-7) stop = Math.min(stop, bmin);
      else if (delta < 0 && bmax <= lo0 + 1e-7) stop = Math.max(stop, bmax);
      return false;
    });
    if (stop === Infinity || stop === -Infinity) return false;
    if (a === 1) this.pos[1] = delta > 0 ? stop - this.height - SKIN : stop + SKIN;
    else this.pos[a] = delta > 0 ? stop - ext - SKIN : stop + ext + SKIN;
    if (this.collides()) this.pos[a] = start;
    this.vel[a] = 0;
    return true;
  }

  // Inside a block already (sand fell on it, say): snap to whole cells as before slabs existed,
  // which lifts a falling body out on top, else stay put.
  moveStuck(a, delta) {
    this.pos[a] += delta;
    const pos = this.pos[a];
    if (a === 1) this.pos[1] = delta > 0 ? Math.floor(pos + this.height) - this.height - SKIN : Math.floor(pos) + 1 + SKIN;
    else this.pos[a] = delta > 0 ? Math.floor(pos + this.half) - this.half - SKIN : Math.floor(pos - this.half) + 1 + this.half + SKIN;
    if (this.collides()) this.pos[a] = pos - delta;
    this.vel[a] = 0;
    return true;
  }

  // A horizontal move that steps up onto a low obstacle (up to stepHeight, with room above)
  // instead of stopping, when the body is on the ground.
  moveFlat(a, delta, grounded) {
    const p = this.pos, start = [p[0], p[1], p[2]], v = this.vel[a], vy = this.vel[1];
    if (!this.moveAxis(a, delta)) return false;
    if (!grounded || !this.stepHeight) return true;
    const blocked = [p[0], p[1], p[2]];
    p[0] = start[0]; p[1] = start[1]; p[2] = start[2];
    this.moveAxis(1, this.stepHeight);
    const hit = this.moveAxis(a, delta);
    if (Math.abs(p[a] - start[a]) <= Math.abs(blocked[a] - start[a]) + 1e-6) {
      // Stepping gets no further: stay where the plain move stopped.
      p[0] = blocked[0]; p[1] = blocked[1]; p[2] = blocked[2];
      this.vel[1] = vy; this.vel[a] = 0;
      return true;
    }
    this.moveAxis(1, -this.stepHeight - SKIN);
    this.vel[1] = vy;
    if (!hit) this.vel[a] = v;
    return hit;
  }

  updateWater() {
    const [px, py, pz] = this.pos;
    const id = this.world.getBlock(Math.floor(px), Math.floor(py + 0.4), Math.floor(pz));
    this.inWater = isFluid(id);
    this.inLava = isLava(id);
  }

  groundBlock() {
    const [px, py, pz] = this.pos;
    return this.world.getBlock(Math.floor(px), Math.floor(py - 0.05), Math.floor(pz));
  }

  // Integrate velocity with collision.
  move(dt) {
    const v = this.vel;
    const dx = v[0] * dt, dy = v[1] * dt, dz = v[2] * dt;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / 0.4));
    const wasGround = this.onGround;
    this.onGround = false;
    this.hitWall = false;
    this.landedFall = 0;
    for (let i = 0; i < steps; i++) {
      if (this.moveAxis(1, dy / steps) && dy < 0) this.onGround = true;
      const grounded = this.onGround || (wasGround && dy <= 0);
      if (this.moveFlat(0, dx / steps, grounded)) this.hitWall = true;
      if (this.moveFlat(2, dz / steps, grounded)) this.hitWall = true;
    }
    if (this.inWater) this.fallDist = 0;
    else if (!this.onGround && dy < 0) this.fallDist -= dy;
    if (this.onGround && !wasGround) { this.landedFall = this.fallDist; this.fallDist = 0; }
    if (this.onGround) this.fallDist = 0;
  }
}

// Voxel DDA raycast against targetable blocks (anything but air, water and lava). Returns
// { hit: [x, y, z], normal, id, t, point } (point: where the ray meets the block), plus `box`
// for a block smaller than a cube (the box hit), or null.
export function raycast(world, origin, dir, maxDist) {
  let x = Math.floor(origin[0]), y = Math.floor(origin[1]), z = Math.floor(origin[2]);
  const sx = Math.sign(dir[0]), sy = Math.sign(dir[1]), sz = Math.sign(dir[2]);
  const tdx = sx ? Math.abs(1 / dir[0]) : Infinity;
  const tdy = sy ? Math.abs(1 / dir[1]) : Infinity;
  const tdz = sz ? Math.abs(1 / dir[2]) : Infinity;
  let tmx = sx ? (sx > 0 ? x + 1 - origin[0] : origin[0] - x) * tdx : Infinity;
  let tmy = sy ? (sy > 0 ? y + 1 - origin[1] : origin[1] - y) * tdy : Infinity;
  let tmz = sz ? (sz > 0 ? z + 1 - origin[2] : origin[2] - z) * tdz : Infinity;
  let normal = [0, 0, 0];
  let t = 0;
  while (t <= maxDist) {
    const id = world.getBlock(x, y, z);
    if (id !== B.AIR && !isFluid(id) && BLOCKS[id].hardness !== undefined) {
      const boxes = BOXES[id];
      if (!boxes) return { hit: [x, y, z], normal, id, t, point: at(origin, dir, t) };
      // A smaller block (slab, stairs, torch, plant): the ray has to hit one of its boxes, else it
      // goes past. The nearest box hit is the one outlined.
      let best = null;
      for (const box of boxes) {
        if (box[2]) {
          const h = rayTiltedBox(origin, dir, x, y, z, box);
          if (h && h.t <= maxDist && (!best || h.t < best.t)) best = { hit: [x, y, z], normal: h.normal, id, t: h.t, box };
          continue;
        }
        const min = [x + box[0][0], y + box[0][1], z + box[0][2]], max = [x + box[1][0], y + box[1][1], z + box[1][2]];
        const bt = rayBox(origin, dir, min, max);
        if (bt !== null && bt <= maxDist && (!best || bt < best.t)) best = { hit: [x, y, z], normal: boxNormal(origin, dir, bt, min, max), id, t: bt, box };
      }
      if (best) { best.point = at(origin, dir, best.t); return best; }
    }
    if (tmx < tmy && tmx < tmz) { x += sx; t = tmx; tmx += tdx; normal = [-sx, 0, 0]; }
    else if (tmy < tmz) { y += sy; t = tmy; tmy += tdy; normal = [0, -sy, 0]; }
    else { z += sz; t = tmz; tmz += tdz; normal = [0, 0, -sz]; }
  }
  return null;
}

/**
 * The first water or lava source on the ray before any block the ordinary ray cast would hit, as
 * { x, y, z, id }, or null. Flowing water and lava are passed through.
 */
export function raycastSource(world, origin, dir, maxDist) {
  const h = raycast(world, origin, dir, maxDist);
  const stop = h ? h.t : maxDist;
  let x = Math.floor(origin[0]), y = Math.floor(origin[1]), z = Math.floor(origin[2]);
  const sx = Math.sign(dir[0]), sy = Math.sign(dir[1]), sz = Math.sign(dir[2]);
  const tdx = sx ? Math.abs(1 / dir[0]) : Infinity;
  const tdy = sy ? Math.abs(1 / dir[1]) : Infinity;
  const tdz = sz ? Math.abs(1 / dir[2]) : Infinity;
  let tmx = sx ? (sx > 0 ? x + 1 - origin[0] : origin[0] - x) * tdx : Infinity;
  let tmy = sy ? (sy > 0 ? y + 1 - origin[1] : origin[1] - y) * tdy : Infinity;
  let tmz = sz ? (sz > 0 ? z + 1 - origin[2] : origin[2] - z) * tdz : Infinity;
  let t = 0;
  while (t <= stop) {
    // The cell of the block hit ends the search (a fluid never shares a cell with it).
    if (h && x === h.hit[0] && y === h.hit[1] && z === h.hit[2]) return null;
    const id = world.getBlock(x, y, z);
    if (id === B.WATER || id === B.LAVA) return { x, y, z, id };
    if (tmx < tmy && tmx < tmz) { x += sx; t = tmx; tmx += tdx; }
    else if (tmy < tmz) { y += sy; t = tmy; tmy += tdy; }
    else { z += sz; t = tmz; tmz += tdz; }
  }
  return null;
}

const at = (o, d, t) => [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];

// Which face of the box a ray entering at distance t comes through.
function boxNormal(o, d, t, min, max) {
  const p = [0, 1, 2].map((a) => o[a] + d[a] * t);
  let best = 0, bestDist = Infinity, sign = 0;
  for (let a = 0; a < 3; a++) {
    const dmin = Math.abs(p[a] - min[a]), dmax = Math.abs(p[a] - max[a]);
    if (dmin < bestDist) { bestDist = dmin; best = a; sign = -1; }
    if (dmax < bestDist) { bestDist = dmax; best = a; sign = 1; }
  }
  const n = [0, 0, 0];
  n[best] = sign;
  return n;
}

// Ray vs a tilted box (tilt.js) of the block at (x, y, z): the ray is taken into the box's frame,
// where the box is upright (turning keeps lengths, so t is the same). Returns { t, normal } or
// null; the normal is the axis-aligned one nearest the face entered, so placing against it works.
// The part of the box outside the block's cell (a wall torch's foot, inside the wall) is not hit.
function rayTiltedBox(origin, dir, x, y, z, box) {
  const tilt = box[2];
  const o = toFrame(tilt, [origin[0] - x, origin[1] - y, origin[2] - z]), d = dirToFrame(tilt, dir);
  const t = rayBox(o, d, box[0], box[1]);
  if (t === null) return null;
  const p = at(origin, dir, t), e = 1e-6;
  if (p[0] < x - e || p[0] > x + 1 + e || p[1] < y - e || p[1] > y + 1 + e || p[2] < z - e || p[2] > z + 1 + e) return null;
  return { t, normal: axisNormal(dirFromFrame(tilt, boxNormal(o, d, t, box[0], box[1]))) };
}

// Ray vs axis-aligned box; returns entry distance or null.
export function rayBox(o, d, min, max) {
  let t0 = 0, t1 = Infinity;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) {
      if (o[a] < min[a] || o[a] > max[a]) return null;
      continue;
    }
    let ta = (min[a] - o[a]) / d[a], tb = (max[a] - o[a]) / d[a];
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
    if (t0 > t1) return null;
  }
  return t0;
}
