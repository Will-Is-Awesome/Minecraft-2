// Creatures (Bramblebuck, Hollow), dropped items and block particles.
import { Body, rayBox } from './physics.js';
import { B, BLOCKS, T, SOLID, BOXES, isFluid, isBlockId } from './blocks.js';
import { tileU, tileV, ICON_TINT } from './textures.js';
import { I, ITEMS } from './items.js';
import { FACES } from './mesher.js';

const U = 1 / 16;

// Dropped items and particles of grass and leaves take the same fixed tints as their icons
// (the atlas draws them in neutral grey-green for the biome tint).
const WHITE = [1, 1, 1];
const TINT = { grass: ICON_TINT.grass.map((v) => v / 255), leaf: ICON_TINT.leaf.map((v) => v / 255) };
/** The tint of a block's faces when it is not in the world: [all faces, top face] (r g b, 0..1). */
export function itemTint(id) {
  const def = isBlockId(id) ? BLOCKS[id] : null;
  if (!def || !def.tint || def.tint === 'none') return [WHITE, WHITE];
  const t = TINT[def.tint] || WHITE;
  // A grass cube is tinted on its top only (its sides are drawn in colour); plants all over.
  return def.tint === 'grass' && def.shape === 'cube' ? [WHITE, t] : [t, t];
}

// Box model parts in 1/16 block units. Front of the model faces -Z.
const MODELS = {
  buck: [
    { box: [-4, 9, -9, 4, 17, 9], t: { top: T.BUCK_HIDE, bottom: T.BUCK_BELLY, side: T.BUCK_HIDE } },
    { box: [-4, 0, -8, -1, 9, -5], t: { all: T.BUCK_HIDE }, pivot: [-2.5, 9, -6.5], swing: 1 },
    { box: [1, 0, -8, 4, 9, -5], t: { all: T.BUCK_HIDE }, pivot: [2.5, 9, -6.5], swing: -1 },
    { box: [-4, 0, 5, -1, 9, 8], t: { all: T.BUCK_HIDE }, pivot: [-2.5, 9, 6.5], swing: -1 },
    { box: [1, 0, 5, 4, 9, 8], t: { all: T.BUCK_HIDE }, pivot: [2.5, 9, 6.5], swing: 1 },
    { box: [-2, 14, -12, 2, 21, -7], t: { all: T.BUCK_HIDE } },
    { box: [-3, 18, -17, 3, 24, -10], t: { front: T.BUCK_FACE, all: T.BUCK_HIDE } },
    { box: [-4, 24, -14, -3, 30, -13], t: { all: T.ANTLER } },
    { box: [3, 24, -14, 4, 30, -13], t: { all: T.ANTLER } },
    { box: [-7, 28, -14, -3, 29, -13], t: { all: T.ANTLER } },
    { box: [3, 28, -14, 7, 29, -13], t: { all: T.ANTLER } },
  ],
  hollow: [
    { box: [-4, 0, -2, -0.5, 12, 2], t: { all: T.HOLLOW_SKIN }, pivot: [-2, 12, 0], swing: 1 },
    { box: [0.5, 0, -2, 4, 12, 2], t: { all: T.HOLLOW_SKIN }, pivot: [2, 12, 0], swing: -1 },
    { box: [-4, 12, -2, 4, 24, 2], t: { all: T.HOLLOW_SKIN } },
    { box: [-7, 12, -2, -4, 24, 2], t: { all: T.HOLLOW_SKIN }, pivot: [-5.5, 22, 0], swing: 0.3, base: 1.4 },
    { box: [4, 12, -2, 7, 24, 2], t: { all: T.HOLLOW_SKIN }, pivot: [5.5, 22, 0], swing: -0.3, base: 1.4 },
    { box: [-4, 24, -4, 4, 32, 4], t: { front: T.HOLLOW_FACE, all: T.HOLLOW_SKIN }, glowFront: true },
  ],
};

// Another player on a server: a tunic in their colour, darker trousers, bare arms and a brimmed cap
// in their colour. `tint`: 'cloth' (their colour) or 'dark' (their colour, darker). `look`: turns
// with where they look up or down. Their held item is drawn in the right hand (HAND).
const FIGURE = [
  { box: [-4, 0, -2, -0.5, 11, 2], t: { all: T.FIGURE_CLOTH }, tint: 'dark', pivot: [-2.25, 11, 0], swing: 1 },
  { box: [0.5, 0, -2, 4, 11, 2], t: { all: T.FIGURE_CLOTH }, tint: 'dark', pivot: [2.25, 11, 0], swing: -1 },
  { box: [-4.5, 11, -2.5, 4.5, 21, 2.5], t: { all: T.FIGURE_CLOTH }, tint: 'cloth' },
  { box: [-7, 10, -1.5, -4.5, 21, 1.5], t: { all: T.FIGURE_SKIN }, pivot: [-5.75, 20, 0], swing: -0.8 },
  { box: [4.5, 10, -1.5, 7, 21, 1.5], t: { all: T.FIGURE_SKIN }, pivot: [5.75, 20, 0], swing: 0.8, hand: true },
  { box: [-3.5, 21, -3.5, 3.5, 28, 3.5], t: { front: T.FIGURE_FACE, all: T.FIGURE_SKIN }, pivot: [0, 21, 0], look: true },
  { box: [-4, 27, -4, 4, 29.5, 4], t: { all: T.FIGURE_CLOTH }, tint: 'cloth', pivot: [0, 21, 0], look: true },
  { box: [-4, 27, -6.5, 4, 27.75, -4], t: { all: T.FIGURE_CLOTH }, tint: 'dark', pivot: [0, 21, 0], look: true },
];
const HAND = [5.75, 10.5, -1.5]; // where the held item sits, in the right arm

export const MOB_TYPES = {
  buck: { name: 'Bramblebuck', half: 0.45, height: 1.4, health: 10, speed: 2.2, hostile: false, model: 'buck' },
  hollow: { name: 'Hollow', half: 0.3, height: 1.95, health: 20, speed: 3.0, hostile: true, model: 'hollow' },
};

let nextId = 1;
let nextItemId = 1; // items on the ground, so a server can name them to its players

export class Mob extends Body {
  constructor(world, type, x, y, z) {
    const t = MOB_TYPES[type];
    super(world, t.half, t.height);
    this.id = nextId++;
    this.type = type;
    this.def = t;
    this.pos = [x, y, z];
    this.stepHeight = 0.5; // walks up slabs and stairs
    this.health = t.health;
    this.yaw = Math.random() * Math.PI * 2;
    this.walk = 0;
    this.hurtTime = 0;
    this.attackCd = 0;
    this.lavaTimer = 0; // seconds to the next lava damage while touching lava
    this.think = 0;
    this.dir = [0, 0];
    this.fleeTime = 0;
    this.soundTimer = 3 + Math.random() * 10;
  }
}

export class EntityManager {
  /**
   * players: the players' bodies, as a function returning them (the engine's players), or one
   * body (tests). Creatures chase the nearest living player in Survival; items go to whoever
   * touches them.
   */
  constructor(world, players, audio) {
    this.world = world;
    if (typeof players === 'function') this.players = players;
    else { const one = players || null; this.players = () => (one ? [one] : []); }
    this.audio = audio;
    this.mobs = [];
    this.items = [];
    this.figures = []; // other players on a server (src/client/players.js fills it)
    this.particles = [];
    this.spawnTimer = 0;
    this.onPickup = null;   // (body, id, count, dur) -> leftover: the player whose body touched the item
    this.onPlayerHit = null;
    this.onMobKilled = null; // (type): a creature the player killed (through hurtMob)
  }

  spawnItem(id, count, x, y, z, dur) {
    if (count <= 0) return;
    const body = new Body(this.world, 0.125, 0.25);
    body.pos = [x, y, z];
    body.vel = [(Math.random() - 0.5) * 3, 4, (Math.random() - 0.5) * 3];
    this.items.push({ uid: nextItemId++, id, count, dur, body, age: 0, spin: Math.random() * 6 });
  }

  spawnParticles(blockId, x, y, z, n = 14) {
    n = Math.round(n * (this.particleScale ?? 1));
    if (n <= 0) return;
    const def = BLOCKS[blockId];
    const tile = def.side ?? T.DIRT;
    const tint = itemTint(blockId)[0]; // particles show the side texture
    for (let i = 0; i < n; i++) {
      this.particles.push({
        pos: [x + Math.random(), y + Math.random(), z + Math.random()],
        vel: [(Math.random() - 0.5) * 4, Math.random() * 4, (Math.random() - 0.5) * 4],
        life: 0.5 + Math.random() * 0.5,
        tile, tint, u: Math.floor(Math.random() * 12), v: Math.floor(Math.random() * 12),
      });
    }
  }

  spawnMob(type, x, y, z) {
    const m = new Mob(this.world, type, x, y, z);
    if (m.collides()) return null;
    this.mobs.push(m);
    return m;
  }

  // Nearest creature hit by a ray within maxDist.
  hitTest(o, d, maxDist) {
    let best = null;
    for (const m of this.mobs) {
      const h = m.half;
      const t = rayBox(o, d, [m.pos[0] - h, m.pos[1], m.pos[2] - h], [m.pos[0] + h, m.pos[1] + m.height, m.pos[2] + h]);
      if (t !== null && t <= maxDist && (!best || t < best.t)) best = { mob: m, t };
    }
    return best;
  }

  hurtMob(m, dmg, from) {
    m.health -= dmg;
    m.hurtTime = 0.35;
    const dx = m.pos[0] - from[0], dz = m.pos[2] - from[2];
    const l = Math.hypot(dx, dz) || 1;
    m.vel[0] += (dx / l) * 7;
    m.vel[2] += (dz / l) * 7;
    m.vel[1] = 5;
    m.fleeTime = 5;
    this.audio.play(m.def.hostile ? 'hollowHurt' : 'buckHurt', { pos: m.pos });
    if (m.health <= 0) this.killMob(m, true);
  }

  /** Remove a creature with its drops; byPlayer: it died of hurtMob (onMobKilled hears of it). */
  killMob(m, byPlayer = false) {
    this.mobs.splice(this.mobs.indexOf(m), 1);
    const [x, y, z] = m.pos;
    if (m.type === 'buck') {
      this.spawnItem(I.MEAT_RAW, 1 + Math.floor(Math.random() * 2), x, y + 0.5, z);
      this.spawnItem(I.HIDE, 1 + Math.floor(Math.random() * 2), x, y + 0.5, z);
    }
    if (m.type === 'hollow') {
      if (Math.random() < 0.6) this.spawnItem(I.ESSENCE, 1, x, y + 0.8, z);
      if (Math.random() < 0.3) this.spawnItem(I.COAL, 1, x, y + 0.8, z);
    }
    for (let i = 0; i < 3; i++) this.spawnParticles(m.type === 'buck' ? B.DIRT : B.COAL_ORE, x - 0.5, y + i * 0.5, z - 0.5, 6);
    if (byPlayer && this.onMobKilled) this.onMobKilled(m.type);
  }

  /** The first player's body (what one player sees). */
  get player() { return this.players()[0] || null; }

  update(dt, ctx) {
    if (this.mirror) { this.updateMirror(dt); return; }
    const players = this.players();
    // ---- Spawning ----
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = 1;
      // Around one player each second, picked at random.
      const p = players.length > 1 ? players[Math.floor(Math.random() * players.length)] : players[0];
      if (p && ctx.spawning !== false) this.trySpawn(ctx, p);
    }

    // ---- Creatures ----
    for (let i = this.mobs.length - 1; i >= 0; i--) {
      const m = this.mobs[i];
      // The nearest player (despawning, wandering away, sounds); a hostile chases the nearest
      // living player in Survival within reach instead.
      let p = null, dist = Infinity, target = null, tdist = Infinity;
      for (const q of players) {
        const d = Math.hypot(q.pos[0] - m.pos[0], q.pos[2] - m.pos[2]);
        if (d < dist) { dist = d; p = q; }
        if (m.def.hostile && q.survival && !q.dead && d < 24 && Math.abs(q.pos[1] - m.pos[1]) < 12 && d < tdist) { tdist = d; target = q; }
      }
      if (target) { p = target; dist = tdist; }
      const dx = p ? p.pos[0] - m.pos[0] : 0, dz = p ? p.pos[2] - m.pos[2] : 0, dy = p ? p.pos[1] - m.pos[1] : 0;
      if (dist > 96 || m.pos[1] < -20 || (ctx.peaceful && m.def.hostile) || !this.world.getChunk(Math.floor(m.pos[0]) >> 4, Math.floor(m.pos[2]) >> 4)) {
        this.mobs.splice(i, 1);
        continue;
      }
      m.updateWater();
      // Lava burns creatures as it burns the player: 4 every half second while touching it.
      if (m.touchingLava()) {
        m.lavaTimer -= dt;
        if (m.lavaTimer <= 1e-6) {
          m.lavaTimer = 0.5;
          m.health -= 4;
          m.hurtTime = 0.35;
          m.fleeTime = 5;
          if (m.health <= 0) { this.killMob(m); continue; }
        }
      } else m.lavaTimer = 0;
      m.hurtTime = Math.max(0, m.hurtTime - dt);
      m.attackCd = Math.max(0, m.attackCd - dt);
      m.fleeTime = Math.max(0, m.fleeTime - dt);
      m.think -= dt;
      let speed = m.def.speed;
      let mx = 0, mz = 0;
      const chasing = target !== null;
      if (chasing) {
        mx = dx / (dist || 1); mz = dz / (dist || 1);
        if (dist < 1.3 && Math.abs(dy) < 1.6 && m.attackCd <= 0) {
          m.attackCd = 1;
          p.damage(ctx.mobDamage ?? 3, [mx, 0, mz], 'mob');
          this.audio.play('hollowAttack', { pos: m.pos });
        }
        if (dist < 0.9) { mx = 0; mz = 0; }
      } else if (m.fleeTime > 0 && !m.def.hostile) {
        mx = -dx / (dist || 1); mz = -dz / (dist || 1);
        speed *= 1.8;
      } else {
        if (m.think <= 0) {
          m.think = 2 + Math.random() * 4;
          if (Math.random() < 0.55) { const a = Math.random() * Math.PI * 2; m.dir = [Math.sin(a), Math.cos(a)]; }
          else m.dir = [0, 0];
        }
        [mx, mz] = m.dir;
        speed *= 0.5;
      }
      if (m.inLava) speed *= 0.5; // wading through lava
      const k = Math.min(1, dt * (m.onGround ? 10 : 2));
      m.vel[0] += (mx * speed - m.vel[0]) * k;
      m.vel[2] += (mz * speed - m.vel[2]) * k;
      if (m.inLava) m.vel[1] = Math.min(m.vel[1] + 12 * dt, 1.25);
      else if (m.inWater) { m.vel[1] = Math.min(m.vel[1] + 24 * dt, 2.5); }
      else m.vel[1] -= 28 * dt;
      if (m.hitWall && m.onGround && (mx || mz)) m.vel[1] = 7.8;
      m.move(dt);
      const hs = Math.hypot(m.vel[0], m.vel[2]);
      m.walk += hs * dt * 3.2;
      if (mx || mz) {
        const target = Math.atan2(-mx, -mz);
        let diff = target - m.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        m.yaw += diff * Math.min(1, dt * 8);
      }
      // Hollows dissolve in sunlight
      if (m.def.hostile && ctx.day > 0.6) {
        const l = this.world.getLight(Math.floor(m.pos[0]), Math.floor(m.pos[1] + 1.6), Math.floor(m.pos[2]));
        if (l.sky >= 13) {
          m.health -= dt * 3;
          if (Math.random() < dt * 8) this.spawnParticles(B.COAL_ORE, m.pos[0] - 0.5, m.pos[1] + 1, m.pos[2] - 0.5, 1);
          if (m.health <= 0) { this.mobs.splice(this.mobs.indexOf(m), 1); continue; }
        }
      }
      m.soundTimer -= dt;
      if (m.soundTimer <= 0) {
        m.soundTimer = 6 + Math.random() * 12;
        if (dist < 32) this.audio.play(m.def.hostile ? 'hollowIdle' : 'buckIdle', { pos: m.pos });
      }
    }

    // ---- Items ----
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      const b = it.body;
      b.updateWater();
      if (b.touchingLava()) { this.items.splice(i, 1); continue; } // burnt up
      if (b.inWater) b.vel[1] = Math.min(b.vel[1] + 20 * dt, 1.5);
      else b.vel[1] -= 20 * dt;
      const fr = b.onGround ? Math.max(0, 1 - 8 * dt) : 1;
      b.vel[0] *= fr; b.vel[2] *= fr;
      b.move(dt);
      if (it.age > 300 || b.pos[1] < -20) { this.items.splice(i, 1); continue; }
      const p = it.age > 0.6 && this.onPickup ? players.find((q) => !q.dead && Math.hypot(q.pos[0] - b.pos[0], q.pos[1] + 0.8 - b.pos[1], q.pos[2] - b.pos[2]) < 1.7) : null;
      if (p) {
        const left = this.onPickup(p, it.id, it.count, it.dur);
        if (left < it.count) this.audio.play('pop', { to: p }); // heard by the player who picked it up
        if (left <= 0) this.items.splice(i, 1);
        else it.count = left;
      }
    }

    this.updateParticles(dt);
  }

  // ---------- Mirror mode (a game playing on a server) ----------
  // Creatures and items are the server's: each snapshot (`ents`, 20 a second) names where they
  // are, and they glide there over 100 ms. Nothing spawns, thinks or falls here.

  /** A snapshot: mobs [[id, type, x, y, z, yaw, hurt]], items [[uid, itemId, x, y, z]]. */
  applySnapshot(mobs, items) {
    const byId = new Map(this.mobs.map((m) => [m.id, m]));
    const keep = [];
    for (const [id, type, x, y, z, yaw, hurt] of mobs) {
      if (!MOB_TYPES[type]) continue;
      let m = byId.get(id);
      if (!m) { m = new Mob(this.world, type, x, y, z); m.id = id; m.yaw = yaw; }
      m.goal = [x, y, z];
      m.goalYaw = yaw;
      if (hurt && m.hurtTime <= 0) m.hurtTime = 0.35;
      keep.push(m);
    }
    this.mobs = keep;
    const byUid = new Map(this.items.map((it) => [it.uid, it]));
    this.items = items.map(([uid, id, x, y, z]) => {
      let it = byUid.get(uid);
      if (!it) {
        const body = new Body(this.world, 0.125, 0.25);
        body.pos = [x, y, z];
        it = { uid, id, count: 1, body, age: 0, spin: Math.random() * 6 };
      }
      it.goal = [x, y, z];
      return it;
    });
  }

  updateMirror(dt) {
    const k = Math.min(1, dt / 0.1);
    for (const m of this.mobs) {
      const before = [...m.pos];
      for (let a = 0; a < 3; a++) m.pos[a] += (m.goal[a] - m.pos[a]) * k;
      m.walk += Math.hypot(m.pos[0] - before[0], m.pos[2] - before[2]) * 3.2;
      let diff = m.goalYaw - m.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      m.yaw += diff * k;
      m.hurtTime = Math.max(0, m.hurtTime - dt);
    }
    for (const it of this.items) {
      it.age += dt;
      for (let a = 0; a < 3; a++) it.body.pos[a] += (it.goal[a] - it.body.pos[a]) * k;
    }
    this.updateParticles(dt);
  }

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const q = this.particles[i];
      q.life -= dt;
      if (q.life <= 0) { this.particles.splice(i, 1); continue; }
      q.vel[1] -= 18 * dt;
      for (let a = 0; a < 3; a++) q.pos[a] += q.vel[a] * dt;
      const fx = Math.floor(q.pos[0]), fy = Math.floor(q.pos[1]), fz = Math.floor(q.pos[2]);
      const id = this.world.getBlock(fx, fy, fz);
      if (SOLID[id]) {
        // Rest on top of what it fell into: the whole cell, or the box of a slab or stair it is inside.
        const boxes = BOXES[id];
        const lx = q.pos[0] - fx, ly = q.pos[1] - fy, lz = q.pos[2] - fz;
        const box = boxes ? boxes.find(([lo, hi]) => lx >= lo[0] && lx <= hi[0] && ly >= lo[1] && ly <= hi[1] && lz >= lo[2] && lz <= hi[2]) : null;
        if (!boxes || box) { q.pos[1] = fy + (box ? box[1][1] : 1) + 0.01; q.vel = [0, 0, 0]; }
      }
    }
  }

  trySpawn(ctx, p) {
    const w = this.world;
    const passive = this.mobs.filter((m) => !m.def.hostile).length;
    const hostile = this.mobs.length - passive;
    const pick = (rmin, rmax) => {
      const a = Math.random() * Math.PI * 2, r = rmin + Math.random() * (rmax - rmin);
      return [Math.floor(p.pos[0] + Math.sin(a) * r), Math.floor(p.pos[2] + Math.cos(a) * r)];
    };
    const ready = (x, z) => { const c = w.getChunk(x >> 4, z >> 4); return c && c.meshed; };
    if (passive < 10 && Math.random() < 0.4) {
      const [x, z] = pick(24, 56);
      if (ready(x, z)) {
        const y = w.topSolidY(x, z);
        if (w.getBlock(x, y, z) === B.GRASS && w.getLight(x, y + 1, z).sky >= 12) {
          const n = 1 + Math.floor(Math.random() * 3);
          for (let i = 0; i < n; i++) this.spawnMob('buck', x + 0.5 + Math.random() * 2, y + 1.01, z + 0.5 + Math.random() * 2);
        }
      }
    }
    if (p.survival && hostile < 10 && !ctx.peaceful) {
      for (let tries = 0; tries < 3; tries++) {
        const [x, z] = pick(18, 44);
        if (!ready(x, z)) continue;
        // Random height near the player: caves count too.
        const y = Math.floor(p.pos[1]) + Math.floor(Math.random() * 24) - 12;
        let sy = -1;
        for (let k = y; k > y - 12 && k > 1; k--) {
          if (SOLID[w.getBlock(x, k - 1, z)] && !SOLID[w.getBlock(x, k, z)] && !SOLID[w.getBlock(x, k + 1, z)] && !isFluid(w.getBlock(x, k, z))) { sy = k; break; }
        }
        if (sy < 0) continue;
        const l = w.getLight(x, sy, z);
        const eff = Math.max(l.sky * ctx.day, l.block);
        if (eff <= 5) { this.spawnMob('hollow', x + 0.5, sy + 0.01, z + 0.5); break; }
      }
    }
  }

  // ---------- Geometry (world vertex format) ----------
  /** A model part's transform: local 1/16 units, turned by `ang` about its pivot, to the world. */
  partXf(pos, cy, sy, pivot, ang) {
    const ca = Math.cos(ang), sa = Math.sin(ang);
    return (lp) => {
      let [x, y, z] = lp;
      if (pivot) {
        const py = pivot[1], pz = pivot[2];
        const yy = y - py, zz = z - pz;
        y = py + yy * ca - zz * sa;
        z = pz + yy * sa + zz * ca;
      }
      x *= U; y *= U; z *= U;
      return [pos[0] + x * cy + z * sy, pos[1] + y, pos[2] - x * sy + z * cy];
    };
  }

  /** What a figure holds, in its hand: a small cube for a block, else its sprite edge-on. */
  heldBox(id, xf, box, sk, bl) {
    const [hx, hy, hz] = HAND;
    if (isBlockId(id) && BLOCKS[id].shape === 'cube') {
      const d = BLOCKS[id];
      box([hx - 2, hy - 2, hz - 4], [hx + 2, hy + 2, hz], { top: d.top, bottom: d.bottom, side: d.side, front: d.front }, xf, sk, bl, 0, false, itemTint(id));
    } else {
      const tile = isBlockId(id) ? BLOCKS[id].icon ?? BLOCKS[id].side : ITEMS[id]?.tile;
      if (tile === undefined) return;
      box([hx - 0.25, hy - 2, hz - 7], [hx + 0.25, hy + 6, hz + 1], { all: tile }, xf, sk, bl, 0, false, itemTint(id));
    }
  }

  buildMesh(camYaw) {
    const out = [];
    const v = (x, y, z, u, vv, s, sk, bl, an, t = WHITE) => out.push(x, y, z, u, vv, s, sk, bl, an, t[0], t[1], t[2]);
    const tu = tileU, tv = tileV;
    const lightAt = (x, y, z) => {
      const l = this.world.shownLight(Math.floor(x), Math.floor(y), Math.floor(z));
      return [l.sky / 15, l.block / 15];
    };

    // Box helper: corner transform fn(local [x,y,z]) -> world
    const box = (min, max, tiles, xf, sk, bl, anim, glowFront, tint = null) => {
      for (let fi = 0; fi < 6; fi++) {
        const f = FACES[fi];
        const tile = fi === 5 && tiles.front !== undefined ? tiles.front
          : fi === 2 ? (tiles.top ?? tiles.all ?? tiles.side) : fi === 3 ? (tiles.bottom ?? tiles.all ?? tiles.side) : (tiles.side ?? tiles.all);
        const an = glowFront && fi === 5 ? 5 : anim;
        const t = tint ? tint[fi === 2 ? 1 : 0] : WHITE;
        for (const k of [0, 1, 2, 0, 2, 3]) {
          const c = f.c[k];
          const lp = [c[0] ? max[0] : min[0], c[1] ? max[1] : min[1], c[2] ? max[2] : min[2]];
          const wp = xf(lp);
          v(wp[0], wp[1], wp[2], tu(tile, c[3] ? 15.99 : 0.01), tv(tile, c[4] ? 15.99 : 0.01), f.s, sk, bl, an, t);
        }
      }
    };

    for (const m of this.mobs) {
      const [sk, bl] = lightAt(m.pos[0], m.pos[1] + 1, m.pos[2]);
      const cy = Math.cos(m.yaw), sy = Math.sin(m.yaw);
      const anim = m.hurtTime > 0 ? 4 : 0;
      const swingAmt = Math.min(1, Math.hypot(m.vel[0], m.vel[2]) / 2);
      for (const part of MODELS[m.def.model]) {
        const [x0, y0, z0, x1, y1, z1] = part.box;
        let ang = 0;
        if (part.pivot) ang = (part.base || 0) + Math.sin(m.walk) * 0.7 * swingAmt * (part.swing || 0);
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const xf = (lp) => {
          let [x, y, z] = lp;
          if (part.pivot) {
            const py = part.pivot[1], pz = part.pivot[2];
            const yy = y - py, zz = z - pz;
            y = py + yy * ca - zz * sa;
            z = pz + yy * sa + zz * ca;
          }
          x *= U; y *= U; z *= U;
          return [m.pos[0] + x * cy + z * sy, m.pos[1] + y, m.pos[2] - x * sy + z * cy];
        };
        box([x0, y0, z0], [x1, y1, z1], part.t, xf, sk, bl, anim, part.glowFront);
      }
    }

    // Other players (on a server).
    for (const f of this.figures) {
      const [sk, bl] = lightAt(f.pos[0], f.pos[1] + 1, f.pos[2]);
      const cy = Math.cos(f.yaw), sy = Math.sin(f.yaw);
      const swingAmt = Math.min(1, (f.speed || 0) / 3);
      const cloth = f.color.map((c) => c * 1.15), dark = f.color.map((c) => c * 0.5);
      const tints = { cloth: [cloth, cloth], dark: [dark, dark] };
      for (const part of FIGURE) {
        const [x0, y0, z0, x1, y1, z1] = part.box;
        const ang = part.look ? Math.max(-1.2, Math.min(1.2, f.pitch)) : Math.sin(f.walk) * 0.7 * swingAmt * (part.swing || 0);
        const xf = this.partXf(f.pos, cy, sy, part.pivot, ang);
        box([x0, y0, z0], [x1, y1, z1], part.t, xf, sk, bl, 0, false, part.tint ? tints[part.tint] : null);
        if (part.hand && f.held) this.heldBox(f.held, xf, box, sk, bl);
      }
    }

    const rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
    for (const it of this.items) {
      const b = it.body;
      const [sk, bl] = lightAt(b.pos[0], b.pos[1] + 0.2, b.pos[2]);
      const bob = Math.sin(it.age * 3) * 0.06 + 0.12;
      const isBlock = isBlockId(it.id) && BLOCKS[it.id].shape === 'cube';
      if (isBlock) {
        const a = it.age * 1.8 + it.spin, ca = Math.cos(a), sa = Math.sin(a);
        const def = BLOCKS[it.id];
        box([-0.125, 0, -0.125], [0.125, 0.25, 0.125], { top: def.top, bottom: def.bottom, side: def.side, front: def.front },
          ([x, y, z]) => [b.pos[0] + x * ca + z * sa, b.pos[1] + bob + y, b.pos[2] - x * sa + z * ca], sk, bl, 0, false, itemTint(it.id));
      } else {
        const tile = isBlockId(it.id) ? BLOCKS[it.id].icon ?? BLOCKS[it.id].side : ITEMS[it.id].tile; // a door shows its upper tile
        const s = 0.22, cy0 = b.pos[1] + bob, cy1 = cy0 + s * 2;
        const L = [b.pos[0] - rx * s, b.pos[2] - rz * s], R = [b.pos[0] + rx * s, b.pos[2] + rz * s];
        const q = [[L[0], cy1, L[1], 0, 0], [R[0], cy1, R[1], 16, 0], [R[0], cy0, R[1], 16, 16], [L[0], cy0, L[1], 0, 16]];
        const t = itemTint(it.id)[0];
        for (const k of [0, 1, 2, 0, 2, 3]) {
          const c = q[k];
          v(c[0], c[1], c[2], tu(tile, c[3] ? 15.99 : 0.01), tv(tile, c[4] ? 15.99 : 0.01), 1, sk, bl, 0, t);
        }
      }
    }

    for (const q of this.particles) {
      const [sk, bl] = lightAt(q.pos[0], q.pos[1], q.pos[2]);
      const s = 0.06;
      const [x, y, z] = q.pos;
      const corners = [[-1, 1, q.u, q.v], [1, 1, q.u + 3, q.v], [1, -1, q.u + 3, q.v + 3], [-1, -1, q.u, q.v + 3]];
      for (const k of [0, 1, 2, 0, 2, 3]) {
        const c = corners[k];
        v(x + rx * s * c[0], y + s * c[1], z + rz * s * c[0], tu(q.tile, c[2]), tv(q.tile, c[3]), 0.9, sk, bl, 0, q.tint || WHITE);
      }
    }
    return new Float32Array(out);
  }
}
