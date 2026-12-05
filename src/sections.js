// Sectioned column storage. A column is NS sections of 16x16x16 values. Each
// section is one of: a single number (uniform), { pal, idx } (8-bit palette,
// block kind only), or a raw typed array (Uint16Array for blocks, Uint8Array
// for light). Sections upgrade on set() and only downgrade in compact().
import { NS } from './consts.js';

const SECTION_LEN = 4096;   // 16 * 16 * 16
const MAX_PALETTE = 256;

export class ColumnStore {
  constructor(kind, fill = 0) {
    this.kind = kind;
    this.fill = fill;
    this.sections = new Array(NS).fill(fill);
    this.top = -1;          // highest section that is not uniform `fill`
  }

  _raw() { return this.kind === 'light' ? new Uint8Array(SECTION_LEN) : new Uint16Array(SECTION_LEN); }

  get(i) {
    const sec = this.sections[i >> 12], l = i & 4095;
    if (typeof sec === 'number') return sec;
    if (sec.idx) return sec.pal[sec.idx[l]];
    return sec[l];
  }

  set(i, v) {
    const s = i >> 12, l = i & 4095;
    let sec = this.sections[s];
    if (typeof sec === 'number') {
      if (sec === v) return;
      if (this.kind === 'light') {
        sec = this._raw().fill(sec);
      } else {
        sec = { pal: Uint16Array.of(sec, v), idx: new Uint8Array(SECTION_LEN) };
        sec.idx[l] = 1;
        this.sections[s] = sec;
        if (s > this.top) this.top = s;
        return;
      }
      this.sections[s] = sec;
      if (s > this.top) this.top = s;
    } else if (sec.idx) {
      const { pal } = sec;
      let k = pal.indexOf(v);
      if (k < 0) {
        if (pal.length < MAX_PALETTE) {
          const grown = new Uint16Array(pal.length + 1);
          grown.set(pal);
          grown[pal.length] = v;
          sec.pal = grown;
          k = pal.length;
        } else {
          sec = this._decode(sec);
          this.sections[s] = sec;
        }
      }
      if (sec.idx) { sec.idx[l] = k; return; }
    }
    sec[l] = v;
  }

  _decode(sec) {
    const out = this._raw();
    for (let l = 0; l < SECTION_LEN; l++) out[l] = sec.pal[sec.idx[l]];
    return out;
  }

  uniform(s) {
    const sec = this.sections[s];
    return typeof sec === 'number' ? sec : null;
  }

  fillSection(s, v) {
    this.sections[s] = v;
    if (v !== this.fill) { if (s > this.top) this.top = s; }
    else if (s === this.top) this._findTop();
  }

  _findTop() {
    let t = NS - 1;
    while (t >= 0 && this.sections[t] === this.fill) t--;
    this.top = t;
  }

  readSection(s, out) {
    const sec = this.sections[s];
    if (typeof sec === 'number') out.fill(sec, 0, SECTION_LEN);
    else if (sec.idx) for (let l = 0; l < SECTION_LEN; l++) out[l] = sec.pal[sec.idx[l]];
    else out.set(sec);
  }

  // Re-encode every section to its smallest form.
  compact() {
    for (let s = 0; s < NS; s++) {
      const sec = this.sections[s];
      if (typeof sec === 'number') continue;
      const raw = sec.idx ? this._decode(sec) : sec;
      const first = raw[0];
      let same = true;
      for (let l = 1; l < SECTION_LEN; l++) if (raw[l] !== first) { same = false; break; }
      if (same) { this.sections[s] = first; continue; }
      if (this.kind === 'light') { this.sections[s] = raw; continue; }
      const pal = [], map = new Map(), idx = new Uint8Array(SECTION_LEN);
      let fits = true;
      for (let l = 0; l < SECTION_LEN; l++) {
        let k = map.get(raw[l]);
        if (k === undefined) {
          if (pal.length === MAX_PALETTE) { fits = false; break; }
          k = pal.length; pal.push(raw[l]); map.set(raw[l], k);
        }
        idx[l] = k;
      }
      this.sections[s] = fits ? { pal: Uint16Array.from(pal), idx } : raw;
    }
    this._findTop();
  }

  bytes() {
    let n = 0;
    for (const sec of this.sections) {
      if (typeof sec === 'number') continue;
      n += sec.idx ? sec.pal.byteLength + sec.idx.byteLength : sec.byteLength;
    }
    return n;
  }

  toTransfer() {
    return { kind: this.kind, fill: this.fill, sections: this.sections.slice() };
  }

  static fromTransfer(t) {
    const c = new ColumnStore(t.kind, t.fill);
    c.sections = t.sections.slice();
    c._findTop();
    return c;
  }

  // Buffers to hand to postMessage as the transfer list for toTransfer().
  static buffers(t) {
    const out = [];
    for (const sec of t.sections) {
      if (typeof sec === 'number') continue;
      if (sec.idx) out.push(sec.pal.buffer, sec.idx.buffer);
      else out.push(sec.buffer);
    }
    return out;
  }
}
