// Worn armor: how much of a hit it takes, and how it wears out.
import { ITEMS, maxDur } from './items.js';
import { isBlockId } from './blocks.js';

/** Damage causes armor reduces ('player': another player's hit, where a server allows it). The void, drowning and starving go straight through, and so does damage from mods unless they name one of these (mod API 1.4). */
export const REDUCED = new Set(['mob', 'player', 'fall', 'lava', 'cactus']);

const pointsOf = (s) => (s && !isBlockId(s.id) ? ITEMS[s.id]?.armor?.points || 0 : 0);

/** The armor points of worn stacks (null for an empty slot), 0..20. */
export function armorPoints(stacks) {
  let n = 0;
  for (const s of stacks) n += pointsOf(s);
  return Math.max(0, Math.min(20, n));
}

/**
 * The armor a player wears. `stacks` is the array of four armor slots (the inventory's `armor`):
 * it is read and changed in place, so a piece that breaks leaves its slot empty.
 */
export class Armor {
  constructor(stacks) {
    this.stacks = stacks;
    // What each hit's reduction left over, in 25ths of a point of health: carried to the next hit,
    // so a run of small hits deals exactly the right share.
    this.carry = 0;
  }

  points() { return armorPoints(this.stacks); }

  /**
   * A hit of `amount` from `cause`. For a reduced cause each point takes 4% off (with the carry),
   * then every worn piece (a stack whose item has an `armor` def) wears by max(1, floor(amount / 4)); a piece worn to 0 is removed and
   * listed in `broke`. It still protects for the hit that breaks it. Other causes: all of it
   * gets through and nothing wears.
   */
  absorb(amount, cause) {
    if (!REDUCED.has(cause)) return { dealt: amount, broke: [] };
    const keep = 25 - this.points();
    let dealt;
    if (Number.isInteger(amount)) {
      const n = amount * keep + this.carry;
      dealt = Math.floor(n / 25);
      this.carry = n % 25;
    } else dealt = (amount * keep) / 25;
    const wear = Math.max(1, Math.floor(amount / 4));
    const broke = [];
    for (let i = 0; i < this.stacks.length; i++) {
      const s = this.stacks[i];
      // An empty slot, or something that is not armor (it has no points and never wears).
      if (!s || isBlockId(s.id) || !ITEMS[s.id]?.armor) continue;
      s.dur = (typeof s.dur === 'number' ? s.dur : maxDur(s.id) ?? 1) - wear;
      if (s.dur <= 0) { this.stacks[i] = null; broke.push(s); }
    }
    return { dealt, broke };
  }
}
