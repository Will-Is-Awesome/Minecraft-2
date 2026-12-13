// First-person player: movement, swimming, flying and survival stats.
import { BLOCKS, B, SOLID, isWater, isLava, isFluid } from './blocks.js';
import { Body } from './physics.js';

// Lava: damage every LAVA_EVERY seconds while the body touches it.
export const LAVA_DAMAGE = 4, LAVA_EVERY = 0.5;

export const EYE = 1.62;
/** Up or down a ladder, in blocks per second. */
export const CLIMB_SPEED = 3;

/**
 * Where a body loaded at pos ([x, y, z], feet) can safely be: pos itself unless the body
 * (half width `half`, height `height`) touches lava; then, centred in its column, the first
 * floor at or above its feet with two free cells (not solid, no water or lava) on it; null
 * when there is none below `top` (the caller then uses the spawn). getBlock(x, y, z) gives ids.
 */
export function safeFromLava(getBlock, pos, half, height, top) {
  const [px, py, pz] = pos;
  let hot = false;
  for (let y = Math.floor(py); y <= Math.floor(py + height - 1e-7) && !hot; y++) {
    for (let z = Math.floor(pz - half); z <= Math.floor(pz + half - 1e-7) && !hot; z++) {
      for (let x = Math.floor(px - half); x <= Math.floor(px + half - 1e-7); x++) if (isLava(getBlock(x, y, z))) { hot = true; break; }
    }
  }
  if (!hot) return pos;
  const x = Math.floor(px), z = Math.floor(pz);
  const free = (y) => { const b = getBlock(x, y, z); return !SOLID[b] && !isFluid(b); };
  for (let y = Math.max(1, Math.floor(py)); y + 1 < top; y++) {
    if (SOLID[getBlock(x, y - 1, z)] && free(y) && free(y + 1)) return [x + 0.5, y + 0.01, z + 0.5];
  }
  return null;
}

export class Player extends Body {
  constructor(world) {
    super(world, 0.3, 1.8);
    this.pos = [0.5, 80, 0.5];
    this.stepHeight = 0.5; // walks up slabs and stairs without jumping
    this.yaw = 0;
    this.pitch = 0;
    this.fly = false;
    this.headInWater = false;
    this.headInLava = false;
    this.lavaTimer = 0;   // seconds to the next lava damage while touching lava
    this.deathCause = null; // 'lava' when lava dealt the last damage
    this.mode = 'survival';
    this.health = 20;
    this.hunger = 20;
    this.saturation = 5;
    this.exhaustion = 0;
    this.air = 10;
    this.invuln = 0;
    this.hurtTime = 0;
    this.regenTimer = 0;
    this.starveTimer = 0;
    this.drownTimer = 0;
    this.dead = false;
    this.bob = 0;
    this.onHurt = null; // (amount) callback
    this.armor = null;  // an Armor (armor.js) over the inventory's armor slots
    this.onArmorBreak = null; // (stacks) callback: worn pieces that just broke
    this.onDeath = null;
    this.onLand = null;
    this.onLadder = false; // the body is in the cell of a block with `climb`, not flying, not in a fluid
  }

  get survival() { return this.mode === 'survival'; }

  eye() {
    const bob = this.bobbing !== false && this.onGround && !this.fly ? Math.sin(this.bob * 2) * 0.05 * Math.min(1, Math.hypot(this.vel[0], this.vel[2]) / 4) : 0;
    return [this.pos[0], this.pos[1] + EYE + bob, this.pos[2]];
  }

  look() {
    const cp = Math.cos(this.pitch);
    return [-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp];
  }

  /**
   * A hit. cause: 'mob', 'fall', 'cactus', 'lava' (armor reduces these), 'drown', 'starve', 'void',
   * or none (a mod's damage). force: lands even while invulnerable from another hurt (lava keeps its
   * own clock). A hit the armor takes all of still knocks back, wears the armor and makes the player
   * invulnerable for a moment, but does not flash or sound.
   */
  damage(amount, knock, cause = null, force = false) {
    if (!this.survival || this.dead || (this.invuln > 1e-6 && !force) || amount <= 0) return;
    let dealt = amount;
    if (this.armor) {
      const r = this.armor.absorb(amount, cause);
      dealt = r.dealt;
      if (r.broke.length && this.onArmorBreak) this.onArmorBreak(r.broke);
    }
    this.deathCause = cause;
    this.health = Math.max(0, this.health - dealt);
    this.invuln = 0.5;
    if (dealt > 0) this.hurtTime = 0.4;
    this.exhaustion += 0.1;
    if (knock) {
      this.vel[0] += knock[0] * 6;
      this.vel[2] += knock[2] * 6;
      this.vel[1] = Math.max(this.vel[1], 4.5);
    }
    if (dealt > 0 && this.onHurt) this.onHurt(dealt, knock);
    if (this.health <= 0) {
      this.dead = true;
      if (this.onDeath) this.onDeath();
    }
  }

  eat(food, sat) {
    this.hunger = Math.min(20, this.hunger + food);
    this.saturation = Math.min(this.hunger, this.saturation + sat);
  }

  // Is there a block with `climb` (a ladder), or an open trapdoor straight above one (a roof hatch
  // over a ladder, climbed through onto the roof), in the body's own column (the cell its centre
  // is over), anywhere from the feet to the top of the body? A body that only brushes a ladder's
  // cell from the next one does not climb.
  inClimbable() {
    const [px, py, pz] = this.pos, w = this.world;
    const x = Math.floor(px), z = Math.floor(pz);
    for (let y = Math.floor(py); y <= Math.floor(py + this.height - 1e-7); y++) {
      const def = BLOCKS[w.getBlock(x, y, z)];
      if (def.climb) return true;
      if (def.shape === 'trapdoor' && def.state?.open && BLOCKS[w.getBlock(x, y - 1, z)].climb) return true;
    }
    return false;
  }

  respawnStats() {
    this.health = 20; this.hunger = 20; this.saturation = 5; this.exhaustion = 0; this.air = 10;
    this.dead = false; this.vel = [0, 0, 0]; this.fallDist = 0; this.invuln = 1;
  }

  /** One step: move, then hunger, air and damage (what a single page used to do every frame). */
  update(dt, input) {
    if (this.dead) return;
    this.survive(dt, this.walk(dt, input));
  }

  /**
   * Walk the body one step from the player's input (the player's game does this). Returns
   * { moved, landedFall }: the distance walked across the ground and the height of a fall that
   * ended this step, for survive.
   */
  walk(dt, input) {
    if (this.dead) return { moved: 0, landedFall: 0 };
    const w = this.world;
    const [px, py, pz] = this.pos;
    this.updateWater();
    const head = w.getBlock(Math.floor(px), Math.floor(py + EYE), Math.floor(pz));
    this.headInWater = isWater(head);
    this.headInLava = isLava(head);
    if (!this.survival) this.health = 20;

    const fwd = (input.forward ? 1 : 0) - (input.back ? 1 : 0);
    const str = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    let wx = -sy * fwd + cy * str, wz = -cy * fwd - sy * str;
    const len = Math.hypot(wx, wz);
    if (len > 0) { wx /= len; wz /= len; }
    const canSprint = input.sprint && fwd > 0 && (!this.survival || this.hunger > 6);
    this.sprinting = canSprint && len > 0;

    const v = this.vel;
    this.onLadder = !this.fly && !this.inWater && this.inClimbable();
    if (this.fly) {
      const speed = input.sprint ? 22 : 11;
      const k = Math.min(1, dt * 10);
      v[0] += (wx * speed - v[0]) * k;
      v[2] += (wz * speed - v[2]) * k;
      v[1] += (((input.jump ? 1 : 0) - (input.down ? 1 : 0)) * speed - v[1]) * k;
    } else {
      let speed = canSprint ? 5.6 : 4.3;
      if (input.down && !this.inWater) speed = 1.6; // sneak
      // Water slows you; lava (inWater too) to half of that.
      const swim = this.inLava ? 0.5 : 1;
      if (this.inWater) speed *= 0.55 * swim;
      const slippery = this.onGround && BLOCKS[this.groundBlock()].slippery;
      const accel = this.onGround ? (slippery ? 1.6 : 14) : this.inWater ? 6 * swim : 3.5;
      const k = Math.min(1, dt * accel);
      v[0] += (wx * speed - v[0]) * k;
      v[2] += (wz * speed - v[2]) * k;
      if (this.inWater) {
        v[1] -= 9 * dt;
        v[1] *= Math.max(0, 1 - 2.5 * dt);
        if (input.jump) v[1] = this.hitWall ? 6 * swim : Math.min(v[1] + 26 * dt * swim, 3.4 * swim);
      } else if (this.onLadder) {
        // No gravity on a ladder: up while jumping or pushing forward against a wall, held while
        // sneaking, else down; never a fall (climbing costs no hunger: only walking does). Sneaking
        // on the floor of a ladder's cell keeps pressing down, so the body stays on the ground and
        // the sneak edge guard below (which needs onGround) still works.
        const hold = this.onGround ? -CLIMB_SPEED : 0;
        v[1] = input.jump || (fwd > 0 && this.hitWall) ? CLIMB_SPEED : input.down ? hold : -CLIMB_SPEED;
        this.fallDist = 0;
      } else {
        v[1] -= 28 * dt;
        if (input.jump && this.onGround) {
          v[1] = 8.4;
          this.exhaustion += this.sprinting ? 0.2 : 0.05;
          if (this.sprinting) { v[0] += wx * 1.5; v[2] += wz * 1.5; }
        }
      }
      v[1] = Math.max(v[1], -55);
    }

    // Sneaking keeps you from walking off edges.
    const before = [this.pos[0], this.pos[2]];
    this.move(dt);
    if (input.down && !this.fly && this.onGround && !this.inWater) {
      const [ax, , az] = this.pos;
      const below = (x, z) => w.getBlock(Math.floor(x), Math.floor(this.pos[1] - 0.5), Math.floor(z));
      const supported = (x, z) => [[-0.29, -0.29], [0.29, -0.29], [-0.29, 0.29], [0.29, 0.29]].some(([ox, oz]) => BLOCKS[below(x + ox, z + oz)].solid);
      if (!supported(ax, az)) { this.pos[0] = before[0]; this.pos[2] = before[1]; }
    }
    if (this.fly && this.onGround && input.down) this.fly = false;
    if (this.fly) this.fallDist = 0;
    if (this.onLadder) { this.fallDist = 0; this.landedFall = 0; }

    const moved = Math.hypot(this.pos[0] - before[0], this.pos[2] - before[1]);
    this.bob += moved * 1.6;
    if (this.landedFall > 0 && this.onLand) this.onLand(this.landedFall);
    return { moved, landedFall: this.landedFall };
  }

  /**
   * Hunger, air, regeneration and damage for one step the body moved (the engine does this, from
   * the player's report: `moved` across the ground and `landedFall`, the fall that ended).
   * headInWater (drowning) is as move found it at the start of the step.
   */
  survive(dt, { moved = 0, landedFall = 0 } = {}) {
    if (this.dead) return;
    this.invuln = Math.max(0, this.invuln - dt);
    this.hurtTime = Math.max(0, this.hurtTime - dt);
    if (!this.survival) { this.air = 10; return; }

    // Fall damage
    if (landedFall > 3.4) this.damage(Math.floor(landedFall - 3), null, 'fall');
    // Cactus
    if (this.touching(B.CACTUS)) this.damage(1, null, 'cactus');
    // Lava: at once on contact, then every LAVA_EVERY seconds, whatever else has just hurt.
    if (this.touchingLava()) {
      this.lavaTimer -= dt;
      if (this.lavaTimer <= 1e-6) { this.lavaTimer = LAVA_EVERY; this.damage(LAVA_DAMAGE, null, 'lava', true); }
    } else this.lavaTimer = 0;
    // Drowning
    if (this.headInWater) {
      this.air -= dt;
      if (this.air <= 0) {
        this.air = 0;
        this.drownTimer += dt;
        if (this.drownTimer >= 1) { this.drownTimer = 0; this.damage(2, null, 'drown'); }
      }
    } else {
      this.air = Math.min(10, this.air + dt * 5);
      this.drownTimer = 0;
    }
    // Hunger
    this.exhaustion += dt * 0.008 + moved * (this.sprinting ? 0.1 : 0.01);
    while (this.exhaustion >= 4) {
      this.exhaustion -= 4;
      if (this.saturation > 0) this.saturation = Math.max(0, this.saturation - 1);
      else this.hunger = Math.max(0, this.hunger - 1);
    }
    if (this.hunger >= 18 && this.health < 20) {
      this.regenTimer += dt;
      if (this.regenTimer >= 3) { this.regenTimer = 0; this.health = Math.min(20, this.health + 1); this.exhaustion += 3; }
    } else this.regenTimer = 0;
    if (this.hunger <= 0) {
      this.starveTimer += dt;
      if (this.starveTimer >= 4) { this.starveTimer = 0; if (this.health > 1) this.damage(1, null, 'starve'); }
    }
  }
}
