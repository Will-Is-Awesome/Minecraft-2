// Weather cycle: clear skies, rain/snow and thunderstorms with lightning.
import { SEA } from './consts.js';

export class Weather {
  constructor(saved, sea = SEA) {
    this.sea = sea;             // the world's sea level; bolts span it
    this.type = saved?.type ?? 'clear';
    this.timer = saved?.timer ?? 120 + Math.random() * 240;
    this.amount = this.type === 'clear' ? 0 : 1; // smoothed 0..1
    this.flash = 0;
    this.bolt = null;        // { x, z, segs, life }
    this.boltTimer = 10;
    this.onThunder = null;   // (delaySeconds, distance)
  }

  serialize() { return { type: this.type, timer: this.timer }; }

  /** cycle false: the weather stays what it is (a server's setting). */
  update(dt, eye, cycle = true) {
    if (cycle) this.timer -= dt;
    if (this.timer <= 0) {
      if (this.type === 'clear') {
        this.type = Math.random() < 0.3 ? 'storm' : 'rain';
        this.timer = 90 + Math.random() * 180;
      } else {
        this.type = 'clear';
        this.timer = 240 + Math.random() * 420;
      }
    }
    const target = this.type === 'clear' ? 0 : 1;
    this.amount += (target - this.amount) * Math.min(1, dt * 0.15);
    this.flash = Math.max(0, this.flash - dt * 2.5);
    if (this.bolt) { this.bolt.life -= dt; if (this.bolt.life <= 0) this.bolt = null; }

    if (this.type === 'storm' && this.amount > 0.7) {
      this.boltTimer -= dt;
      if (this.boltTimer <= 0) {
        this.boltTimer = 6 + Math.random() * 18;
        this.strike(eye);
      }
    }
  }

  strike(eye) {
    const a = Math.random() * Math.PI * 2, r = 30 + Math.random() * 90;
    const x = eye[0] + Math.sin(a) * r, z = eye[2] + Math.cos(a) * r;
    const segs = [];
    let px = x, pz = z;
    for (let y = this.sea + 102; y > this.sea - 28; y -= 8) {
      const nx = px + (Math.random() - 0.5) * 5, nz = pz + (Math.random() - 0.5) * 5;
      segs.push([px, y, pz, nx, y - 8, nz]);
      px = nx; pz = nz;
    }
    this.bolt = { segs, life: 0.25 };
    this.flash = 1;
    if (this.onThunder) this.onThunder(r / 120 + Math.random() * 0.5, r);
  }

  boltMesh(camYaw) {
    if (!this.bolt) return null;
    const rx = Math.cos(camYaw) * 0.35, rz = -Math.sin(camYaw) * 0.35;
    const out = [];
    for (const [x0, y0, z0, x1, y1, z1] of this.bolt.segs) {
      out.push(x0 - rx, y0, z0 - rz, x0 + rx, y0, z0 + rz, x1 + rx, y1, z1 + rz);
      out.push(x0 - rx, y0, z0 - rz, x1 + rx, y1, z1 + rz, x1 - rx, y1, z1 - rz);
    }
    return new Float32Array(out);
  }
}

// Falling rain or snow streaks around the camera; skipped where the sky is blocked.
export function precipitationMesh(world, eye, camYaw, time, amount, snow, heightCache) {
  if (amount < 0.02) return null;
  const out = [];
  const R = 14;
  const count = Math.floor(900 * amount);
  const rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
  const w = snow ? 0.06 : 0.025, h = snow ? 0.06 : 0.55;
  const span = 26;
  for (let i = 0; i < count; i++) {
    const hx = Math.sin(i * 12.9898) * 43758.5453, hz = Math.sin(i * 78.233) * 12543.123;
    const fx = hx - Math.floor(hx), fz = hz - Math.floor(hz);
    const x = Math.floor(eye[0]) + Math.floor(fx * R * 2) - R + 0.5;
    const z = Math.floor(eye[2]) + Math.floor(fz * R * 2) - R + 0.5;
    const speed = snow ? 2.2 : 16;
    const phase = (fx * 97.3 + fz * 31.7) * span;
    let y = eye[1] + span / 2 - ((time * speed + phase) % span);
    const key = Math.floor(x) * 4096 + Math.floor(z);
    let top = heightCache.get(key);
    if (top === undefined) { top = world.topSolidY(Math.floor(x), Math.floor(z)); heightCache.set(key, top); }
    if (y < top + 1) continue;
    let ox = x, oz = z;
    if (snow) { ox += Math.sin(time * 1.3 + i) * 0.4; oz += Math.cos(time * 1.1 + i * 0.7) * 0.4; }
    else { ox += (fx - 0.5) * 0.8; oz += (fz - 0.5) * 0.8; }
    const ax = ox - rx * w, az = oz - rz * w, bx = ox + rx * w, bz = oz + rz * w;
    out.push(ax, y + h, az, bx, y + h, bz, bx, y, bz, ax, y + h, az, bx, y, bz, ax, y, az);
  }
  return new Float32Array(out);
}
