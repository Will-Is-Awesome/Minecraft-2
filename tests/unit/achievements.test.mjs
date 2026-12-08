// Achievements (section 6, task 2): the list of fifty, the rules that earn them, the tracker's
// save field, mod rows and the rows the two screens draw.
import test from 'node:test';
import assert from 'node:assert/strict';
import { B, BLOCKS, isBlockId } from '../../src/blocks.js';
import { I, isKnownItem } from '../../src/items.js';
import { CROPS, ARMOR_SETS } from '../../src/content.js';
import { BIOME_KEYS } from '../../src/biomes.js';
import { RECIPES, SMELTS } from '../../src/recipes.js';
import { MOB_TYPES } from '../../src/entities.js';
import {
  GROUPS, UNDER_KEYS, ACHIEVEMENTS, Tracker, viewRows, registerAchievement, removeModAchievements,
  allAchievements, achievementById,
} from '../../src/achievements.js';

const row = (id) => ACHIEVEMENTS.find((a) => a.id === id);
const many = (t, n, type, data) => { let out = []; for (let i = 0; i < n; i++) out = t.handle(type, data); return out; };
const flat = (v) => v.groups.flatMap((g) => g.rows);
const viewRow = (v, id) => flat(v).find((r) => r.id === id);

test('the list', () => {
  assert.equal(ACHIEVEMENTS.length, 50);
  assert.deepEqual(GROUPS.map(([k]) => k), ['start', 'mining', 'exploring', 'building', 'farming', 'survival']);
  assert.deepEqual(GROUPS.map(([k]) => ACHIEVEMENTS.filter((a) => a.group === k).length), [7, 10, 10, 8, 8, 7]);
  assert.equal(new Set(ACHIEVEMENTS.map((a) => a.id)).size, 50);
  assert.equal(new Set(ACHIEVEMENTS.map((a) => a.name)).size, 50);
  for (const a of ACHIEVEMENTS) {
    assert.match(a.id, /^[a-z][a-z0-9_]*$/);
    assert.ok(a.name.length <= 40, a.id);
    assert.ok(a.hint.length <= 80 && a.hint.endsWith('.'), a.id);
    assert.ok(Object.isFrozen(a), a.id);
  }
  assert.deepEqual(ACHIEVEMENTS.filter((a) => a.hidden).map((a) => a.id), ['feet_on_a_cloud', 'ceiling_of_the_world', 'patchwork_knight']);
  assert.deepEqual(UNDER_KEYS, ['crystal_caverns', 'mossy_hollows', 'ember_depths']);
  assert.equal(ACHIEVEMENTS[0].id, 'first_timber');
  assert.equal(ACHIEVEMENTS[49].id, 'patchwork_knight');
});

test('every rule can be met', () => {
  const crafted = new Set(RECIPES.map((r) => r.out[0]));
  const smelted = new Set(SMELTS.map((s) => s.out[0]));
  const isBlock = (id) => isBlockId(id) && id > 0 && BLOCKS[id].shape !== 'none';
  const ids = (a) => [...(a.ids || []), ...(a.all || [])];
  for (const a of ACHIEVEMENTS) {
    if (a.on === 'craft') for (const id of ids(a)) assert.ok(crafted.has(id), `${a.id} crafts ${id}`);
    if (a.on === 'smelt') for (const id of ids(a)) assert.ok(smelted.has(id), `${a.id} smelts ${id}`);
    if (a.on === 'item') for (const id of ids(a)) assert.ok(isKnownItem(id), `${a.id} holds ${id}`);
    if (a.on === 'place' || a.on === 'break') for (const id of ids(a)) assert.ok(isBlock(id), `${a.id} block ${id}`);
    if (a.on === 'kill') assert.ok(a.type in MOB_TYPES, a.id);
    if (a.on === 'harvest' && a.all) for (const k of a.all) assert.ok(CROPS.find((c) => c.key === k)?.ripe, `${a.id} ${k}`);
    if (a.on === 'armor' && a.set && a.set !== 'any') assert.ok(ARMOR_SETS.some((s) => s.key === a.set), a.id);
    if (a.on === 'biome') assert.ok(a.n <= BIOME_KEYS.length, a.id);
    if (a.on === 'under') assert.ok(a.n <= UNDER_KEYS.length, a.id);
    if (a.ids) assert.ok(a.ids.length > 0, a.id);
  }
  assert.equal(row('every_horizon').n, BIOME_KEYS.length);
  assert.equal(row('harder_edge').ids.length, 5);
  assert.equal(row('emberforged').ids.length, 5);
  assert.equal(row('small_flame').ids.length, 5);
  assert.equal(row('first_timber').ids.length, 8);
  assert.equal(row('coloured_light').ids.length, 12);
  assert.equal(row('dressed_stone').ids.length, 9);
  assert.equal(row('seed_in_the_ground').ids.length, CROPS.length);
  assert.deepEqual(row('five_fields').all, ['WHEAT', 'CARROT', 'POTATO', 'TOMATO', 'FLAX']);
  assert.ok(row('knock_first').ids.includes(B.OAK_DOOR) && row('knock_first').ids.includes(B.IRON_DOOR));
  assert.ok(row('rung_by_rung').ids.includes(B.LADDER));
  assert.deepEqual(row('out_of_the_fire').ids.length, 6);
});

test('one event earns one achievement once', () => {
  const t = new Tracker();
  assert.deepEqual(t.handle('break', { id: B.LOG }), ['first_timber']);
  const a = t.handle('break', { id: B.LOG });
  const b = t.handle('break', { id: B.LOG });
  assert.deepEqual(a, []);
  assert.equal(a, b);
  assert.ok(t.has('first_timber'));
  assert.equal(t.handle('nothing', {}), a);
});

test('counts', () => {
  const t = new Tracker();
  const ids = [B.DIRT, B.STONE, B.PLANKS];
  for (let i = 0; i < 99; i++) assert.deepEqual(t.handle('place', { id: ids[i % 3] }), []);
  assert.deepEqual(t.handle('place', { id: B.DIRT }), ['stone_on_stone']);
  const u = new Tracker();
  for (let i = 0; i < 19; i++) u.handle('place', { id: B.DIRT, count: 5 });
  assert.deepEqual(u.handle('place', { id: B.DIRT }), []);
  assert.deepEqual(u.handle('place', { id: B.DIRT, count: 4 }), ['stone_on_stone']);
  const v = new Tracker();
  const got = [];
  const breaks = [B.DIRT, B.STONE, B.SAND, B.GRAVEL];
  for (let i = 0; i < 1000; i++) got.push(...v.handle('break', { id: breaks[i % 4] }));
  assert.deepEqual(got, ['thousand_strikes']);
});

test('all-of rules', () => {
  const t = new Tracker();
  assert.deepEqual(t.handle('item', I.RUBY), []);
  assert.deepEqual(t.handle('item', I.RUBY), []);
  assert.deepEqual(t.handle('item', I.TOPAZ), []);
  assert.deepEqual(t.handle('item', I.SAPPHIRE), ['three_colours']);
  assert.deepEqual(t.handle('craft', { id: I.TOMATO_SOUP }), []);
  assert.deepEqual(t.handle('craft', { id: I.TOMATO_SOUP }), []);
  assert.deepEqual(t.handle('craft', { id: I.PUMPKIN_PIE }), ['harvest_supper']);
  const h = new Tracker();
  assert.deepEqual(h.handle('harvest', 'WHEAT'), ['first_harvest']);
  for (const k of ['WHEAT', 'CARROT', 'CARROT', 'POTATO', 'TOMATO']) assert.deepEqual(h.handle('harvest', k), []);
  assert.deepEqual(h.handle('harvest', 'FLAX'), ['five_fields']);
  const u = new Tracker();
  assert.deepEqual(u.handle('under', 'crystal_caverns'), []);
  assert.deepEqual(u.handle('under', 'crystal_caverns'), []);
  assert.deepEqual(u.handle('under', 'mossy_hollows'), []);
  assert.deepEqual(u.handle('under', 'somewhere_else'), []);
  assert.deepEqual(u.handle('under', 'ember_depths'), ['the_three_deeps']);
  const b = new Tracker();
  for (const k of ['plains', 'plains', 'forest', 'not_a_biome', 7, 'desert', 'ocean']) assert.deepEqual(b.handle('biome', k), []);
  assert.deepEqual(b.handle('biome', 'taiga'), ['change_of_scenery']);
  const all = new Tracker();
  const got = BIOME_KEYS.flatMap((k) => all.handle('biome', k));
  assert.deepEqual(got, ['change_of_scenery', 'well_travelled', 'every_horizon']);
});

test('armor', () => {
  const set = (k) => [I[`HELMET_${k}`], I[`CHESTPLATE_${k}`], I[`LEGGINGS_${k}`], I[`BOOTS_${k}`]];
  assert.deepEqual(new Tracker().handle('armor', [I.HELMET_LEATHER, null, null, null]), ['second_skin']);
  const t = new Tracker();
  t.grant('second_skin');
  assert.deepEqual(t.handle('armor', set('IRON')), ['head_to_toe']);
  const e = new Tracker();
  e.grant('second_skin');
  assert.deepEqual(e.handle('armor', set('EMBER')), ['head_to_toe', 'walking_furnace']);
  const m = new Tracker();
  m.grant('second_skin');
  assert.deepEqual(m.handle('armor', [I.HELMET_LEATHER, I.CHESTPLATE_COPPER, I.LEGGINGS_BRONZE, I.BOOTS_IRON]), ['patchwork_knight']);
  assert.deepEqual(new Tracker().handle('armor', [I.PICK_IRON, null, null, null]), []);
  assert.deepEqual(new Tracker().handle('armor', [I.PICK_IRON, I.CHESTPLATE_IRON, I.LEGGINGS_IRON, I.BOOTS_IRON]), ['second_skin']);
  assert.deepEqual(new Tracker().handle('armor', null), []);
});

test('height and depth', () => {
  assert.deepEqual(new Tracker().handle('y', { y: 96, sea: 192 }), ['below_the_roots']);
  assert.deepEqual(new Tracker().handle('y', { y: 97, sea: 192 }), []);
  assert.deepEqual(new Tracker().handle('y', { y: 7.6, sea: 192 }), ['below_the_roots', 'rock_bottom']);
  assert.deepEqual(new Tracker().handle('y', { y: 320, sea: 192 }), ['thin_air']);
  assert.deepEqual(new Tracker().handle('y', { y: 319, sea: 192 }), []);
  assert.deepEqual(new Tracker().handle('y', { y: 32, sea: 64 }), ['below_the_roots']);
  assert.deepEqual(new Tracker().handle('y', { y: 447, sea: 320 }), []);
  assert.deepEqual(new Tracker().handle('y', { y: 448, sea: 320 }), ['thin_air']);
  assert.deepEqual(new Tracker().handle('y', { y: 480, sea: 400 }), ['thin_air']);
  assert.deepEqual(new Tracker().handle('y', { y: NaN, sea: 192 }), []);
  assert.deepEqual(new Tracker().handle('island'), ['feet_on_a_cloud']);
  assert.deepEqual(new Tracker().handle('place', { id: B.DIRT, y: 511, top: 511 }), ['ceiling_of_the_world']);
  assert.deepEqual(new Tracker().handle('place', { id: B.DIRT, y: 510, top: 511 }), []);
});

test('distance ignores jumps', () => {
  const t = new Tracker();
  for (const d of [5000, -1, NaN, '9', Infinity, null]) assert.deepEqual(t.handle('distance', d), []);
  assert.deepEqual(many(t, 999, 'distance', 1), []);
  assert.deepEqual(t.handle('distance', 1), ['stretch_your_legs']);
  assert.equal(t.serialize().progress.far_afield, 1000);
});

test('kills', () => {
  const t = new Tracker();
  const got = [];
  for (let i = 0; i < 24; i++) got.push(...t.handle('kill', 'hollow'));
  got.push(...t.handle('kill', 'buck'));
  assert.deepEqual(got, ['stand_your_ground', 'venison_tonight']);
  assert.deepEqual(t.handle('kill', 'hollow'), ['night_watch']);
});

test('progress survives a save', () => {
  const t = new Tracker();
  t.handle('break', { id: B.LOG }, 1234);
  t.handle('item', I.RUBY);
  for (let i = 0; i < 60; i++) t.handle('place', { id: B.DIRT });
  const s = JSON.parse(JSON.stringify(t.serialize()));
  assert.deepEqual(s.earned, { first_timber: 1234 });
  assert.equal(s.progress.stone_on_stone, 60);
  assert.equal(s.progress.raised_by_hand, 60);
  assert.deepEqual(s.progress.three_colours, [String(I.RUBY)]);
  assert.ok(!('first_timber' in s.progress));
  const u = new Tracker(s);
  assert.deepEqual([...u.earned], [['first_timber', 1234]]);
  assert.deepEqual(many(u, 39, 'place', { id: B.DIRT }), []);
  assert.deepEqual(u.handle('place', { id: B.DIRT }), ['stone_on_stone']);
  assert.ok(!('stone_on_stone' in u.serialize().progress));
  u.handle('item', I.TOPAZ);
  assert.deepEqual(u.handle('item', I.SAPPHIRE), ['three_colours']);
});

test('a damaged save field', () => {
  const bad = [undefined, null, 'x', [], { earned: [] }, { earned: { first_timber: 'yes', small_flame: -5 } },
    { progress: { stone_on_stone: -3, far_afield: 'far', five_fields: 7 } }, { earned: null, progress: [] },
    { progress: { three_colours: [1, 2], change_of_scenery: ['plains', 4] } }];
  for (const s of bad) {
    const t = new Tracker(s);
    assert.equal(t.earned.size, 0);
    assert.deepEqual(many(t, 99, 'place', { id: B.DIRT }), []);
    assert.deepEqual(t.handle('distance', 1), []);
    assert.deepEqual(t.handle('harvest', 'WHEAT'), ['first_harvest']);
  }
  const keep = { earned: { 'gone_mod:thing': 123, from_later: 5 }, progress: { 'gone_mod:thing': 4 } };
  const t = new Tracker(keep);
  assert.deepEqual(t.serialize(), keep);
  const v = viewRows({}, t);
  assert.equal(v.total, 50);
  assert.equal(v.earned, 0);
  assert.ok(!flat(v).some((r) => r.id === 'gone_mod:thing' || r.id === 'from_later'));
});

test('mod rows', () => {
  try {
    assert.equal(registerAchievement({ key: 'deep', name: 'Deep', hint: 'Go deep.' }, 'testmod'), 'testmod:deep');
    const v = viewRows({}, null);
    assert.equal(v.total, 51);
    assert.equal(v.groups.at(-1).title, 'Mods');
    assert.deepEqual(v.groups.at(-1).rows.map((r) => [r.id, r.mod, r.state]), [['testmod:deep', 'testmod', 'locked']]);
    const t = new Tracker();
    assert.deepEqual(t.handle('grant', {}), []);
    assert.equal(t.grant('testmod:deep', 99), true);
    assert.equal(t.grant('testmod:deep', 100), false);
    assert.equal(t.grant('no_such_thing'), false);
    assert.equal(viewRows({}, t).earned, 1);
    assert.throws(() => registerAchievement({ key: 'Deep', name: 'X', hint: 'Y.' }, 'testmod'));
    assert.throws(() => registerAchievement({ key: '9deep', name: 'X', hint: 'Y.' }, 'testmod'));
    assert.throws(() => registerAchievement({ key: 'x', name: '', hint: 'Y.' }, 'testmod'));
    assert.throws(() => registerAchievement({ key: 'x', name: 'N'.repeat(41), hint: 'Y.' }, 'testmod'));
    assert.throws(() => registerAchievement({ key: 'x', name: 'N', hint: 'H'.repeat(81) }, 'testmod'));
    assert.throws(() => registerAchievement({ key: 'x', name: 'N', hint: '' }, 'testmod'));
    assert.throws(() => registerAchievement({ key: 'deep', name: 'Deep', hint: 'Go deep.' }, 'testmod'));
    assert.throws(() => registerAchievement(null, 'testmod'));
    removeModAchievements('testmod');
    assert.equal(allAchievements().length, 50);
    assert.equal(viewRows({}, t).total, 50);
    assert.equal(viewRows({}, t).groups.length, 6);
    assert.deepEqual(t.serialize().earned, { 'testmod:deep': 99 });
  } finally {
    removeModAchievements('testmod');
  }
});

test('viewRows', () => {
  const v = viewRows({}, null);
  assert.deepEqual([v.total, v.earned], [50, 0]);
  assert.deepEqual(v.groups.map((g) => g.title), GROUPS.map(([, t]) => t));
  const hidden = flat(v).filter((r) => r.state === 'hidden');
  assert.equal(hidden.length, 3);
  assert.ok(hidden.every((r) => r.name === '???' && r.text === 'Hidden until earned'));
  const locked = viewRow(v, 'first_timber');
  assert.deepEqual(locked, { id: 'first_timber', name: 'First Timber', text: 'Break a log.', state: 'locked', tag: '', mod: null });

  const record = { first_timber: { world: 'Home', at: 0 }, patchwork_knight: { world: 'Home', at: 0 } };
  const r = viewRows(record, null);
  assert.equal(r.earned, 2);
  assert.ok(viewRow(r, 'first_timber').text.startsWith('Earned in Home · '));
  assert.equal(viewRow(r, 'first_timber').state, 'earned');
  assert.equal(viewRow(r, 'patchwork_knight').name, 'Patchwork Knight');

  const t = new Tracker();
  const w = viewRows(record, t);
  assert.equal(w.earned, 0);
  assert.deepEqual(viewRow(w, 'first_timber'), { id: 'first_timber', name: 'First Timber', text: 'Break a log.', state: 'locked', tag: 'earned elsewhere', mod: null });
  const pk = viewRow(w, 'patchwork_knight');
  assert.deepEqual([pk.state, pk.name, pk.tag], ['locked', 'Patchwork Knight', 'earned elsewhere']);
  assert.equal(viewRow(w, 'feet_on_a_cloud').state, 'hidden');
  t.handle('break', { id: B.LOG }, Date.UTC(2026, 11, 7, 12));
  const e = viewRows(record, t);
  assert.equal(e.earned, 1);
  assert.ok(viewRow(e, 'first_timber').text.startsWith('Earned · '));
  assert.equal(viewRow(e, 'first_timber').state, 'earned');
  assert.equal(viewRow(e, 'first_timber').tag, '');
  assert.doesNotThrow(() => viewRows(null, null));
  assert.doesNotThrow(() => viewRows({ first_timber: 'junk' }, null));
});

test('viewRows: a record entry without a world name or a real time counts as not earned', () => {
  const bad = { first_timber: { at: 0 }, small_flame: { world: 'Home', at: NaN }, tool_in_hand: { world: 7, at: 0 },
    first_fire: { world: 'Home' }, place_to_work: { world: 'Home', at: 'soon' }, harder_edge: { world: 'Home', at: Infinity },
    feet_on_a_cloud: { world: undefined, at: 0 } };
  const v = viewRows(bad, null);
  assert.equal(v.earned, 0);
  for (const id of Object.keys(bad)) {
    const r = viewRow(v, id);
    assert.notEqual(r.state, 'earned', id);
    assert.ok(!/undefined|Invalid Date|NaN/.test(r.text), `${id}: ${r.text}`);
  }
  assert.equal(viewRow(v, 'feet_on_a_cloud').state, 'hidden');
  const w = viewRows(bad, new Tracker());
  assert.ok(flat(w).every((r) => r.tag === ''));
});

test('a date out of range is left out', () => {
  const far = viewRows({ first_timber: { world: 'Home', at: 9e15 } }, null);
  assert.equal(viewRow(far, 'first_timber').text, 'Earned in Home');
  assert.equal(viewRow(far, 'first_timber').state, 'earned');
  const zero = viewRows({ first_timber: { world: 'Home', at: 0 } }, null);
  assert.ok(viewRow(zero, 'first_timber').text.startsWith('Earned in Home · '));
  const t = new Tracker({ earned: { first_timber: 9e15 } });
  assert.ok(t.has('first_timber'));
  const w = viewRows({}, t);
  assert.equal(viewRow(w, 'first_timber').text, 'Earned');
  for (const v of [far, zero, w]) assert.ok(flat(v).every((r) => !r.text.includes('Invalid Date')));
});

test('the game\'s list cannot be changed', () => {
  try {
    assert.ok(Object.isFrozen(ACHIEVEMENTS));
    assert.throws(() => ACHIEVEMENTS.push({}), TypeError);
    assert.throws(() => { ACHIEVEMENTS[0].name = 'x'; }, TypeError);
    assert.equal(ACHIEVEMENTS[0].name, 'First Timber');
    assert.equal(registerAchievement({ key: 'deep', name: 'Deep', hint: 'Go deep.' }, 'testmod'), 'testmod:deep');
    assert.equal(ACHIEVEMENTS.length, 50);
    assert.equal(allAchievements().length, 51);
    assert.equal(allAchievements().at(-1).id, 'testmod:deep');
    assert.notEqual(allAchievements(), allAchievements());
    const deep = achievementById('testmod:deep');
    assert.equal(deep.mod, 'testmod');
    assert.ok(Object.isFrozen(deep));
    assert.equal(achievementById('first_timber'), ACHIEVEMENTS[0]);
    assert.equal(achievementById('nope'), undefined);
    removeModAchievements('start');
    removeModAchievements('');
    assert.equal(allAchievements().length, 51);
    assert.throws(() => registerAchievement({ key: 'x', name: 'X', hint: 'Y.' }, 'a:b'));
    assert.throws(() => registerAchievement({ key: 'x', name: 'X', hint: 'Y.' }, ''));
    assert.equal(registerAchievement({ key: 'first_timber', name: 'Mine Too', hint: 'Mine.' }, 'testmod'), 'testmod:first_timber');
    assert.equal(achievementById('first_timber').name, 'First Timber');
    assert.equal(achievementById('testmod:first_timber').name, 'Mine Too');
    assert.equal(allAchievements().length, 52);
    removeModAchievements('testmod');
    assert.equal(allAchievements().length, 50);
    assert.equal(achievementById('testmod:deep'), undefined);
    assert.equal(ACHIEVEMENTS[0].name, 'First Timber');
  } finally {
    removeModAchievements('testmod');
  }
});
