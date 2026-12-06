// Builds the texture atlas (src/textures.js) under Node, with just enough of a canvas
// stand-in for buildAtlas: it only creates image data and puts it back.
// Used by the unit tests and by tools/atlas-sheet.mjs.
import zlib from 'node:zlib';

class NodeImageData {
  constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); }
}
function stubCanvas() {
  const canvas = { width: 0, height: 0, image: null };
  canvas.getContext = () => ({
    createImageData: (w, h) => new NodeImageData(w, h),
    putImageData: (img) => { canvas.image = img; },
  });
  return canvas;
}

/** The atlas as { width, height, data } (RGBA bytes), drawn by the game's own code. */
export async function buildAtlasImage() {
  globalThis.ImageData ||= NodeImageData;
  globalThis.document ||= { createElement: () => stubCanvas() };
  const { buildAtlas } = await import('../src/textures.js');
  return buildAtlas().image;
}

/** Does atlas tile `t` (a TILE x TILE square) have any pixel that is not fully transparent? */
export function tileDrawn(img, t, tiles = 64, size = 32) {
  const x0 = (t % tiles) * size, y0 = Math.floor(t / tiles) * size;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (img.data[((y0 + y) * img.width + x0 + x) * 4 + 3] > 0) return true;
  }
  return false;
}

// ---------- PNG ----------
const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = (buf) => {
  let c = -1;
  for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
/** Encode RGBA bytes as a PNG file. */
export function encodePng(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
