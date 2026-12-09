// WebGL2 renderer: lit chunk meshes, entities, particles, weather, sky and UI overlays.
import { PACKED_BYTES } from './meshpack.js';
import { boxCorners } from './tilt.js';

const WORLD_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aUV;
layout(location=2) in float aShade;
layout(location=3) in float aSky;
layout(location=4) in float aBlk;
layout(location=5) in float aAnim;
layout(location=6) in vec3 aTint; // biome tint; a part without this attribute reads white
uniform mat4 uProj, uView;
uniform float uTime;
uniform float uWave; // 0 turns off waving plants and water
out vec2 vUV; out float vShade; out float vSky; out float vBlk; out float vDist; out vec3 vTint; flat out int vAnim;
void main() {
  vec3 p = aPos;
  int anim = int(aAnim + 0.5);
  if (uWave < 0.5) {
    // Waving off: still sink water surfaces to their resting height.
    if (anim == 1) p.y -= 0.04;
  } else if (anim == 1) {
    p.y += (sin(p.x * 1.3 + uTime * 1.7) + sin(p.z * 1.1 + uTime * 1.3)) * 0.035 - 0.04;
  } else if (anim == 2) {
    p.x += sin(uTime * 1.4 + p.y * 0.7 + p.z * 0.6) * 0.02;
    p.z += cos(uTime * 1.2 + p.x * 0.6 + p.y * 0.5) * 0.02;
  } else if (anim == 3) {
    float w = uTime * 2.0 + aPos.x * 0.8 + aPos.z * 0.6;
    p.x += sin(w) * 0.07;
    p.z += cos(w * 0.8) * 0.05;
  }
  vec4 vp = uView * vec4(p, 1.0);
  gl_Position = uProj * vp;
  vUV = aUV; vShade = aShade; vSky = aSky; vBlk = aBlk; vDist = length(vp.xyz); vAnim = anim; vTint = aTint;
}`;

const WORLD_FS = `#version 300 es
precision highp float;
in vec2 vUV; in float vShade; in float vSky; in float vBlk; in float vDist; in vec3 vTint; flat in int vAnim;
uniform sampler2D uTex;
uniform vec3 uFogColor; uniform vec2 uFog; uniform float uSkyMul; uniform float uAlpha;
uniform float uBright; // 0 moody .. 0.5 default .. 1 bright
uniform float uHand;   // light level (0-15) of what the player holds, such as a torch
out vec4 outColor;
float curve(float x) { return x / (3.0 - 2.0 * x); }
// Sky light falls off more gently in half-shade (under overhangs, in dips and pockets), so they
// are not much darker than open ground; below about level 6 (deep in caves) it is curve() as before.
float skyCurve(float x) { return mix(curve(x), x / (1.8 - 0.8 * x), smoothstep(0.4, 0.85, x)); }
void main() {
  vec4 c = texture(uTex, vUV);
  if (uAlpha >= 1.0 && c.a < 0.5) discard;
  float sl = skyCurve(vSky) * uSkyMul;
  // Shade and night light lean cool, direct daylight slightly warm.
  vec3 sky = sl * mix(vec3(0.78, 0.85, 1.0), vec3(1.0, 0.98, 0.94), clamp(sl * 1.25, 0.0, 1.0));
  // A held light source lights what is around the player, falling off by one level a block as
  // placed block light does (measured from the eye, in a straight line).
  float blk = max(vBlk, max(0.0, uHand - vDist) / 15.0);
  vec3 light = max(sky, curve(blk) * vec3(1.0, 0.82, 0.6));
  // Brightness: a gamma curve that lifts (or deepens) dark areas, and a raised floor.
  light = pow(max(light, vec3(0.0)), vec3(1.3 - 0.6 * uBright)); // 1.0 at the default
  light = max(light, vec3(0.005 + 0.05 * uBright)); // 0.03 at the default, as before
  if (vAnim == 5) light = vec3(1.0);
  vec3 col = c.rgb * vTint * vShade * light;
  if (vAnim == 4) col = mix(col, vec3(1.0, 0.15, 0.1), 0.45);
  float f = clamp((vDist - uFog.x) / (uFog.y - uFog.x), 0.0, 1.0);
  float a = uAlpha < 1.0 ? uAlpha : 1.0;
  if (vAnim == 6) a = c.a * 0.85;
  outColor = vec4(mix(col, uFogColor, f), a);
}`;

const FLAT_VS = `#version 300 es
layout(location=0) in vec3 aPos;
uniform mat4 uProj, uView; uniform vec3 uOffset;
out float vDist;
void main() {
  vec4 vp = uView * vec4(aPos + uOffset, 1.0);
  gl_Position = uProj * vp;
  vDist = length(vp.xyz);
}`;

const FLAT_FS = `#version 300 es
precision highp float;
in float vDist;
uniform vec4 uColor; uniform vec2 uFog;
out vec4 outColor;
void main() {
  float f = uFog.y > 0.0 ? clamp((vDist - uFog.x) / (uFog.y - uFog.x), 0.0, 1.0) : 0.0;
  outColor = vec4(uColor.rgb, uColor.a * (1.0 - f));
}`;

function compile(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    u[info.name] = gl.getUniformLocation(p, info.name);
  }
  return { p, u };
}

// The 12 edges of a block's outline, as line vertices; box = [[min], [max]] within the block, or a
// tilted box [[min], [max], tilt] (tilt.js), drawn through its turned corners.
export function outlineLines(box) {
  const C = boxCorners(box || [[0, 0, 0], [1, 1, 1]], 0.003);
  const E = [0, 1, 1, 2, 2, 3, 3, 0, 4, 5, 5, 6, 6, 7, 7, 4, 0, 4, 1, 5, 2, 6, 3, 7];
  return new Float32Array(E.flatMap((i) => C[i]));
}

// The six clip planes of proj * view (both column-major), each as [a, b, c, d]
// with a*x + b*y + c*z + d >= 0 inside.
export function frustumPlanes(proj, view) {
  const m = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let v = 0;
    for (let k = 0; k < 4; k++) v += proj[k * 4 + r] * view[c * 4 + k];
    m[c * 4 + r] = v;
  }
  const row = (i) => [m[i], m[4 + i], m[8 + i], m[12 + i]];
  const w = row(3), planes = [];
  for (let i = 0; i < 3; i++) {
    const r = row(i);
    planes.push(w.map((v, k) => v + r[k]), w.map((v, k) => v - r[k]));
  }
  return planes;
}

// False when the box lies wholly outside one of the planes.
export function boxVisible(planes, x0, y0, z0, x1, y1, z1) {
  for (const [a, b, c, d] of planes) {
    if (a * (a > 0 ? x1 : x0) + b * (b > 0 ? y1 : y0) + c * (c > 0 ? z1 : z0) + d < 0) return false;
  }
  return true;
}

export function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}

export function viewMatrix(yaw, pitch, eye) {
  const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
  const r = [cy, 0, -sy];
  const u = [sy * sp, cp, cy * sp];
  const b = [sy * cp, -sp, cy * cp];
  const dot = (a, e) => a[0] * e[0] + a[1] * e[1] + a[2] * e[2];
  return new Float32Array([
    r[0], u[0], b[0], 0,
    r[1], u[1], b[1], 0,
    r[2], u[2], b[2], 0,
    -dot(r, eye), -dot(u, eye), -dot(b, eye), 1,
  ]);
}

const SECTION_H = 16;      // height of a chunk section
const CAVE_DIST = 8;       // chunks; beyond this, sections with no sky light are not drawn
export const FLUSH_MAX = 8; // chunks uploaded a frame, besides edited ones

// The lowest section of a far chunk drawn whether or not it sees the sky: the one below the
// lowest ground of the chunk (`land`, the generated ground height under any sky island), so
// the ground, everything above it and a sky island's underside always count as seen.
export function farKeepSection(land) {
  let low = Infinity;
  for (let i = 0; i < land.length; i++) if (land[i] < low) low = land[i];
  return Math.floor((low - 1) / SECTION_H);
}

// Where each section of a chunk goes in its two buffers (top down; offsets in bytes), the
// chunk's height range, and the part drawn far away: down to its lowest section that is lit
// or at keepSy or above (litY), that part's vertex counts (litSolid, litWater).
export function chunkLayout(ms, keepSy) {
  const B = PACKED_BYTES;
  const L = { so: new Array(ms.length), wo: new Array(ms.length), sb: 0, wb: 0, maxY: 0, minY: 0, litY: 0, litSolid: 0, litWater: 0 };
  let first = true;
  for (let sy = ms.length - 1; sy >= 0; sy--) {
    const m = ms[sy];
    if (!m) continue;
    L.so[sy] = L.sb; L.wo[sy] = L.wb;
    L.sb += (m.solid ? m.solid.count : 0) * B;
    L.wb += (m.water ? m.water.count : 0) * B;
    if (first) { L.maxY = (sy + 1) * SECTION_H; first = false; }
    L.minY = sy * SECTION_H;
    if (m.lit || sy >= keepSy) { L.litY = L.minY; L.litSolid = L.sb / B; L.litWater = L.wb / B; }
  }
  return L;
}
const STRIDE = 12 * 4;     // world meshes: x y z u v shade sky block anim r g b
const DYN_STRIDE = 9 * 4;  // mining cracks: the same without the tint

export class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
    if (!gl) throw new Error('WebGL2 is not available.');
    this.gl = gl;
    this.canvas = canvas;
    this.world = compile(gl, WORLD_VS, WORLD_FS);
    this.flat = compile(gl, FLAT_VS, FLAT_FS);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.vertexAttrib3f(6, 1, 1, 1); // the tint of parts that have no tint attribute

    this.outline = this.makeFlat(outlineLines(null));
    this.outlineBox = null; // the box it's drawn for (null = the whole block)
    this.sky = this.makeFlat(new Float32Array(18));
    this.clouds = this.makeFlat(new Float32Array(0));
    this.rain = this.makeFlat(new Float32Array(0));
    this.bolt = this.makeFlat(new Float32Array(0));
    this.dyn = this.makePart(new Float32Array(0), gl.DYNAMIC_DRAW, true); // entities, items, particles (tinted)
    this.crack = this.makePart(new Float32Array(0), gl.DYNAMIC_DRAW);
    this.pendingChunks = new Set(); // chunks whose buffers need rebuilding
    this.stats = { draws: 0, verts: 0, chunks: 0, culled: 0 }; // chunk drawing, last frame
    this.scale = 1;        // resolution scale, 0.4..1
    this.brightness = 0.5;
    this.waving = true;
  }

  makeFlat(data) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    gl.bindVertexArray(null);
    return { vao, vbo, count: data.length / 3 };
  }

  updateFlat(obj, data) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, obj.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    obj.count = data.length / 3;
  }

  updatePart(obj, data) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, obj.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    obj.count = data.length / obj.floats;
  }

  setAtlas(canvas) {
    const gl = this.gl;
    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    const mips = canvas.mips || [canvas];
    mips.forEach((m, i) => gl.texImage2D(gl.TEXTURE_2D, i, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, m));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, mips.length - 1);
    this.mipLevels = mips.length;
    this.setMipmaps(this.mipmaps !== false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  // Mipmaps on: distant textures are smoothed; off: always sharp (and shimmery).
  setMipmaps(on) {
    this.mipmaps = on;
    if (!this.tex) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, on && this.mipLevels > 1 ? gl.NEAREST_MIPMAP_LINEAR : gl.NEAREST);
  }

  // A vertex buffer in the world format; `tinted` parts carry the r g b tint (12 floats a
  // vertex), others 9. World meshes are tinted; dynamic parts say which they are.
  makePart(data, usage, tinted = usage !== this.gl.DYNAMIC_DRAW) {
    const gl = this.gl;
    if (!data.length && usage !== gl.DYNAMIC_DRAW) return null;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage || gl.STATIC_DRAW);
    const stride = tinted ? STRIDE : DYN_STRIDE;
    const attrs = [[0, 3, 0], [1, 2, 12], [2, 1, 20], [3, 1, 24], [4, 1, 28], [5, 1, 32]];
    if (tinted) attrs.push([6, 3, 36]);
    for (const [loc, size, off] of attrs) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off);
    }
    gl.bindVertexArray(null);
    const floats = tinted ? 12 : 9;
    return { vao, vbo, floats, count: data.length / floats };
  }

  freePart(part) {
    if (!part) return;
    this.gl.deleteBuffer(part.vbo);
    this.gl.deleteVertexArray(part.vao);
  }

  // Chunk meshes. A chunk has one buffer for solid faces and one for water, with its
  // sections stored top to bottom, so a chunk is one draw call a pass and a distant
  // chunk can stop at its lowest section that sees the sky.
  //
  // Replaces the mesh of section sy with a packed mesh (meshpack.js), or none. The
  // buffers are rebuilt on the next frame; `urgent` skips the wait for the chunk's
  // other sections still being meshed.
  setSectionMesh(chunk, sy, mesh, urgent = false) {
    const sn = mesh ? mesh.solid.length / PACKED_BYTES : 0, wn = mesh ? mesh.water.length / PACKED_BYTES : 0;
    if (!chunk.meshes[sy] && !sn && !wn) return;
    chunk.meshes[sy] = sn || wn
      ? { solid: sn ? { count: sn } : null, water: wn ? { count: wn } : null, lit: mesh.lit, data: mesh, so: 0, wo: 0 }
      : null;
    if (!chunk.gpuDirty) { chunk.gpuDirty = performance.now(); this.pendingChunks.add(chunk); }
    if (urgent) chunk.gpuUrgent = true;
  }

  freeChunk(chunk) {
    if (chunk.gpu) { this.freePart(chunk.gpu.solid); this.freePart(chunk.gpu.water); chunk.gpu = null; }
    chunk.meshes.fill(null);
    chunk.gpuDirty = 0;
    this.pendingChunks.delete(chunk);
  }

  makeChunkPart(bytes) {
    if (!bytes) return null;
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.STATIC_DRAW);
    const B = PACKED_BYTES;
    for (let i = 0; i <= 6; i++) gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, B, 0);
    gl.vertexAttribPointer(1, 2, gl.UNSIGNED_SHORT, true, B, 12);
    gl.vertexAttribPointer(2, 1, gl.UNSIGNED_BYTE, true, B, 16);
    gl.vertexAttribPointer(3, 1, gl.UNSIGNED_BYTE, true, B, 17);
    gl.vertexAttribPointer(4, 1, gl.UNSIGNED_BYTE, true, B, 18);
    gl.vertexAttribPointer(5, 1, gl.UNSIGNED_BYTE, false, B, 19);
    gl.vertexAttribPointer(6, 3, gl.UNSIGNED_BYTE, true, B, 20);
    gl.bindVertexArray(null);
    return { vao, vbo, count: bytes / B };
  }

  // Uploads the chunks whose sections changed. A chunk with sections still in the
  // worker pool waits a moment, so a new chunk is uploaded once, not once a section.
  // At most FLUSH_MAX chunks go up a frame, the rest on later frames; a chunk with an
  // edit (urgent) never waits and does not count.
  flush(now) {
    let n = 0;
    for (const c of this.pendingChunks) {
      if (!c.gpuUrgent) {
        if (c.meshJobs && now - c.gpuDirty < 150) continue;
        if (n >= FLUSH_MAX) continue;
        n++;
      }
      this.rebuildChunk(c);
      this.pendingChunks.delete(c);
      c.gpuDirty = 0;
      c.gpuUrgent = false;
    }
  }

  // Builds a chunk's two buffers from its section records: new data is uploaded,
  // unchanged sections are copied from the old buffers on the GPU.
  rebuildChunk(c) {
    const gl = this.gl, B = PACKED_BYTES, old = c.gpu, ms = c.meshes;
    const { so, wo, sb, wb, maxY, minY, litY, litSolid, litWater } = chunkLayout(ms, farKeepSection(c.land));
    const g = { solid: null, water: null, maxY, minY, litY, litSolid, litWater };
    for (const pass of ['solid', 'water']) {
      const off = pass === 'solid' ? so : wo, key = pass === 'solid' ? 'so' : 'wo';
      const part = this.makeChunkPart(pass === 'solid' ? sb : wb);
      g[pass] = part;
      if (!part) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, part.vbo);
      if (old && old[pass]) gl.bindBuffer(gl.COPY_READ_BUFFER, old[pass].vbo);
      for (let sy = ms.length - 1; sy >= 0; sy--) {
        const m = ms[sy];
        if (!m || !m[pass]) continue;
        if (m.data) gl.bufferSubData(gl.ARRAY_BUFFER, off[sy], m.data[pass]);
        else gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.ARRAY_BUFFER, m[key], off[sy], m[pass].count * B);
      }
    }
    gl.bindBuffer(gl.COPY_READ_BUFFER, null);
    for (let sy = 0; sy < ms.length; sy++) if (ms[sy]) { ms[sy].so = so[sy]; ms[sy].wo = wo[sy]; ms[sy].data = null; }
    if (old) { this.freePart(old.solid); this.freePart(old.water); }
    c.gpu = g.solid || g.water ? g : null;
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2) * this.scale;
    const w = Math.floor(this.canvas.clientWidth * dpr), h = Math.floor(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.gl.viewport(0, 0, w, h);
  }

  render(s) {
    const gl = this.gl;
    gl.clearColor(s.sky[0], s.sky[1], s.sky[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const F = this.flat;
    gl.useProgram(F.p);
    gl.uniformMatrix4fv(F.u.uProj, false, s.proj);
    gl.uniformMatrix4fv(F.u.uView, false, s.view);
    gl.uniform3fv(F.u.uOffset, s.eye);
    gl.uniform2f(F.u.uFog, 0, 0);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    for (const [dir, color, size] of [[s.sunDir, s.sunColor, 34], [s.sunDir.map((v) => -v), s.moonColor, 22]]) {
      if (color[3] <= 0.01) continue;
      this.updateFlat(this.sky, billboard(dir, 400, size));
      gl.uniform4fv(F.u.uColor, color);
      gl.bindVertexArray(this.sky.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.sky.count);
    }
    gl.disable(gl.BLEND);
    gl.depthMask(true);

    const W = this.world;
    gl.useProgram(W.p);
    gl.uniformMatrix4fv(W.u.uProj, false, s.proj);
    gl.uniformMatrix4fv(W.u.uView, false, s.view);
    gl.uniform3fv(W.u.uFogColor, s.sky);
    gl.uniform2fv(W.u.uFog, s.fog);
    gl.uniform1f(W.u.uSkyMul, s.skyMul);
    gl.uniform1f(W.u.uTime, s.time);
    gl.uniform1f(W.u.uWave, this.waving ? 1 : 0);
    gl.uniform1f(W.u.uBright, this.brightness);
    this.handLight = s.handLight || 0; // the held light last drawn with (for tests)
    gl.uniform1f(W.u.uHand, this.handLight);
    gl.uniform1f(W.u.uAlpha, 1);
    gl.uniform1i(W.u.uTex, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    this.flush(performance.now());
    const waters = [];
    const planes = frustumPlanes(s.proj, s.view);
    const ecx = Math.floor(s.eye[0]) >> 4, ecz = Math.floor(s.eye[2]) >> 4;
    const st = this.stats;
    st.draws = 0; st.verts = 0; st.chunks = 0; st.culled = 0;
    for (const c of s.chunks) {
      const g = c.gpu;
      if (!g) continue;
      st.chunks++;
      // Far chunks stop at their lowest section that sees the sky: caves below it
      // could only show through an opening too small to make out at that distance.
      const far = Math.max(Math.abs(c.cx - ecx), Math.abs(c.cz - ecz)) > CAVE_DIST;
      const ns = !g.solid ? 0 : far ? g.litSolid : g.solid.count;
      const nw = !g.water ? 0 : far ? g.litWater : g.water.count;
      const x0 = c.cx * 16, z0 = c.cz * 16;
      if ((!ns && !nw) || !boxVisible(planes, x0 - 1, (far ? g.litY : g.minY) - 1, z0 - 1, x0 + 17, g.maxY + 1, z0 + 17)) { st.culled++; continue; }
      if (ns) {
        gl.bindVertexArray(g.solid.vao);
        gl.drawArrays(gl.TRIANGLES, 0, ns);
        st.draws++; st.verts += ns;
      }
      if (nw) {
        const dx = x0 + 8 - s.eye[0], dz = z0 + 8 - s.eye[2];
        waters.push([dx * dx + dz * dz, g.water, nw]);
      }
    }

    // Entities, items and particles
    if (s.dynData && s.dynData.length) {
      this.updatePart(this.dyn, s.dynData);
      gl.bindVertexArray(this.dyn.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.dyn.count);
    }

    // Mining cracks
    if (s.crackData) {
      this.updatePart(this.crack, s.crackData);
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      gl.uniform1f(W.u.uAlpha, 0.999);
      gl.bindVertexArray(this.crack.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.crack.count);
      gl.uniform1f(W.u.uAlpha, 1);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    gl.useProgram(F.p);
    if (s.target) {
      // Smaller blocks (torches, plants) are outlined at their own size.
      const box = s.targetBox || null;
      if (box !== this.outlineBox) { this.updateFlat(this.outline, outlineLines(box)); this.outlineBox = box; }
      gl.uniform3f(F.u.uOffset, s.target[0], s.target[1], s.target[2]);
      gl.uniform4f(F.u.uColor, 0.05, 0.05, 0.05, 1);
      gl.uniform2f(F.u.uFog, 0, 0);
      gl.bindVertexArray(this.outline.vao);
      gl.drawArrays(gl.LINES, 0, this.outline.count);
    }

    gl.enable(gl.BLEND);
    if (s.boltData) {
      this.updateFlat(this.bolt, s.boltData);
      gl.uniform3f(F.u.uOffset, 0, 0, 0);
      gl.uniform4f(F.u.uColor, 0.92, 0.95, 1, 0.95);
      gl.uniform2f(F.u.uFog, 0, 0);
      gl.bindVertexArray(this.bolt.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.bolt.count);
    }
    if (s.cloudData) {
      this.updateFlat(this.clouds, s.cloudData);
      gl.uniform3f(F.u.uOffset, 0, 0, 0);
      gl.uniform4fv(F.u.uColor, s.cloudColor);
      gl.uniform2f(F.u.uFog, s.fog[1] * 0.9, s.fog[1] * 1.6);
      gl.bindVertexArray(this.clouds.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.clouds.count);
    }

    gl.useProgram(W.p);
    gl.uniform1f(W.u.uAlpha, 0.74);
    gl.depthMask(false);
    waters.sort((a, b) => b[0] - a[0]);
    for (const [, part, n] of waters) {
      gl.bindVertexArray(part.vao);
      gl.drawArrays(gl.TRIANGLES, 0, n);
      st.draws++; st.verts += n;
    }

    if (s.rainData && s.rainData.length) {
      gl.useProgram(F.p);
      this.updateFlat(this.rain, s.rainData);
      gl.uniform3f(F.u.uOffset, 0, 0, 0);
      gl.uniform4fv(F.u.uColor, s.rainColor);
      gl.uniform2f(F.u.uFog, 0, 0);
      gl.bindVertexArray(this.rain.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.rain.count);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }
}

function billboard(dir, dist, size) {
  const n = Math.hypot(dir[0], dir[1], dir[2]);
  const d = dir.map((v) => v / n);
  let up = Math.abs(d[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0];
  const r = [up[1] * d[2] - up[2] * d[1], up[2] * d[0] - up[0] * d[2], up[0] * d[1] - up[1] * d[0]];
  const rn = Math.hypot(...r);
  for (let i = 0; i < 3; i++) r[i] /= rn;
  up = [d[1] * r[2] - d[2] * r[1], d[2] * r[0] - d[0] * r[2], d[0] * r[1] - d[1] * r[0]];
  const c = d.map((v) => v * dist);
  const pt = (a, b) => [0, 1, 2].map((i) => c[i] + (r[i] * a + up[i] * b) * size);
  const p = [pt(-1, -1), pt(1, -1), pt(1, 1), pt(-1, 1)];
  return new Float32Array([...p[0], ...p[1], ...p[2], ...p[0], ...p[2], ...p[3]]);
}
