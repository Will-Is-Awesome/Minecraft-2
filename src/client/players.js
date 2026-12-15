// Other players on a server (multiplayer step 2): their figures glide to where the server says they
// are, their footsteps are heard where they walk, and their names float over their heads (a label
// placed every frame, hidden behind blocks by a ray cast twice a second).
import { raycast, rayBox } from '../physics.js';
import { B, BLOCKS, SOLID } from '../blocks.js';

const GLIDE = 0.1;        // seconds to reach where the server last said
const STEP_EVERY = 2.1;   // blocks walked between footsteps (as the player's own)
const HEAR_STEPS = 16;    // footsteps are heard this near
const LABEL_RANGE = 48;   // names show this near
const OCCLUDE_EVERY = 0.5;
const FIGURE_HALF = 0.3, FIGURE_HEIGHT = 1.8;

/** A player's colour from their name: [r, g, b], 0..1, the same on every game. */
export function colorOf(name) {
  let h = 2166136261;
  for (const ch of String(name)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  const hue = (h % 360) / 360, sat = 0.45 + ((h >>> 9) % 30) / 100, light = 0.42 + ((h >>> 17) % 16) / 100;
  const f = (n) => {
    const k = (n + hue * 12) % 12, a = sat * Math.min(light, 1 - light);
    return light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}

/**
 * Where a world point shows on the screen: [x, y] in CSS pixels, or null behind the camera.
 * proj and view are column-major 4x4 (as the renderer takes them).
 */
export function project(proj, view, p, width, height) {
  const v = [0, 0, 0, 0], c = [0, 0, 0, 0];
  for (let r = 0; r < 4; r++) v[r] = view[r] * p[0] + view[4 + r] * p[1] + view[8 + r] * p[2] + view[12 + r];
  for (let r = 0; r < 4; r++) c[r] = proj[r] * v[0] + proj[4 + r] * v[1] + proj[8 + r] * v[2] + proj[12 + r] * v[3];
  if (c[3] <= 0.01) return null;
  return [(c[0] / c[3] * 0.5 + 0.5) * width, (0.5 - c[1] / c[3] * 0.5) * height];
}

export class OtherPlayers {
  /** remote: the RemoteEngine. entities: drawn figures go in entities.figures. labels: a DOM element for names. */
  constructor({ remote, world, entities, audio, labels }) {
    this.remote = remote;
    this.world = world;
    this.entities = entities;
    this.audio = audio;
    this.labels = labels;
    this.figures = new Map(); // id -> figure
    this.occludeTimer = 0;
  }

  /** Follow the server's snapshot, glide, walk and step. eye: the camera. */
  update(dt, eye) {
    const seen = this.remote.others;
    for (const [id, f] of this.figures) {
      if (!seen.has(id) || !this.remote.roster.has(id)) { f.label.remove(); this.figures.delete(id); }
    }
    const k = Math.min(1, dt / GLIDE);
    for (const [id, o] of seen) {
      const who = this.remote.roster.get(id);
      if (!who) continue;
      let f = this.figures.get(id);
      if (!f) {
        const label = document.createElement('div');
        label.className = 'name-label';
        this.labels.append(label);
        f = { id, name: null, pos: [...o.pos], yaw: o.yaw, pitch: o.pitch, walk: 0, stepDist: 0, label, hidden: false };
        this.figures.set(id, f);
      }
      if (f.name !== who.name) { f.name = who.name; f.color = colorOf(who.name); f.label.textContent = who.name; }
      f.held = o.held;
      f.dead = Boolean(o.flags & 1);
      f.fly = Boolean(o.flags & 2);
      const before = [...f.pos];
      for (let a = 0; a < 3; a++) f.pos[a] += (o.pos[a] - f.pos[a]) * k;
      let d = o.yaw - f.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      f.yaw += d * k;
      f.pitch += (o.pitch - f.pitch) * k;
      const moved = Math.hypot(f.pos[0] - before[0], f.pos[2] - before[2]);
      f.speed = dt > 0 ? moved / dt : 0;
      f.walk += moved * 2.4;
      // Footsteps where they walk on the ground (as the player hears their own).
      const below = this.world.getBlock(Math.floor(f.pos[0]), Math.floor(f.pos[1] - 0.05), Math.floor(f.pos[2]));
      if (!f.fly && !f.dead && SOLID[below]) {
        f.stepDist += moved;
        if (f.stepDist > STEP_EVERY) {
          f.stepDist = 0;
          if (Math.hypot(f.pos[0] - eye[0], f.pos[1] - eye[1], f.pos[2] - eye[2]) < HEAR_STEPS) {
            this.audio.play('step', { mat: BLOCKS[below].sound, pos: [f.pos[0], f.pos[1], f.pos[2]] });
          }
        }
      }
    }
    this.entities.figures = [...this.figures.values()].filter((f) => !f.dead);
    // Names behind blocks are hidden, checked twice a second.
    this.occludeTimer -= dt;
    if (this.occludeTimer <= 0) {
      this.occludeTimer = OCCLUDE_EVERY;
      for (const f of this.figures.values()) {
        const head = [f.pos[0], f.pos[1] + 1.6, f.pos[2]];
        const dir = [head[0] - eye[0], head[1] - eye[1], head[2] - eye[2]];
        const dist = Math.hypot(...dir);
        if (dist < 0.01 || dist > LABEL_RANGE) { f.hidden = dist > LABEL_RANGE; continue; }
        const h = raycast(this.world, eye, dir.map((v) => v / dist), dist - 0.5);
        f.hidden = Boolean(h && BLOCKS[h.id].opaque && h.id !== B.AIR);
      }
    }
  }

  /**
   * The living figure a look from `eye` along `dir` lands on within maxDist: { id, t } (t: how far),
   * or null. A figure is 0.6 wide and 1.8 tall, as the player's own body.
   */
  hitTest(eye, dir, maxDist) {
    let best = null;
    for (const f of this.figures.values()) {
      if (f.dead) continue;
      const t = rayBox(eye, dir, [f.pos[0] - FIGURE_HALF, f.pos[1], f.pos[2] - FIGURE_HALF], [f.pos[0] + FIGURE_HALF, f.pos[1] + FIGURE_HEIGHT, f.pos[2] + FIGURE_HALF]);
      if (t !== null && t <= maxDist && (!best || t < best.t)) best = { id: f.id, t };
    }
    return best;
  }

  /** Put each name over its figure's head on the screen. */
  place(proj, view, width, height) {
    for (const f of this.figures.values()) {
      const at = f.dead || f.hidden ? null : project(proj, view, [f.pos[0], f.pos[1] + 2.05, f.pos[2]], width, height);
      if (!at || at[0] < -100 || at[0] > width + 100 || at[1] < -40 || at[1] > height + 40) { f.label.hidden = true; continue; }
      f.label.hidden = false;
      f.label.style.transform = `translate(${Math.round(at[0])}px, ${Math.round(at[1])}px) translate(-50%, -100%)`;
    }
  }

  clear() {
    for (const f of this.figures.values()) f.label.remove();
    this.figures.clear();
    this.entities.figures = [];
  }
}
