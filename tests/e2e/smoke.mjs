// Boots a world and checks the basic block and light behaviour, plus a hash of
// the spawn chunk that must not change when storage is reorganised.
import { startGame, check, summary } from './lib.mjs';

const BEFORE_STORE = '1caba527';

const g = await startGame({ query: '?seed=e2e' });
try {
  const r = await g.page.evaluate(async () => {
    const { B } = await import('/src/blocks.js');
    const { WH, CS } = await import('/src/consts.js');
    const { world, player } = window.game;
    const sx = Math.floor(player.pos[0]), sz = Math.floor(player.pos[2]);
    const out = {};
    out.bedrock0 = world.getBlock(sx, 0, sz) === B.BEDROCK;
    out.bedrockBelow = world.getBlock(sx, -1, sz) === B.BEDROCK;
    out.airTop = world.getBlock(sx, WH, sz) === B.AIR;
    out.setTop = world.setBlock(sx, WH, sz, B.STONE);
    out.setBelow = world.setBlock(sx, -1, sz, B.STONE);
    let surf = WH - 1;
    while (surf > 0 && world.getBlock(sx, surf, sz) === B.AIR) surf--;
    // Stone two above the surface: it reads back and shades the cell under it.
    const sy = surf + 2;
    out.placed = world.setBlock(sx, sy, sz, B.STONE) && world.getBlock(sx, sy, sz) === B.STONE;
    out.shadeSky = world.getLight(sx, sy - 1, sz).sky;
    // A torch in a dug hole lights its own cell at 14.
    const hx = sx + 4, hz = sz + 4;
    let hs = WH - 1;
    while (hs > 0 && world.getBlock(hx, hs, hz) === B.AIR) hs--;
    for (let y = hs; y > hs - 3; y--) world.setBlock(hx, y, hz, B.AIR);
    world.setBlock(hx, hs - 2, hz, B.TORCH);
    out.torch = world.getLight(hx, hs - 2, hz).block;
    // FNV-1a over the spawn chunk.
    const cx = sx >> 4, cz = sz >> 4;
    let h = 0x811c9dc5;
    for (let y = 0; y < WH; y++) for (let z = 0; z < CS; z++) for (let x = 0; x < CS; x++) {
      h ^= world.getBlock(cx * CS + x, y, cz * CS + z) & 0xffff;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    out.fp = h.toString(16);
    return out;
  });
  check('bedrock at y=0', r.bedrock0);
  check('bedrock below the world', r.bedrockBelow);
  check('air above the world', r.airTop);
  check('setBlock above the world is refused', r.setTop === false);
  check('setBlock below the world is refused', r.setBelow === false);
  check('placed stone reads back', r.placed);
  check('stone shades the cell under it', r.shadeSky < 15, `sky ${r.shadeSky}`);
  check('torch lights its cell at 14', r.torch === 14, `block ${r.torch}`);
  console.log(`FINGERPRINT ${r.fp}`);
  check('spawn chunk matches the pre-store fingerprint', r.fp === BEFORE_STORE, r.fp);
  check('no page errors', g.errors.length === 0, g.errors.slice(0, 3).join(' | '));
} finally { await g.close(); }
summary();
