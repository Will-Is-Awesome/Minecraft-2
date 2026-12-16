// Other players' figures (multiplayer): which one a look lands on, for a hit where PvP is on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { OtherPlayers } from '../../src/client/players.js';

function others(figs) {
  const o = new OtherPlayers({ remote: null, world: null, entities: {}, audio: null, labels: null });
  for (const f of figs) o.figures.set(f.id, f);
  return o;
}

test('a look lands on the nearest living figure in reach', () => {
  const o = others([
    { id: 'far', pos: [0.5, 64, 6.5], dead: false },
    { id: 'near', pos: [0.5, 64, 3.5], dead: false },
    { id: 'side', pos: [4.5, 64, 3.5], dead: false },
  ]);
  const eye = [0.5, 65.6, 0.5];
  const h = o.hitTest(eye, [0, 0, 1], 5);
  assert.equal(h.id, 'near');
  assert.ok(Math.abs(h.t - 2.7) < 0.01, `distance to its front (${h.t})`);
  assert.equal(o.hitTest(eye, [0, 0, 1], 2), null, 'out of reach');
  assert.equal(o.hitTest(eye, [0, 0, -1], 5), null, 'looking away');
  assert.equal(o.hitTest(eye, [0, 1, 0], 5), null);
});

test('a dead player\'s figure is not there to hit', () => {
  const o = others([{ id: 'gone', pos: [0.5, 64, 3.5], dead: true }]);
  assert.equal(o.hitTest([0.5, 65.6, 0.5], [0, 0, 1], 5), null);
});
