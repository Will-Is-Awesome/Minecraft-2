import test from 'node:test';
import assert from 'node:assert/strict';
import { packMesh, packSectionMesh, PACKED_BYTES } from '../../src/meshpack.js';
import { buildSectionMesh, blockDefsForMesher, packSection, STRIDE } from '../../src/mesher.js';
import { frustumPlanes, boxVisible, perspective, viewMatrix } from '../../src/renderer.js';
import { World, LIT } from '../../src/world.js';
import { NS } from '../../src/consts.js';

const unpack = (data) => {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength), out = [];
  for (let p = 0; p < data.length; p += PACKED_BYTES) {
    out.push(dv.getFloat32(p, true), dv.getFloat32(p + 4, true), dv.getFloat32(p + 8, true),
      dv.getUint16(p + 12, true) / 65535, dv.getUint16(p + 14, true) / 65535,
      dv.getUint8(p + 16) / 255, dv.getUint8(p + 17) / 255, dv.getUint8(p + 18) / 255, dv.getUint8(p + 19),
      dv.getUint8(p + 20) / 255, dv.getUint8(p + 21) / 255, dv.getUint8(p + 22) / 255);
  }
  return out;
};

test('packed vertices keep every value of real generated terrain', () => {
  const world = new World(77, [], { type: 'standard' });
  for (let cz = -1; cz <= 1; cz++) for (let cx = -1; cx <= 1; cx++) world.ensure(cx, cz, LIT);
  const defs = blockDefsForMesher();
  let verts = 0, lit = 0, dark = 0;
  for (let sy = 0; sy < NS; sy++) {
    const s = packSection(world, 0, sy, 0);
    if (!s) continue;
    const m = buildSectionMesh(s.P, s.L, 0, sy * 16, 0, defs, s.G, s.F);
    for (const f of [m.solid, m.water]) {
      const { data, lit: isLit } = packMesh(f);
      assert.equal(data.length, (f.length / STRIDE) * PACKED_BYTES);
      const back = unpack(data);
      let anySky = false;
      for (let i = 0; i < f.length; i++) {
        const k = i % STRIDE;
        if (k < 3 || k === 8) assert.equal(back[i], f[i], `value ${k} is exact`);
        else {
          assert.ok(f[i] >= 0 && f[i] <= 1, `value ${k} = ${f[i]} fits 0..1`);
          assert.ok(Math.abs(back[i] - f[i]) <= (k < 5 ? 1 / 65535 : 1 / 255), `value ${k} survives packing`);
        }
        if (k === 6 && f[i] > 0) anySky = true;
      }
      assert.equal(isLit, anySky);
      verts += f.length / STRIDE;
      if (f.length) { if (isLit) lit++; else dark++; }
    }
  }
  assert.ok(verts > 1000 && lit > 0 && dark > 0, `${verts} vertices, ${lit} lit and ${dark} dark meshes`);
});

test('packSectionMesh reports sky light from either pass', () => {
  const v = (sky) => new Float32Array([1, 2, 3, 0.5, 0.25, 1, sky, 0, 1, 1, 1, 1]);
  assert.equal(packSectionMesh({ solid: v(0), water: v(0) }).lit, false);
  assert.equal(packSectionMesh({ solid: v(0), water: v(0.4) }).lit, true);
  assert.equal(packSectionMesh({ solid: new Float32Array(0), water: new Float32Array(0) }).solid.length, 0);
});

test('the view frustum keeps boxes in view and rejects those beside, behind and beyond', () => {
  const proj = perspective(70 * Math.PI / 180, 16 / 9, 0.05, 1200);
  // Looking down -z from the origin.
  const planes = frustumPlanes(proj, viewMatrix(0, 0, [0, 100, 0]));
  const box = (x, y, z) => boxVisible(planes, x, y, z, x + 16, y + 16, z + 16);
  assert.equal(box(-8, 92, -200), true, 'straight ahead');
  assert.equal(box(-8, 92, 100), false, 'behind');
  assert.equal(box(600, 92, -100), false, 'far to the side');
  assert.equal(box(-8, 700, -100), false, 'far above');
  assert.equal(box(-8, 92, -1400), false, 'past the far plane');
  assert.equal(box(-8, 92, -8), true, 'the box the eye is in');
  // Turned around, the same boxes swap.
  const back = frustumPlanes(proj, viewMatrix(Math.PI, 0, [0, 100, 0]));
  assert.equal(boxVisible(back, -8, 92, 100, 8, 108, 116), true);
  assert.equal(boxVisible(back, -8, 92, -200, 8, 108, -184), false);
});
