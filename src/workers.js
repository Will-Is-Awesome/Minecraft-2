// Background threads for chunk work: a pool of module workers running
// jobs-worker.js, which generates columns and builds section meshes. If workers
// cannot start or stop answering, the pool runs the same jobs on the main thread.
import { generateColumn } from './gen.js';
import { buildSectionMesh } from './mesher.js';
import { packSectionMesh } from './meshpack.js';
import { ColumnStore } from './sections.js';

const TIMEOUT_MS = 20000;
const FALLBACK_WARNING = 'Background threads unavailable; loading chunks on the main thread';

/**
 * Runs one job, in a worker or inline. `init` is the pool's init data
 * ({ seed, extraOres, defs, settings }); `msg` is { type, ...payload }. Returns the reply
 * (without its id) and the buffers to transfer with it.
 */
export function runJob(init, msg) {
  if (msg.type === 'gen') {
    const col = generateColumn(init.seed, msg.cx, msg.cz, init.extraOres, init.settings);
    const blocks = col.blocks.toTransfer();
    const { surf, land, ground, biome, grassTint, leafTint } = col;
    return {
      reply: { blocks, surf, land, ground, biome, grassTint, leafTint },
      transfer: [...ColumnStore.buffers(blocks), surf.buffer, land.buffer, ground.buffer, biome.buffer, grassTint.buffer, leafTint.buffer],
    };
  }
  if (msg.type === 'mesh') {
    const m = packSectionMesh(buildSectionMesh(msg.P, msg.L, msg.ox, msg.oy, msg.oz, init.defs, msg.G, msg.F));
    return { reply: m, transfer: [m.solid.buffer, m.water.buffer] };
  }
  throw new Error(`Unknown job type ${msg.type}`);
}

function disposedError() {
  const e = new Error('The worker pool was disposed');
  e.name = 'Disposed';
  return e;
}

export class WorkerPool {
  constructor({ size, url = new URL('./jobs-worker.js', import.meta.url), init }) {
    this.size = size ?? Math.max(1, Math.min(6, ((typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2) - 1));
    this.init = init;
    this.inline = false;
    this.disposed = false;
    this.queue = [];          // jobs waiting for a worker
    this.busy = new Map();    // worker -> its job
    this.idle = [];
    this.workers = [];
    this.inlineRunning = 0;
    this.nextId = 1;
    try {
      for (let i = 0; i < this.size; i++) {
        const w = new Worker(url, { type: 'module' });
        this.workers.push(w);
        w.addEventListener('message', (e) => this._onMessage(w, e.data));
        w.addEventListener('error', (e) => { e.preventDefault?.(); this._fail(); });
        w.addEventListener('messageerror', () => this._fail());
        w.postMessage({ type: 'init', ...init });
        this.idle.push(w);
      }
    } catch {
      this._fail();
    }
  }

  get pending() { return this.queue.length + this.busy.size + this.inlineRunning; }

  /** Queues a job; resolves with the worker's reply ({ id, ...result }). */
  run(type, payload, transfer = []) {
    if (this.disposed) return Promise.reject(disposedError());
    return new Promise((resolve, reject) => {
      // Transferred inputs leave this thread; keep a copy so the job can re-run inline if its worker fails.
      const retry = transfer.length && !this.inline ? structuredClone(payload) : payload;
      const job = { id: this.nextId++, type, payload, retry, transfer, resolve, reject, timer: 0 };
      if (this.inline) this._runInline(job);
      else { this.queue.push(job); this._pump(); }
    });
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const w of this.workers) w.terminate();
    const jobs = [...this.busy.values(), ...this.queue];
    this.workers = []; this.idle = []; this.busy.clear(); this.queue = [];
    for (const job of jobs) { clearTimeout(job.timer); job.reject(disposedError()); }
  }

  _pump() {
    while (this.idle.length && this.queue.length) {
      const w = this.idle.pop(), job = this.queue.shift();
      try {
        w.postMessage({ type: job.type, id: job.id, ...job.payload }, job.transfer);
      } catch (e) {
        this.idle.push(w);
        job.reject(e);
        continue;
      }
      this.busy.set(w, job);
      job.timer = setTimeout(() => this._fail(), TIMEOUT_MS);
    }
  }

  _onMessage(w, data) {
    const job = this.busy.get(w);
    if (!job || data.id !== job.id) return;
    clearTimeout(job.timer);
    this.busy.delete(w);
    this.idle.push(w);
    if (data.error !== undefined) job.reject(new Error(data.error));
    else job.resolve(data);
    this._pump();
  }

  // The work happens on a later microtask, so callers see the same async shape.
  _runInline(job) {
    this.inlineRunning++;
    queueMicrotask(() => {
      this.inlineRunning--;
      if (this.disposed) { job.reject(disposedError()); return; }
      try {
        job.resolve({ id: job.id, ...runJob(this.init, { type: job.type, ...job.retry }).reply });
      } catch (e) {
        job.reject(e);
      }
    });
  }

  // Workers are unavailable: switch to inline for good and re-run unanswered jobs.
  _fail() {
    if (this.inline || this.disposed) return;
    this.inline = true;
    console.warn(FALLBACK_WARNING);
    for (const w of this.workers) w.terminate();
    const jobs = [...this.busy.values(), ...this.queue];
    this.workers = []; this.idle = []; this.busy.clear(); this.queue = [];
    for (const job of jobs) { clearTimeout(job.timer); this._runInline(job); }
  }
}
