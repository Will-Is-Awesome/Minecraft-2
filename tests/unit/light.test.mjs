// Sky light (2.5.3): sunlight spreads everywhere it can reach, however much spreading that takes.
// Before 2.5.3 the light queue lost every cell queued after it first grew during a spread, so big
// spaces lit from the side (under overhangs on steep mountains) were left with black patches.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World, LIT, POPULATED } from '../../src/world.js';
import { B } from '../../src/blocks.js';
import { idx } from '../../src/consts.js';

// Flat world (ground at y 192). Before lighting, chunk 0,0 gets a stone roof 40 blocks up over
// all of it: a hall 16 x 40 x 16, open on its four sides, that sunlight can only reach sideways.
const G = 192, ROOF = G + 41;
function hallWorld() {
  const w = new World(5, {}, { type: 'flat' });
  for (let cz = -2; cz <= 2; cz++) for (let cx = -2; cx <= 2; cx++) w.ensure(cx, cz, POPULATED);
  for (let cz = -1; cz <= 1; cz++) for (let cx = -1; cx <= 1; cx++) {
    const c = w.getChunk(cx, cz);
    for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
      for (let y = G + 1; y <= ROOF; y++) c.blocks.set(idx(lx, y, lz), B.AIR);
      if (!cx && !cz) c.blocks.set(idx(lx, ROOF, lz), B.STONE);
    }
  }
  return w;
}

test('sunlight from a lit neighbour fills a big roofed hall, at most one level less each block in', () => {
  const w = hallWorld();
  w.ensure(0, 0, LIT); // the hall first, while no neighbour is lit: dark inside
  assert.equal(w.getLight(8, G + 20, 8).sky, 0);
  w.ensure(-1, 0, LIT); // then the open ground west of it: light pours in from the west side
  for (let z = 0; z < 16; z++) for (let x = 0; x < 14; x++) for (let y = G + 1; y < ROOF; y++) {
    // At least: light can also come round through the open ground north and south of the hall.
    assert.ok(w.getLight(x, y, z).sky >= 14 - x, `hall cell ${x},${y},${z}: ${w.getLight(x, y, z).sky}`);
  }
});

test('sky light never drops by more than one between neighbouring open cells', () => {
  const w = hallWorld();
  w.ensure(0, 0, LIT); w.ensure(-1, 0, LIT); w.ensure(0, -1, LIT);
  const D = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0]];
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) for (let y = G + 1; y < ROOF; y++) {
    const s = w.getLight(x, y, z).sky;
    for (const [dx, dy, dz] of D) {
      const nx = x + dx, ny = y + dy, nz = z + dz;
      if (nx < 0 || nz < 0 || nx > 15 || nz > 15 || w.getBlock(nx, ny, nz) !== B.AIR) continue;
      assert.ok(w.getLight(nx, ny, nz).sky >= s - 1, `${nx},${ny},${nz} next to ${x},${y},${z} (${s})`);
    }
  }
});
