// Shared AABB physics for the player and creatures, plus raycasting helpers.
import { BLOCKS, B, SOLID, isWater, blockBox } from './blocks.js';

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
    this.inWater = false;
    this.fallDist = 0;
    this.landedFall = 0;
  }

  collides() {
    const [px, py, pz] = this.pos;
    const h = this.half;
    const x0 = Math.floor(px - h), x1 = Math.floor(px + h - 1e-7);
    const y0 = Math.floor(py), y1 = Math.floor(py + this.height - 1e-7);
    const z0 = Math.floor(pz - h), z1 = Math.floor(pz + h - 1e-7);
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      if (SOLID[this.world.getBlock(x, y, z)]) return true;
    }
    return false;
  }

  overlapsBlock(x, y, z) {
    const [px, py, pz] = this.pos, h = this.half;
    return px + h > x && px - h < x + 1 && py + this.height > y && py < y + 1 && pz + h > z && pz - h < z + 1;
  }

  // Which blocks the body is touching (for cactus damage etc).
  touching(id) {
    const [px, py, pz] = this.pos, h = this.half + 0.02;
    for (let y = Math.floor(py - 0.02); y <= Math.floor(py + this.height); y++) {
      for (let z = Math.floor(pz - h); z <= Math.floor(pz + h); z++) {
        for (let x = Math.floor(px - h); x <= Math.floor(px + h); x++) if (this.world.getBlock(x, y, z) === id) return true;
      }
    }
    return false;
  }

  moveAxis(a, delta) {
    if (delta === 0) return false;
    this.pos[a] += delta;
    if (!this.collides()) return false;
    const pos = this.pos[a];
    if (a === 1) this.pos[1] = delta > 0 ? Math.floor(pos + this.height) - this.height - SKIN : Math.floor(pos) + 1 + SKIN;
    else this.pos[a] = delta > 0 ? Math.floor(pos + this.half) - this.half - SKIN : Math.floor(pos - this.half) + 1 + this.half + SKIN;
    if (this.collides()) this.pos[a] = pos - delta;
    this.vel[a] = 0;
    return true;
  }

  updateWater() {
    const [px, py, pz] = this.pos;
    this.inWater = isWater(this.world.getBlock(Math.floor(px), Math.floor(py + 0.4), Math.floor(pz)));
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
      if (this.moveAxis(0, dx / steps)) this.hitWall = true;
      if (this.moveAxis(2, dz / steps)) this.hitWall = true;
    }
    if (this.inWater) this.fallDist = 0;
    else if (!this.onGround && dy < 0) this.fallDist -= dy;
    if (this.onGround && !wasGround) { this.landedFall = this.fallDist; this.fallDist = 0; }
    if (this.onGround) this.fallDist = 0;
  }
}

// Voxel DDA raycast against targetable blocks (anything but air and water).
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
    if (id !== B.AIR && !isWater(id) && BLOCKS[id].hardness !== undefined) {
      const box = blockBox(id);
      if (!box) return { hit: [x, y, z], normal, id, t };
      // A smaller block (torch, plant): the ray has to hit its own box, else it goes past.
      const min = [x + box[0][0], y + box[0][1], z + box[0][2]], max = [x + box[1][0], y + box[1][1], z + box[1][2]];
      const bt = rayBox(origin, dir, min, max);
      if (bt !== null && bt <= maxDist) return { hit: [x, y, z], normal: boxNormal(origin, dir, bt, min, max), id, t: bt, box };
    }
    if (tmx < tmy && tmx < tmz) { x += sx; t = tmx; tmx += tdx; normal = [-sx, 0, 0]; }
    else if (tmy < tmz) { y += sy; t = tmy; tmy += tdy; normal = [0, -sy, 0]; }
    else { z += sz; t = tmz; tmz += tdz; normal = [0, 0, -sz]; }
  }
  return null;
}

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
