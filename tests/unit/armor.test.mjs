// Armor (section 5, task 3): points, the damage formula with its carry, wear and breaking,
// the inventory's four armor slots and their save, and the player's damage with armor on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { B } from '../../src/blocks.js';
import { I, ITEMS, Inventory, maxDur } from '../../src/items.js';
import { ARMOR_SETS, ARMOR_PIECES } from '../../src/content.js';
import { Armor, armorPoints, REDUCED } from '../../src/armor.js';
import { Player } from '../../src/player.js';
import { clickSlot, quickMove, makeStack } from '../../src/screens.js';

const piece = (slot, set) => I[`${ARMOR_PIECES[slot]}_${set}`];
/** A full set as four stacks at full durability. */
const full = (set) => [0, 1, 2, 3].map((slot) => makeStack(piece(slot, set), 1));

test('points: each set totals the table, a full emberforged set is 20, none is 0, a mix adds up', () => {
  const table = { LEATHER: 6, COPPER: 8, BRONZE: 10, IRON: 13, SKY: 16, EMBER: 20 };
  assert.deepEqual(ARMOR_SETS.map((s) => s.key), Object.keys(table));
  for (const [k, n] of Object.entries(table)) assert.equal(armorPoints(full(k)), n, k);
  assert.equal(new Armor(full('EMBER')).points(), 20);
  assert.equal(armorPoints([null, null, null, null]), 0);
  assert.equal(new Armor([null, null, null, null]).points(), 0);
  // Iron helmet 2, emberforged chestplate 7, no leggings, leather boots 1.
  assert.equal(armorPoints([makeStack(I.HELMET_IRON, 1), makeStack(I.CHESTPLATE_EMBER, 1), null, makeStack(I.BOOTS_LEATHER, 1)]), 10);
});

test('the 24 pieces: ids, names, stack, category, slot, points and durability from the table', () => {
  assert.equal(I.HELMET_LEATHER, 339);
  assert.equal(I.BOOTS_EMBER, 362);
  const durs = {
    LEATHER: [50, 75, 65, 55], COPPER: [90, 135, 117, 99], BRONZE: [140, 210, 182, 154],
    IRON: [200, 300, 260, 220], SKY: [340, 510, 442, 374], EMBER: [520, 780, 676, 572],
  };
  const names = ['Helmet', 'Chestplate', 'Leggings', 'Boots'];
  let id = 339;
  for (const set of ARMOR_SETS) {
    for (let slot = 0; slot < 4; slot++) {
      const k = `${ARMOR_PIECES[slot]}_${set.key}`, it = ITEMS[I[k]];
      assert.equal(I[k], id++, k);
      assert.equal(it.name, `${set.name} ${names[slot]}`, k);
      assert.equal(it.stack, 1, k);
      assert.equal(it.category, 'tools', k);
      assert.deepEqual(it.armor, { slot, points: set.points[slot], dur: durs[set.key][slot] }, k);
      assert.equal(maxDur(I[k]), durs[set.key][slot], k);
      assert.deepEqual(makeStack(I[k], 1), { id: I[k], count: 1, dur: durs[set.key][slot] }, k);
    }
  }
  assert.equal(maxDur(I.PICK_IRON), ITEMS[I.PICK_IRON].tool.dur);
  assert.equal(maxDur(I.COAL), undefined);
  assert.equal(maxDur(B.STONE), undefined);
  assert.deepEqual([...REDUCED].sort(), ['cactus', 'fall', 'lava', 'mob', 'player']);
});

test('a full emberforged set lets through 20%', () => {
  const a = new Armor(full('EMBER'));
  const dealt = [];
  for (let i = 0; i < 10; i++) dealt.push(a.absorb(3, 'mob').dealt);
  assert.deepEqual(dealt, [0, 1, 0, 1, 1, 0, 1, 0, 1, 1]);
  assert.equal(dealt.reduce((x, y) => x + y), 6);
});

test('leather: a 10 fall deals 7, then 8 (carry 15, then 5)', () => {
  const a = new Armor(full('LEATHER'));
  assert.equal(a.absorb(10, 'fall').dealt, 7);
  assert.equal(a.carry, 15);
  assert.equal(a.absorb(10, 'fall').dealt, 8);
  assert.equal(a.carry, 5);
});

test('drowning, starving, the void and unnamed causes are not reduced and wear nothing', () => {
  const stacks = full('IRON');
  const a = new Armor(stacks);
  for (const cause of ['drown', 'starve', 'void', null, undefined]) {
    const r = a.absorb(5, cause);
    assert.equal(r.dealt, 5, String(cause));
    assert.deepEqual(r.broke, []);
  }
  assert.deepEqual(stacks.map((s) => s.dur), [200, 300, 260, 220]);
  assert.equal(a.carry, 0);
});

test('wear: 3 takes 1 from each worn piece, 12 takes 3, an empty slot is skipped', () => {
  const stacks = full('COPPER');
  stacks[2] = null;
  const a = new Armor(stacks);
  a.absorb(3, 'mob');
  assert.deepEqual(stacks.map((s) => s && s.dur), [89, 134, null, 98]);
  a.absorb(12, 'fall');
  assert.deepEqual(stacks.map((s) => s && s.dur), [86, 131, null, 95]);
  a.absorb(1, 'cactus');
  assert.deepEqual(stacks.map((s) => s && s.dur), [85, 130, null, 94]);
});

test('wear skips a stack in an armor slot that is not armor', () => {
  // Something that is not armor (put there by a mod or an old bug) is never worn down or reported.
  const stacks = full('IRON');
  stacks[1] = { id: I.PICK_IRON, count: 1, dur: 1 };
  stacks[2] = { id: B.DIRT, count: 5 };
  const a = new Armor(stacks);
  const r = a.absorb(8, 'mob');
  assert.deepEqual(r.broke, []);
  assert.deepEqual(stacks[1], { id: I.PICK_IRON, count: 1, dur: 1 });
  assert.deepEqual(stacks[2], { id: B.DIRT, count: 5 });
  assert.equal(stacks[0].dur, maxDur(I.HELMET_IRON) - 2);
  assert.equal(stacks[3].dur, maxDur(I.BOOTS_IRON) - 2);
});

test('a piece that breaks still protects for that hit', () => {
  const stacks = full('IRON');
  stacks[0].dur = 1;
  const helmet = stacks[0];
  const a = new Armor(stacks);
  const r = a.absorb(5, 'mob');
  assert.equal(r.dealt, Math.floor(5 * 12 / 25 + 0), 'reduced by all 13 points');
  assert.equal(r.dealt, 2);
  assert.equal(r.broke.length, 1);
  assert.equal(r.broke[0], helmet);
  assert.equal(r.broke[0].id, I.HELMET_IRON);
  assert.equal(stacks[0], null);
  assert.equal(a.points(), 11);
  assert.deepEqual(stacks.slice(1).map((s) => s.dur), [299, 259, 219]);
});

// A player standing in an empty world.
const emptyWorld = { getBlock: () => B.AIR, getChunk: () => null };
const armoured = (set) => {
  const inv = new Inventory();
  full(set).forEach((s, i) => { inv.armor[i] = s; });
  const p = new Player(emptyWorld);
  p.armor = new Armor(inv.armor);
  return { p, inv };
};

test('Player.damage wears nothing while invulnerable', () => {
  const { p, inv } = armoured('IRON');
  p.damage(3, null, 'mob');
  p.damage(3, null, 'mob');
  assert.deepEqual(inv.armor.map((s) => s.dur), [199, 299, 259, 219], 'durability changed once');
  assert.equal(p.health, 20 - Math.floor(3 * 12 / 25), 'health changed once');
  assert.equal(p.health, 19);
  // Once invulnerability runs out the next hit lands (3 * 12 + the carry of 11 = 47: 1 dealt).
  p.invuln = 0;
  p.damage(3, null, 'mob');
  assert.equal(p.health, 18);
  assert.deepEqual(inv.armor.map((s) => s.dur), [198, 298, 258, 218]);
});

test('a hit reduced to 0 does not call onHurt and does set invuln', () => {
  const { p, inv } = armoured('EMBER');
  let hurt = 0;
  p.onHurt = () => { hurt++; };
  p.damage(3, [1, 0, 0], 'mob');
  assert.equal(p.health, 20);
  assert.equal(hurt, 0);
  assert.equal(p.invuln, 0.5);
  assert.ok(p.vel[0] > 0, 'still knocked back');
  assert.equal(inv.armor[0].dur, 519, 'still worn');
  p.invuln = 0;
  p.damage(3, null, 'mob');
  assert.equal(p.health, 19);
  assert.equal(hurt, 1);
  // Not reduced: drowning hurts as it always did.
  p.invuln = 0;
  p.damage(2, null, 'drown');
  assert.equal(p.health, 17);
  assert.equal(inv.armor[0].dur, 518);
});

test('the player reports what broke', () => {
  const { p, inv } = armoured('IRON');
  inv.armor[3].dur = 1;
  const broke = [];
  p.onArmorBreak = (stacks) => broke.push(...stacks.map((s) => s.id));
  p.damage(4, null, 'fall');
  assert.deepEqual(broke, [I.BOOTS_IRON]);
  assert.equal(inv.armor[3], null);
  assert.equal(p.armor.points(), 11);
});

test('armor survives a save', () => {
  const inv = new Inventory();
  inv.add(B.DIRT, 10);
  inv.armor[0] = { id: I.HELMET_SKY, count: 1, dur: 17 };
  inv.armor[2] = { id: I.LEGGINGS_LEATHER, count: 1, dur: 64 };
  inv.armor[3] = { id: I.BOOTS_EMBER, count: 1, dur: 3 };
  const back = new Inventory(inv.serialize(), [...inv.seen], inv.serializeArmor());
  assert.deepEqual(back.armor, inv.armor);
  assert.notEqual(back.armor[0], inv.armor[0], 'copied, not shared');
  assert.deepEqual(back.misplaced, []);
  assert.deepEqual(back.slots, inv.slots);
  assert.ok(back.seen.has(I.HELMET_SKY) && back.seen.has(I.BOOTS_EMBER), 'worn pieces count as held');
  // serialize() is the 36 slots, as before.
  assert.equal(inv.serialize().length, 36);
  // A save with no armor (snapshots 1–4), or a broken field, gives four empty slots.
  for (const saved of [undefined, null, 'x', 7, {}]) {
    const v = new Inventory(inv.serialize(), [], saved);
    assert.deepEqual(v.armor, [null, null, null, null], String(saved));
    assert.deepEqual(v.misplaced, []);
  }
  // A pickaxe in slot 0, boots in slot 0 and an unknown id are not worn; the first two are given back.
  const odd = new Inventory([], [], [{ id: I.PICK_IRON, count: 1, dur: 7 }, { id: 99999, count: 1 }, { id: I.CHESTPLATE_IRON, count: 1, dur: 5 }, null]);
  assert.deepEqual(odd.armor, [null, null, null, null]);
  assert.deepEqual(odd.misplaced, [{ id: I.PICK_IRON, count: 1, dur: 7 }, { id: I.CHESTPLATE_IRON, count: 1, dur: 5 }]);
  const boots = new Inventory([], [], [{ id: I.BOOTS_IRON, count: 1, dur: 9 }, null, null, { id: I.BOOTS_COPPER, count: 1, dur: 4 }]);
  assert.deepEqual(boots.armor, [null, null, null, { id: I.BOOTS_COPPER, count: 1, dur: 4 }]);
  assert.deepEqual(boots.misplaced, [{ id: I.BOOTS_IRON, count: 1, dur: 9 }]);
  // A worn piece saved with no durability comes back whole; one saved as a stack of 3 is worn
  // once and the other two are given back.
  const fix = new Inventory([], [], [{ id: I.HELMET_IRON, count: 3 }]);
  assert.deepEqual(fix.armor[0], { id: I.HELMET_IRON, count: 1, dur: 200 });
  assert.deepEqual(fix.misplaced, [{ id: I.HELMET_IRON, count: 2, dur: 200 }]);
  // A piece saved worn out (durability 0 or less) is gone: not healed, not given back.
  const worn = new Inventory([], [], [{ id: I.HELMET_IRON, count: 1, dur: 0 }, { id: I.CHESTPLATE_IRON, count: 2, dur: -3 }, null, { id: I.BOOTS_IRON, count: 1, dur: 1 }]);
  assert.deepEqual(worn.armor, [null, null, null, { id: I.BOOTS_IRON, count: 1, dur: 1 }]);
  assert.deepEqual(worn.misplaced, []);
});

test('take, remove and countOf leave worn armor alone', () => {
  const inv = new Inventory();
  inv.armor[0] = makeStack(I.HELMET_IRON, 1);
  inv.add(I.HELMET_IRON, 1);
  assert.equal(inv.countOf(I.HELMET_IRON), 1);
  assert.deepEqual(inv.take(I.HELMET_IRON, 5), { id: I.HELMET_IRON, count: 1, dur: 200 });
  assert.equal(inv.countOf(I.HELMET_IRON), 0);
  assert.equal(inv.take(I.HELMET_IRON, 1), null);
  inv.remove(I.HELMET_IRON, 1);
  assert.deepEqual(inv.armor[0], { id: I.HELMET_IRON, count: 1, dur: 200 });
  // add() puts armor in the 36 slots with its durability, never in an armor slot.
  inv.armor[1] = null;
  assert.equal(inv.add(I.CHESTPLATE_IRON, 1, 12), 0);
  assert.equal(inv.armor[1], null);
  assert.deepEqual(inv.slots.find(Boolean), { id: I.CHESTPLATE_IRON, count: 1, dur: 12 });
  assert.equal(inv.add(I.LEGGINGS_IRON, 1), 0);
  assert.equal(inv.slots.find((s) => s && s.id === I.LEGGINGS_IRON).dur, 260);
});

// The inventory's armor slots as the inventory screen makes them.
const armorRef = (inv, i) => ({ get: () => inv.armor[i], set: (s) => { inv.armor[i] = s; }, accepts: (s) => ITEMS[s.id]?.armor?.slot === i });

test('clickSlot on an armor slot takes only armor for that slot', () => {
  const inv = new Inventory();
  const head = armorRef(inv, 0);
  const boots = makeStack(I.BOOTS_IRON, 1);
  assert.equal(clickSlot(head, boots, false), boots, 'boots refused by the helmet slot');
  assert.equal(clickSlot(head, boots, true), boots);
  const dirt = { id: B.DIRT, count: 5 };
  assert.equal(clickSlot(head, dirt, false), dirt, 'a block refused');
  const pick = makeStack(I.PICK_IRON, 1);
  assert.equal(clickSlot(head, pick, false), pick, 'a tool refused');
  assert.equal(inv.armor[0], null);
  const helmet = makeStack(I.HELMET_IRON, 1);
  assert.equal(clickSlot(head, helmet, false), null, 'a helmet goes on');
  assert.equal(inv.armor[0], helmet);
  const other = makeStack(I.HELMET_LEATHER, 1);
  assert.equal(clickSlot(head, other, false), helmet, 'another helmet swaps');
  assert.equal(inv.armor[0], other);
  assert.equal(clickSlot(head, null, false), other, 'taken off');
  assert.equal(inv.armor[0], null);
});

test('quickMove from the inventory, armor slots first: a helmet goes on, or into the hotbar when one is worn', () => {
  const inv = new Inventory();
  const armor = [0, 1, 2, 3].map((i) => armorRef(inv, i));
  const ref = (i) => ({ get: () => inv.slots[i], set: (s) => { inv.slots[i] = s; } });
  const hot = Array.from({ length: 9 }, (_, i) => ref(i));
  inv.slots[20] = makeStack(I.HELMET_IRON, 1);
  inv.slots[21] = makeStack(I.HELMET_COPPER, 1);
  inv.slots[22] = { id: B.DIRT, count: 9 };
  quickMove(ref(20), [...armor, ...hot]);
  assert.equal(inv.armor[0]?.id, I.HELMET_IRON);
  assert.equal(inv.slots[20], null);
  quickMove(ref(21), [...armor, ...hot]);
  assert.equal(inv.armor[0]?.id, I.HELMET_IRON, 'the worn helmet stays');
  assert.equal(inv.slots[0]?.id, I.HELMET_COPPER, 'into the hotbar');
  quickMove(ref(22), [...armor, ...hot]);
  assert.deepEqual(inv.armor.slice(1), [null, null, null], 'dirt is not armor');
  assert.deepEqual(inv.slots[1], { id: B.DIRT, count: 9 });
  // And a worn piece moves back to the inventory.
  const main = Array.from({ length: 27 }, (_, i) => ref(9 + i));
  quickMove(armor[0], [...main, ...hot]);
  assert.equal(inv.armor[0], null);
  assert.equal(inv.slots[9]?.id, I.HELMET_IRON);
});

test('noteHeld calls onHeld for worn pieces', () => {
  const inv = new Inventory([], [], [makeStack(piece(0, 'IRON'), 1), null, null, makeStack(piece(3, 'LEATHER'), 1)]);
  const got = [];
  inv.onHeld = (id) => got.push(id);
  inv.noteHeld();
  assert.deepEqual(got, [piece(0, 'IRON'), piece(3, 'LEATHER')]);
});
