// Boots a world and checks the basic block and light behaviour, the world's
// height limits and how much memory the loaded chunks use.
import { startGame, check, summary } from './lib.mjs';

const g = await startGame({ query: '?seed=e2e' });
try {
  const r = await g.page.evaluate(async () => {
    const { B } = await import('/src/blocks.js');
    const { WH, SEA, LIT } = await import('/src/consts.js');
    const { world, player } = window.game;
    const sx = Math.floor(player.pos[0]), sz = Math.floor(player.pos[2]);
    const out = {};
    // Measured before any edits.
    out.spawnY = player.pos[1];
    out.spawnTop = world.topSolidY(sx, sz);
    out.sea = SEA;
    // Block plus light bytes, averaged over lit chunks (the others have no light yet).
    let bytes = 0, n = 0;
    for (const c of world.chunks.values()) { if (c.state !== LIT) continue; bytes += c.blocks.bytes() + c.lights.bytes(); n++; }
    out.avgBytes = Math.round(bytes / n);
    out.chunks = n;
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
    // The very top and the very bottom of the world can be built and broken.
    const tx = sx, tz = sz;
    out.topPlaced = world.setBlock(tx, WH - 1, tz, B.STONE) && world.getBlock(tx, WH - 1, tz) === B.STONE;
    out.bottomBroken = world.getBlock(tx, 1, tz) !== B.AIR && world.setBlock(tx, 1, tz, B.AIR) && world.getBlock(tx, 1, tz) === B.AIR;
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
  check('spawn is above sea level', r.spawnY > r.sea, `y ${r.spawnY.toFixed(2)}`);
  check('ground at spawn is within 60 of sea level', Math.abs(r.spawnTop - r.sea) <= 60, `top ${r.spawnTop}`);
  check('block placed at the top of the world reads back', r.topPlaced);
  check('block broken at y = 1 becomes air', r.bottomBroken);
  check('blocks + light average under 140000 bytes per chunk', r.avgBytes < 140000, `${r.avgBytes} over ${r.chunks} chunks`);
  check('no page errors', g.errors.length === 0, g.errors.slice(0, 3).join(' | '));
} finally { await g.close(); }
summary();
