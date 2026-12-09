// Section edges: a block placed at the corner where four chunks and two
// sections meet rebuilds exactly the meshes that read it, and breaking it
// again restores them.
import { startGame, check, summary } from './lib.mjs';

const g = await startGame({ query: '?seed=e2e' });
try {
  const r = await g.page.evaluate(async () => {
    const { B } = await import('/src/blocks.js');
    const { world, player, renderer } = window.game;
    const frame = () => new Promise((res) => requestAnimationFrame(res));
    // Clean: every built chunk has no dirty sections (the frame loop builds them).
    const waitClean = async (chunks) => {
      for (let n = 0; n < 2000; n++) {
        await frame();
        let clean = chunks.every((c) => c.meshed);
        for (const c of world.chunks.values()) if (c.meshed && c.dirty) clean = false;
        if (clean) return true;
      }
      return false;
    };

    // The corner: x and z multiples of 16, y = 16k well below the ground.
    const px = Math.floor(player.pos[0]), pz = Math.floor(player.pos[2]);
    const x = px & ~15, z = pz & ~15;
    const k = Math.floor((world.topSolidY(x, z) - 8) / 16);
    const y = 16 * k;
    const cx = x >> 4, cz = z >> 4;
    const chunks = [[cx, cz], [cx - 1, cz], [cx, cz - 1], [cx - 1, cz - 1]].map(([a, b]) => world.getChunk(a, b));
    const expected = [];
    for (const c of chunks) for (const sy of [k, k - 1]) expected.push(`${c.cx},${c.cz},${sy}`);
    const verts = () => Object.fromEntries(expected.map((key) => {
      const [a, b, sy] = key.split(',').map(Number);
      const m = world.getChunk(a, b).meshes[sy];
      return [key, m ? (m.solid ? m.solid.count : 0) + (m.water ? m.water.count : 0) : 0];
    }));

    const out = { corner: [x, y, z], expected };
    let pocketOk = true;
    for (let dy = -2; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      world.setBlock(x + dx, y + dy, z + dz, B.AIR);
      if (world.getBlock(x + dx, y + dy, z + dz) !== B.AIR) pocketOk = false;
    }
    out.pocketOk = pocketOk;
    out.clean0 = await waitClean(chunks);
    const before = verts();

    const calls = [];
    const orig = renderer.setSectionMesh.bind(renderer);
    // Only rebuilds count: chunks still loading in the distance build their first meshes meanwhile.
    // And only rebuilds near the corner (the four chunks and a ring of one around them, two
    // sections either side): on a slow machine, a chunk loading further out still rebuilds the
    // already meshed chunks beside it, which says nothing about this block.
    const near = (c, sy) => c.cx >= cx - 2 && c.cx <= cx + 1 && c.cz >= cz - 2 && c.cz <= cz + 1 && sy >= k - 3 && sy <= k + 2;
    renderer.setSectionMesh = (c, sy, mesh) => { if (c.meshed && near(c, sy)) calls.push(`${c.cx},${c.cz},${sy}`); return orig(c, sy, mesh); };

    out.placed = world.setBlock(x, y, z, B.STONE);
    out.clean1 = await waitClean(chunks);
    out.placeCalls = [...new Set(calls)];
    const placedVerts = verts();
    calls.length = 0;

    out.broken = world.setBlock(x, y, z, B.AIR);
    out.clean2 = await waitClean(chunks);
    out.breakCalls = [...new Set(calls)];
    const after = verts();
    renderer.setSectionMesh = orig;

    out.before = before;
    out.placedVerts = placedVerts;
    out.after = after;
    return out;
  });

  const missing = (calls) => r.expected.filter((key) => !calls.includes(key));
  const extra = (calls) => calls.filter((key) => !r.expected.includes(key));
  const own = r.expected[0];
  check('air pocket cleared at the corner', r.pocketOk, r.corner.join(','));
  check('meshes settle after clearing the pocket', r.clean0);
  check('stone placed at the corner', r.placed && r.clean1);
  check('placing rebuilds all four chunks in both sections', !missing(r.placeCalls).length, `missing ${missing(r.placeCalls).join(' ')}`);
  check('placing rebuilds no other section', !extra(r.placeCalls).length, `extra ${extra(r.placeCalls).join(' ')}`);
  check('the placed stone adds six faces to its own section', r.placedVerts[own] - r.before[own] === 36,
    `${r.before[own]} -> ${r.placedVerts[own]}`);
  check('stone broken again', r.broken && r.clean2);
  check('breaking rebuilds all four chunks in both sections', !missing(r.breakCalls).length, `missing ${missing(r.breakCalls).join(' ')}`);
  check('breaking rebuilds no other section', !extra(r.breakCalls).length, `extra ${extra(r.breakCalls).join(' ')}`);
  const changed = r.expected.filter((key) => r.after[key] !== r.before[key]);
  check('vertex counts return to their earlier values', !changed.length,
    changed.map((key) => `${key}: ${r.before[key]} -> ${r.after[key]}`).join('; '));
  check('no page errors', g.errors.length === 0, g.errors.slice(0, 3).join(' | '));
} finally { await g.close(); }
summary();
