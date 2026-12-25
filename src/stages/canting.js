// TAHAP 1: CANTING DAN MALAM YANG MENDINGIN.
// Menulis: fabric.wax  (R = tebal malam H dalam mm, G = daya resap P 0..1)
//
// Model:
//  - Titik pointer dihaluskan dengan spline Catmull-Rom seragam (Modul 9) lalu disampel
//    ulang dengan jarak tetap.
//  - Suhu malam di canting sejak terakhir dicelup ke wajan (pendinginan Newton):
//        T(t) = T_env + (T0 - T_env) exp(-t / tau)
//  - Lebar goresan w bergantung suhu (malam panas lebih encer, lebih melebar), tebal dari
//    kekekalan volume: debit Q (mm^3/s) dibagi kecepatan tangan v dan lebar w:
//        h = Q / (v w);  jika h > h_max maka h = h_max dan w = Q / (v h_max)  (tetesan melebar)
//  - Daya resap p turun saat malam mendingin. Di bawah T_min malam membeku di cucuk canting.
//  - Tiap sampel di-"splat" ke tekstur dengan profil kubah (penampang tetesan):
//        H = max(H, h sqrt(1 - (d/r)^2))

import { Stage } from './Stage.js';
import { createProgram } from '../gl/gl.js';
import { FABRIC_SIZE_MM } from '../fabric.js';

const T_ENV = 28;     // suhu ruang (°C)
const T_MIN = 52;     // di bawah ini malam membeku di cucuk canting
const T_REF = 85;     // suhu acuan untuk normalisasi
const H_MAX = 0.45;   // tebal maksimum satu lapis goresan (mm)

// Tiap splat digambar sebagai quad kecil (instancing) dengan blending MAX langsung ke
// tekstur malam, sehingga H = max(H, h * profil) tanpa membaca-tulis seluruh tekstur.
const SPLAT_VS = `#version 300 es
layout(location = 0) in vec2 aCorner;   // -1..1
layout(location = 1) in vec4 aSplat;    // u, v, jari-jari (mm), tebal h (mm)
layout(location = 2) in float aPen;     // daya resap p
uniform float uSize;
out vec2 vLocal;
flat out vec4 vSplat;
flat out float vPen;
void main() {
  vLocal = aCorner * 1.05;
  vSplat = aSplat;
  vPen = aPen;
  vec2 uv = aSplat.xy + vLocal * aSplat.z / uSize;
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`;

const SPLAT_FS = `#version 300 es
precision highp float;
in vec2 vLocal;
flat in vec4 vSplat;
flat in float vPen;
out vec4 outColor;
void main() {
  float x = length(vLocal);
  if (x >= 1.0) discard;
  float prof = sqrt(1.0 - x * x);       // penampang tetesan (kubah)
  outColor = vec4(vSplat.w * prof, prof > 0.2 ? vPen : 0.0, 0.0, 0.0);
}`;

/** Titik pada spline Catmull-Rom seragam antara p1 dan p2. */
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [0, 1].map((c) => 0.5 * (
    2 * p1[c] +
    (-p0[c] + p2[c]) * t +
    (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 +
    (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3));
}

export class CantingStage extends Stage {
  static id = 'canting';
  static label = '1 Canting';
  static owner = 'A';
  static help = 'Gambar motif dengan malam. Malam mendingin selama dipakai: goresan makin tebal dan kurang meresap. Celup canting ke wajan untuk memanaskan lagi.';

  params() {
    return [
      { key: 'T0', label: 'Suhu malam di wajan T0 (°C)', min: 60, max: 95, step: 1, value: 78 },
      { key: 'tau', label: 'Waktu dingin τ (s)', min: 2, max: 60, step: 0.5, value: 20 },
      { key: 'Q', label: 'Debit canting Q (mm³/s)', min: 0.5, max: 10, step: 0.1, value: 3 },
      { key: 'w0', label: 'Lebar cucuk canting (mm)', min: 0.4, max: 3, step: 0.05, value: 1.1 },
      { key: 'alwaysHot', label: 'Canting selalu panas (0/1)', min: 0, max: 1, step: 1, value: 0 },
    ];
  }

  constructor(gl, fabric) {
    super(gl, fabric);
    this.prog = createProgram(gl, SPLAT_VS, SPLAT_FS);
    this.capacity = 4096;
    this.inst = new Float32Array(5 * this.capacity);
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    const corner = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, corner);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.instBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.inst.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 20, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 20, 16);
    gl.vertexAttribDivisor(2, 1);
    gl.bindVertexArray(null);
    this.pts = [];            // titik goresan: {uv:[u,v], t (ms)}
    this.pending = [];        // splat yang belum ditulis
    this.lastDip = performance.now();
    this.drawing = false;
    this.lastSampleT = 0;
    this.lastT = 0;
  }

  actions() {
    return [
      { label: 'Celup canting ke wajan', run: () => this.dip() },
      { label: 'Motif contoh (kawung)', run: () => this.drawKawung() },
      { label: 'Hapus malam', run: () => this.fabric.clearTexture('wax') },
    ];
  }

  dip(t = performance.now()) { this.lastDip = t; }

  temperature(t) {
    if (this.p.alwaysHot) return this.p.T0;
    const age = Math.max(0, (t - this.lastDip) / 1000);
    return T_ENV + (this.p.T0 - T_ENV) * Math.exp(-age / this.p.tau);
  }

  info() {
    const T = this.temperature(performance.now());
    return T < T_MIN ? `Malam ${T.toFixed(0)}°C: membeku, celup canting!` : `Suhu malam ${T.toFixed(1)}°C`;
  }

  /** Hitung splat untuk satu titik goresan. v = kecepatan tangan (mm/s). */
  #splat(uv, v, t) {
    const T = this.temperature(t);
    if (T < T_MIN) return;
    const theta = Math.min(1, Math.max(0, (T - T_MIN) / (T_REF - T_MIN)));
    let w = this.p.w0 * (0.55 + 0.45 * theta);     // lebar goresan (mm)
    let h = this.p.Q / (Math.max(v, 2) * w);       // tebal dari kekekalan volume
    if (h > H_MAX) { w = Math.min(this.p.Q / (Math.max(v, 2) * H_MAX), 4 * this.p.w0); h = H_MAX; }
    const pen = Math.pow(theta, 0.7);
    this.pending.push([uv[0], uv[1], w / 2, h, pen]);
  }

  /** Sampel ulang segmen p1->p2 (Catmull-Rom) dengan jarak seragam lalu splat. */
  #segment(p0, p1, p2, p3) {
    const S = FABRIC_SIZE_MM;
    const lenMM = Math.hypot(p2.uv[0] - p1.uv[0], p2.uv[1] - p1.uv[1]) * S;
    const dtSec = Math.max((p2.t - p1.t) / 1000, 1e-3);
    const v = lenMM / dtSec;
    const step = 0.15; // mm
    const m = Math.max(1, Math.ceil(lenMM / step));
    for (let i = 1; i <= m; i++) {
      const s = i / m;
      this.#splat(catmullRom(p0.uv, p1.uv, p2.uv, p3.uv, s), v, p1.t + s * (p2.t - p1.t));
    }
  }

  #addPoint(uv, t) {
    const pts = this.pts;
    const last = pts[pts.length - 1];
    if (last && Math.hypot(uv[0] - last.uv[0], uv[1] - last.uv[1]) * FABRIC_SIZE_MM < 0.3) return;
    pts.push({ uv, t });
    const n = pts.length;
    if (n === 1) { this.#splat(uv, 10, t); return; }
    if (n >= 3) {
      // segmen pts[n-3] -> pts[n-2] kini punya tetangga di kedua sisi
      const p0 = pts[n - 4] || pts[n - 3];
      this.#segment(p0, pts[n - 3], pts[n - 2], pts[n - 1]);
    }
    this.lastSampleT = t;
  }

  #finishStroke() {
    const pts = this.pts, n = pts.length;
    if (n >= 2) {
      const p0 = pts[n - 3] || pts[n - 2];
      this.#segment(p0, pts[n - 2], pts[n - 1], pts[n - 1]);
    }
    this.pts = [];
    this.flush();
  }

  onPointerDown(uv, pressure, t) {
    this.drawing = true;
    this.pts = [];
    this.#addPoint(uv, t);
    this.flush();
  }

  onPointerMove(uv, pressure, t) {
    if (!this.drawing) return;
    this.#addPoint(uv, t);
    this.lastT = t;
    this.flush();
  }

  onPointerUp() {
    if (!this.drawing) return;
    this.drawing = false;
    this.#finishStroke();
  }

  update() {
    // Canting diam di satu titik: malam terus mengalir sehingga tetesan melebar.
    const now = performance.now();
    if (this.drawing && this.pts.length && now - this.lastSampleT > 150) {
      this.#splat(this.pts[this.pts.length - 1].uv, 2, now);
      this.lastSampleT = now;
      this.flush();
    }
  }

  /** Tulis semua splat tertunda ke fabric.wax (blending MAX, instancing). */
  flush() {
    const gl = this.gl, target = this.fabric.wax.read;
    if (!this.pending.length) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.w, target.h);
    gl.useProgram(this.prog.prog);
    gl.uniform1f(this.prog.uniforms.uSize.loc, FABRIC_SIZE_MM);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    gl.bindVertexArray(this.vao);
    while (this.pending.length) {
      const batch = this.pending.splice(0, this.capacity);
      batch.forEach((sp, i) => this.inst.set(sp, 5 * i));
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.inst, 0, 5 * batch.length);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, batch.length);
    }
    gl.bindVertexArray(null);
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /**
   * Gambar goresan terprogram melalui model canting yang sama (untuk demo dan
   * evaluasi yang bisa diulang). path: array [u,v]; speed mm/s; dip: celup sebelum mulai.
   */
  drawPath(path, speed = 15, { dip = true, t0 = performance.now() } = {}) {
    if (dip) this.dip(t0);
    let t = t0;
    this.pts = [];
    path.forEach((uv, i) => {
      if (i > 0) t += Math.hypot(uv[0] - path[i - 1][0], uv[1] - path[i - 1][1]) * FABRIC_SIZE_MM / speed * 1000;
      this.#addPoint(uv, t);
    });
    this.#finishStroke();
    return t;
  }

  /**
   * Motif kawung sederhana: empat kelopak elips di sekitar tiap titik grid, plus bingkai.
   * fill = true: kelopak juga ditutup penuh dengan malam (nembok) memakai cucuk lebih lebar.
   */
  drawKawung({ cells = 4, speed = 15, margin = 0.08, fill = true } = {}) {
    const span = 1 - 2 * margin, c = span / cells;
    let t = performance.now();
    const ellipse = (cx, cy, a, b, rot) => {
      const pts = [];
      for (let i = 0; i <= 48; i++) {
        const th = (i / 48) * 2 * Math.PI;
        const x = a * Math.cos(th), y = b * Math.sin(th);
        pts.push([cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)]);
      }
      return pts;
    };
    for (let j = 0; j <= cells; j++) {
      for (let i = 0; i <= cells; i++) {
        const cx = margin + i * c, cy = margin + j * c;
        for (let k = 0; k < 4; k++) {
          const rot = Math.PI / 4 + k * Math.PI / 2;
          const off = c * 0.27;
          const ex = cx + off * Math.cos(rot), ey = cy + off * Math.sin(rot);
          const inside = ([u, v]) => u > 0.02 && u < 0.98 && v > 0.02 && v < 0.98;
          const path = ellipse(ex, ey, c * 0.24, c * 0.13, rot).filter(inside);
          if (path.length > 2) t = this.drawPath(path, speed, { t0: t + 400 });
          if (fill) t = this.#fillEllipse(ex, ey, c * 0.24, c * 0.13, rot, t, inside);
        }
        if (i < cells && j < cells) {
          const dot = ellipse(cx + c / 2, cy + c / 2, c * 0.05, c * 0.05, 0);
          t = this.drawPath(dot, speed * 0.6, { t0: t + 400 });
        }
      }
    }
    const m = margin * 0.5;
    t = this.drawPath([[m, m], [1 - m, m], [1 - m, 1 - m], [m, 1 - m], [m, m]], speed * 1.5, { t0: t + 400 });
    this.dip();
  }

  /** Tutup bagian dalam elips dengan goresan sejajar sumbu panjang (nembok). */
  #fillEllipse(cx, cy, a, b, rot, t, inside) {
    const w0 = this.p.w0;
    this.p.w0 = 2.2;                                   // cucuk canting tembok
    const gap = 1.5 / FABRIC_SIZE_MM, inset = 0.7 / FABRIC_SIZE_MM;
    const cr = Math.cos(rot), sr = Math.sin(rot);
    for (let y = -b + inset; y <= b - inset; y += gap) {
      const hx = a * Math.sqrt(Math.max(0, 1 - (y / b) ** 2)) - inset;
      if (hx <= 0) continue;
      const P = (x) => [cx + x * cr - y * sr, cy + x * sr + y * cr];
      const p1 = P(-hx), p2 = P(hx);
      if (inside(p1) && inside(p2)) t = this.drawPath([p1, P(0), p2], 8, { t0: t + 150 });
    }
    this.p.w0 = w0;
    return t;
  }

  onEnter() { this.dip(); } // pengguna mulai dengan canting yang baru dicelup

  reset() {
    this.pts = [];
    this.pending = [];
    this.drawing = false;
    this.dip();
  }
}
