// Compact vertex format for chunk meshes. The mesher writes 12 floats a vertex
// (x y z u v shade sky block anim r g b); the GPU gets 24 bytes:
//   0  float32 x, y, z
//   12 uint16  u, v            (0..65535 = 0..1)
//   16 uint8   shade, sky, block (0..255 = 0..1), anim (whole number)
//   20 uint8   r, g, b (0..255 = 0..1), unused
const FLOATS = 12;
export const PACKED_BYTES = 24;

const unit = (v, max) => (v <= 0 ? 0 : v >= 1 ? max : Math.round(v * max));

// Packs a mesher array. `lit` says whether any vertex receives sky light: sections
// with none are deep underground and are not drawn for distant chunks.
export function packMesh(f) {
  const n = f.length / FLOATS;
  const buf = new ArrayBuffer(n * PACKED_BYTES);
  const dv = new DataView(buf);
  let lit = false;
  for (let i = 0, o = 0, p = 0; i < n; i++, o += FLOATS, p += PACKED_BYTES) {
    dv.setFloat32(p, f[o], true);
    dv.setFloat32(p + 4, f[o + 1], true);
    dv.setFloat32(p + 8, f[o + 2], true);
    dv.setUint16(p + 12, unit(f[o + 3], 65535), true);
    dv.setUint16(p + 14, unit(f[o + 4], 65535), true);
    dv.setUint8(p + 16, unit(f[o + 5], 255));
    const sky = unit(f[o + 6], 255);
    if (sky) lit = true;
    dv.setUint8(p + 17, sky);
    dv.setUint8(p + 18, unit(f[o + 7], 255));
    dv.setUint8(p + 19, f[o + 8]);
    dv.setUint8(p + 20, unit(f[o + 9], 255));
    dv.setUint8(p + 21, unit(f[o + 10], 255));
    dv.setUint8(p + 22, unit(f[o + 11], 255));
  }
  return { data: new Uint8Array(buf), lit };
}

// A whole section mesh ({ solid, water } float arrays) packed for the renderer.
export function packSectionMesh(m) {
  const s = packMesh(m.solid), w = packMesh(m.water);
  return { solid: s.data, water: w.data, lit: s.lit || w.lit };
}
