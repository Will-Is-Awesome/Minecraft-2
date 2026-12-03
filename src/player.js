// First-person player: movement, collision, swimming, flying, block raycasting.
import { BLOCKS, B } from './blocks.js';

const HALF = 0.3;      // half width
const HEIGHT = 1.8;
const EYE = 1.62;
const SKIN = 0.0005;

export class Player {
  constructor(world) {
    this.world = world;
    this.pos = [0.5, 80, 0.5];
    this.vel = [0, 0, 0];
    this.yaw = 0;
    this.pitch = 0;
    this.onGround = false;
    this.fly = false;
    this.inWater = false;
    this.headInWater = false;
    this.hitWall = false;
  }

  eye() {
    return [this.pos[0], this.pos[1] + EYE, this.pos[2]];
  }

  look() {
    const cp = Math.cos(this.pitch);
    return [-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp];
  }

  solid(x, y, z) {
    return BLOCKS[this.world.getBlock(x, y, z)].solid;
  }

  collides() {
    const [px, py, pz] = this.pos;
    const x0 = Math.floor(px - HALF), x1 = Math.floor(px + HALF - 1e-7);
    const y0 = Math.floor(py), y1 = Math.floor(py + HEIGHT - 1e-7);
    const z0 = Math.floor(pz - HALF), z1 = Math.floor(pz + HALF - 1e-7);
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      if (this.solid(x, y, z)) return true;
    }
    return false;
  }

  // Would a block at (x,y,z) overlap the player's body?
  overlapsBlock(x, y, z) {
    const [px, py, pz] = this.pos;
    return px + HALF > x && px - HALF < x + 1 && py + HEIGHT > y && py < y + 1 && pz + HALF > z && pz - HALF < z + 1;
  }

  moveAxis(a, delta) {
    if (delta === 0) return false;
    this.pos[a] += delta;
    if (!this.collides()) return false;
    const pos = this.pos[a];
    if (a === 1) {
      this.pos[1] = delta > 0 ? Math.floor(pos + HEIGHT) - HEIGHT - SKIN : Math.floor(pos) + 1 + SKIN;
    } else {
      this.pos[a] = delta > 0 ? Math.floor(pos + HALF) - HALF - SKIN : Math.floor(pos - HALF) + 1 + HALF + SKIN;
    }
    // If snapping didn't resolve it (e.g. spawned inside a block), undo the move.
    if (this.collides()) this.pos[a] = pos - delta;
    this.vel[a] = 0;
    return true;
  }

  update(dt, input) {
    const w = this.world;
    const [px, py, pz] = this.pos;
    this.inWater = w.getBlock(Math.floor(px), Math.floor(py + 0.4), Math.floor(pz)) === B.WATER;
    this.headInWater = w.getBlock(Math.floor(px), Math.floor(py + EYE), Math.floor(pz)) === B.WATER;

    const fwd = (input.forward ? 1 : 0) - (input.back ? 1 : 0);
    const str = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    let wx = -sy * fwd + cy * str, wz = -cy * fwd - sy * str;
    const len = Math.hypot(wx, wz);
    if (len > 0) { wx /= len; wz /= len; }

    const v = this.vel;
    if (this.fly) {
      const speed = input.sprint ? 22 : 11;
      const k = Math.min(1, dt * 10);
      v[0] += (wx * speed - v[0]) * k;
      v[2] += (wz * speed - v[2]) * k;
      v[1] += (((input.jump ? 1 : 0) - (input.down ? 1 : 0)) * speed - v[1]) * k;
    } else {
      let speed = input.sprint ? 5.6 : 4.3;
      if (this.inWater) speed *= 0.55;
      const accel = this.onGround ? 14 : this.inWater ? 6 : 3.5;
      const k = Math.min(1, dt * accel);
      v[0] += (wx * speed - v[0]) * k;
      v[2] += (wz * speed - v[2]) * k;
      if (this.inWater) {
        v[1] -= 9 * dt;
        v[1] *= Math.max(0, 1 - 2.5 * dt);
        if (input.jump) v[1] = this.hitWall ? 6 : Math.min(v[1] + 26 * dt, 3.4);
      } else {
        v[1] -= 28 * dt;
        if (input.jump && this.onGround) v[1] = 8.4;
      }
      v[1] = Math.max(v[1], -55);
    }

    const dx = v[0] * dt, dy = v[1] * dt, dz = v[2] * dt;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / 0.4));
    this.onGround = false;
    this.hitWall = false;
    for (let i = 0; i < steps; i++) {
      if (this.moveAxis(1, dy / steps) && dy < 0) this.onGround = true;
      if (this.moveAxis(0, dx / steps)) this.hitWall = true;
      if (this.moveAxis(2, dz / steps)) this.hitWall = true;
    }
    if (this.fly && this.onGround && input.down) this.fly = false; // landing ends flight
  }
}

// Voxel DDA raycast. Returns { hit:[x,y,z], normal:[nx,ny,nz], id } or null.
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
    if (id !== B.AIR && id !== B.WATER) return { hit: [x, y, z], normal, id };
    if (tmx < tmy && tmx < tmz) { x += sx; t = tmx; tmx += tdx; normal = [-sx, 0, 0]; }
    else if (tmy < tmz) { y += sy; t = tmy; tmy += tdy; normal = [0, -sy, 0]; }
    else { z += sz; t = tmz; tmz += tdz; normal = [0, 0, -sz]; }
  }
  return null;
}
