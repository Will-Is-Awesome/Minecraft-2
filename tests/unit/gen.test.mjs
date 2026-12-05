import test from 'node:test';
import assert from 'node:assert/strict';
import { generateColumn, oreY } from '../../src/gen.js';
import { B } from '../../src/blocks.js';
import { idx, NS, SEA, WH } from '../../src/consts.js';

test('generation is deterministic', () => {
  const a = generateColumn(1234, 0, 0, []).blocks, b = generateColumn(1234, 0, 0, []).blocks;
  const sa = new Uint16Array(4096), sb = new Uint16Array(4096);
  for (let s = 0; s < NS; s++) {
    a.readSection(s, sa); b.readSection(s, sb);
    assert.deepEqual(sa, sb, `section ${s}`);
  }
});

test('bedrock only at y = 0', () => {
  const { blocks } = generateColumn(1234, 0, 0, []);
  for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) assert.equal(blocks.get(idx(lx, 0, lz)), B.BEDROCK);
  assert.notEqual(blocks.get(idx(0, 1, 0)), B.BEDROCK);
});

test('surface stays near sea level and sections above it are left empty', () => {
  for (let cz = -2; cz < 2; cz++) for (let cx = -2; cx < 2; cx++) {
    const { blocks, surf } = generateColumn(1234, cx, cz, []);
    let max = 0;
    for (const s of surf) {
      assert.ok(s >= SEA - 40 && s <= SEA + 110, `surf ${s} in ${cx},${cz}`);
      if (s > max) max = s;
    }
    assert.ok(blocks.top <= ((max + 24) >> 4), `top ${blocks.top}, max surf ${max} in ${cx},${cz}`);
    assert.ok(blocks.top < NS - 1 && WH === NS * 16);
    assert.ok(blocks.bytes() < 120_000, `bytes ${blocks.bytes()} in ${cx},${cz}`);
  }
});

test('mod ore ranges are moved up with sea level', () => {
  const lo = oreY(4) - 4, hi = oreY(40) + 4;
  let found = 0;
  for (let cx = 0; cx < 2; cx++) {
    const { blocks } = generateColumn(1234, cx, 0, [{ block: 200, count: 40, minY: 4, maxY: 40, size: 4 }]);
    for (let y = 0; y < WH; y++) for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
      if (blocks.get(idx(lx, y, lz)) !== 200) continue;
      found++;
      assert.ok(y >= lo && y <= hi, `ore at y ${y}`);
    }
  }
  assert.ok(found > 0, 'ore block 200 appears');
});
