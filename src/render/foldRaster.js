// Merasterisasi kelengkungan kain ke tekstur fabric.fold di ruang UV (Modul 4).
//
// Per vertex: K = kelengkungan utama maksimum dan a = arah lipatan (src/sim/clothSim.js).
// Mesh kain digambar dalam ruang UV (posisi = UV). Interpolasi barisentrik biasa hanya kontinu
// nilainya: gradien K melompat di tiap edge, sehingga detektor puncak di tahap retak menemukan
// garis grid, bukan lipatan. Karena itu koordinat grid diinterpolasi barisentrik, lalu nilai
// vertex dirata-ratakan dengan bobot B-spline kubik 4x4 (kontinu sampai turunan kedua).
// Arah dirata-ratakan dalam bentuk sudut ganda (K cos 2a, K sin 2a) karena a dan a + pi sama.

import { createProgram, createTexture } from '../gl/gl.js';

const VS = `#version 300 es
layout(location = 0) in vec2 aUv;
uniform float uN;
out vec2 vGrid;
void main() {
  vGrid = aUv * (uN - 1.0);
  gl_Position = vec4(aUv * 2.0 - 1.0, 0.0, 1.0);
}`;

const FS = `#version 300 es
precision highp float;
in vec2 vGrid;
uniform sampler2D uVert;   // K, K cos 2a, K sin 2a per vertex
uniform float uN;
uniform float uBorder;     // jumlah cincin tepi yang tidak direkam
out vec4 outColor;
vec4 weights(float t) {
  float s = 1.0 - t;
  return vec4(s * s * s, 3.0 * t * t * t - 6.0 * t * t + 4.0, 3.0 * s * s * s - 6.0 * s * s + 4.0, t * t * t) / 6.0;
}
void main() {
  // Di luar daerah terekam tidak ada lipatan yang tercatat.
  if (any(lessThan(vGrid, vec2(uBorder))) || any(greaterThan(vGrid, vec2(uN - 1.0 - uBorder)))) { outColor = vec4(0.0); return; }
  vec2 base = floor(vGrid), f = vGrid - base;
  vec4 wx = weights(f.x), wy = weights(f.y);
  vec3 s = vec3(0.0);
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
    // Cincin tepi tidak direkam: pakai vertex terekam terdekat agar tidak muncul puncak palsu di batasnya.
    vec2 q = clamp(base + vec2(float(i) - 1.0, float(j) - 1.0), vec2(uBorder), vec2(uN - 1.0 - uBorder));
    s += wx[i] * wy[j] * texelFetch(uVert, ivec2(q), 0).xyz;
  }
  float a = 0.5 * atan(s.z, s.y);
  if (a < 0.0) a += 3.14159265;
  outColor = vec4(s.x, a, s.y, s.z);
}`;

export const BORDER_RINGS = 4;

export class FoldRaster {
  constructor(gl, fabric, sim) {
    this.gl = gl;
    this.fabric = fabric;
    this.sim = sim;
    this.prog = createProgram(gl, VS, FS);
    this.vals = new Float32Array(4 * sim.n * sim.n);
    this.vert = createTexture(gl, sim.n, sim.n, { filter: 'nearest', float32: true });
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    const uvBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, sim.uv, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, sim.tris, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
  }

  write() {
    const gl = this.gl, sim = this.sim, f = this.fabric;
    const { vertK: K, vertA: A } = sim;
    let kMax = 0;
    for (let v = 0; v < K.length; v++) {
      this.vals[4 * v] = K[v];
      this.vals[4 * v + 1] = K[v] * Math.cos(2 * A[v]);
      this.vals[4 * v + 2] = K[v] * Math.sin(2 * A[v]);
      if (K[v] > kMax) kMax = K[v];
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.vert.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, sim.n, sim.n, gl.RGBA, gl.FLOAT, this.vals);
    const target = f.fold.write;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.w, target.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.prog.prog);
    gl.uniform1i(this.prog.uniforms.uVert.loc, 0);
    gl.uniform1f(this.prog.uniforms.uN.loc, sim.n);
    gl.uniform1f(this.prog.uniforms.uBorder.loc, BORDER_RINGS);
    gl.bindVertexArray(this.vao);
    gl.drawElements(gl.TRIANGLES, sim.tris.length, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    f.fold.swap();
    return { kMax };
  }
}
