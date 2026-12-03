// WebGL2 renderer: chunk meshes, sun/moon, clouds and the block-selection outline.

const WORLD_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aUV;
layout(location=2) in float aShade;
uniform mat4 uProj, uView;
out vec2 vUV; out float vShade; out float vDist;
void main() {
  vec4 vp = uView * vec4(aPos, 1.0);
  gl_Position = uProj * vp;
  vUV = aUV; vShade = aShade; vDist = length(vp.xyz);
}`;

const WORLD_FS = `#version 300 es
precision highp float;
in vec2 vUV; in float vShade; in float vDist;
uniform sampler2D uTex;
uniform vec3 uFogColor; uniform vec2 uFog; uniform float uLight; uniform float uAlpha;
out vec4 outColor;
void main() {
  vec4 c = texture(uTex, vUV);
  if (uAlpha >= 1.0 && c.a < 0.5) discard;
  float l = vShade > 1.5 ? 1.0 : vShade * uLight;
  vec3 col = c.rgb * l;
  float f = clamp((vDist - uFog.x) / (uFog.y - uFog.x), 0.0, 1.0);
  outColor = vec4(mix(col, uFogColor, f), uAlpha);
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

export class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
    if (!gl) throw new Error('WebGL2 is not available in this browser.');
    this.gl = gl;
    this.canvas = canvas;
    this.world = compile(gl, WORLD_VS, WORLD_FS);
    this.flat = compile(gl, FLAT_VS, FLAT_FS);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    // Unit-cube outline for the targeted block.
    const e = 0.003, lo = -e, hi = 1 + e;
    const C = [[lo, lo, lo], [hi, lo, lo], [hi, lo, hi], [lo, lo, hi], [lo, hi, lo], [hi, hi, lo], [hi, hi, hi], [lo, hi, hi]];
    const E = [0, 1, 1, 2, 2, 3, 3, 0, 4, 5, 5, 6, 6, 7, 7, 4, 0, 4, 1, 5, 2, 6, 3, 7];
    this.outline = this.makeFlat(new Float32Array(E.flatMap((i) => C[i])), gl.STATIC_DRAW);
    this.sky = this.makeFlat(new Float32Array(18), gl.DYNAMIC_DRAW);
    this.clouds = this.makeFlat(new Float32Array(0), gl.DYNAMIC_DRAW);
  }

  makeFlat(data, usage) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage);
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

  setAtlas(canvas) {
    const gl = this.gl;
    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  makePart(data) {
    if (!data.length) return null;
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 24, 20);
    gl.bindVertexArray(null);
    return { vao, vbo, count: data.length / 6 };
  }

  freePart(part) {
    if (!part) return;
    this.gl.deleteBuffer(part.vbo);
    this.gl.deleteVertexArray(part.vao);
  }

  setChunkMesh(chunk, meshData) {
    this.freeChunk(chunk);
    chunk.mesh = { solid: this.makePart(meshData.solid), water: this.makePart(meshData.water) };
  }

  freeChunk(chunk) {
    if (!chunk.mesh) return;
    this.freePart(chunk.mesh.solid);
    this.freePart(chunk.mesh.water);
    chunk.mesh = null;
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.floor(this.canvas.clientWidth * dpr), h = Math.floor(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.gl.viewport(0, 0, w, h);
  }

  // s: { proj, view, eye, sky, fog:[near,far], light, chunks, target, sunDir, sunColor, moonColor, cloudData, cloudColor }
  render(s) {
    const gl = this.gl;
    gl.clearColor(s.sky[0], s.sky[1], s.sky[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Sun and moon, drawn far away relative to the camera.
    const F = this.flat;
    gl.useProgram(F.p);
    gl.uniformMatrix4fv(F.u.uProj, false, s.proj);
    gl.uniformMatrix4fv(F.u.uView, false, s.view);
    gl.uniform3fv(F.u.uOffset, s.eye);
    gl.uniform2f(F.u.uFog, 0, 0);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    for (const [dir, color, size] of [[s.sunDir, s.sunColor, 34], [s.sunDir.map((v) => -v), s.moonColor, 22]]) {
      this.updateFlat(this.sky, billboard(dir, 400, size));
      gl.uniform4fv(F.u.uColor, color);
      gl.bindVertexArray(this.sky.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.sky.count);
    }
    gl.disable(gl.BLEND);
    gl.depthMask(true);

    // Opaque + cutout geometry.
    const W = this.world;
    gl.useProgram(W.p);
    gl.uniformMatrix4fv(W.u.uProj, false, s.proj);
    gl.uniformMatrix4fv(W.u.uView, false, s.view);
    gl.uniform3fv(W.u.uFogColor, s.sky);
    gl.uniform2fv(W.u.uFog, s.fog);
    gl.uniform1f(W.u.uLight, s.light);
    gl.uniform1f(W.u.uAlpha, 1);
    gl.uniform1i(W.u.uTex, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    const waters = [];
    for (const c of s.chunks) {
      if (!c.mesh) continue;
      if (c.mesh.solid) {
        gl.bindVertexArray(c.mesh.solid.vao);
        gl.drawArrays(gl.TRIANGLES, 0, c.mesh.solid.count);
      }
      if (c.mesh.water) {
        const dx = c.cx * 16 + 8 - s.eye[0], dz = c.cz * 16 + 8 - s.eye[2];
        waters.push([dx * dx + dz * dz, c.mesh.water]);
      }
    }

    // Selection outline.
    if (s.target) {
      gl.useProgram(F.p);
      gl.uniform3f(F.u.uOffset, s.target[0], s.target[1], s.target[2]);
      gl.uniform4f(F.u.uColor, 0.05, 0.05, 0.05, 1);
      gl.uniform2f(F.u.uFog, 0, 0);
      gl.bindVertexArray(this.outline.vao);
      gl.drawArrays(gl.LINES, 0, this.outline.count);
    }

    // Clouds and water (translucent).
    gl.enable(gl.BLEND);
    if (s.cloudData) {
      gl.useProgram(F.p);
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
    for (const [, part] of waters) {
      gl.bindVertexArray(part.vao);
      gl.drawArrays(gl.TRIANGLES, 0, part.count);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }
}

function billboard(dir, dist, size) {
  // Build a square facing the origin, centered at dir*dist.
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
