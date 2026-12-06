// Module worker for WorkerPool (workers.js). Messages:
//   { type: 'init', seed, extraOres, defs, settings }   (settings: the world's generation settings)
//   { type: 'gen', id, cx, cz }            -> { id, blocks, surf, land, ground, biome, grassTint, leafTint }
//   { type: 'mesh', id, P, L, G, F, ox, oy, oz } -> { id, solid, water }
// A failed job answers { id, error }.
import { runJob } from './workers.js';

let init = null;

self.onmessage = (e) => {
  const msg = e.data;
  if (msg.type === 'init') { init = msg; return; }
  try {
    const { reply, transfer } = runJob(init, msg);
    self.postMessage({ id: msg.id, ...reply }, transfer);
  } catch (err) {
    self.postMessage({ id: msg.id, error: String((err && err.stack) || err) });
  }
};
