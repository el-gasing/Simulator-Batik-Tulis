// TAHAP 4: CELUP DAN DIFUSI PEWARNA.
// Membaca: fabric.wax (H, P), fabric.crack (C)
// Menulis: fabric.dye (R = c1, G = c2, B = c3, A = c4)
//
// Kekuatan penahan malam: R = clamp(H / 0.08 mm) * smoothstep(0.15, 0.6, P) * (1 - C).
// Malam yang meresap cukup dalam (P > 0.6) menahan penuh; malam dingin yang hanya menempel
// di permukaan (P < 0.15) tidak menahan.
// Malam utuh yang meresap menahan warna; retakan dan malam yang kurang meresap membiarkannya masuk.
//
// Selama kain di dalam bak pewarna ke-i:
//    dc/dt = div( D grad c ) + k_bath (1 - R) (1 - c)          (untuk pewarna aktif)
//    D = diag(D_lusi, D_pakan) * (1 - 0.9 R)                  (serat di bawah malam hampir tidak dibasahi)
// Diskretisasi beda hingga 5 titik dengan difusivitas di tiap sisi sel (rata-rata dua sel),
// integrasi Euler eksplisit, ping-pong tekstur. Syarat stabil (Modul 10):
//    dt <= dx^2 / (2 (D_lusi + D_pakan))
// dt dipilih = cfl * batas itu (cfl < 1), dan tidak lebih dari 0.2 / k_bath.

import { Stage } from './Stage.js';
import { createPass, runPass } from '../gl/gl.js';
import { FABRIC_SIZE_MM } from '../fabric.js';

export const DYE_NAMES = ['nila (biru)', 'soga (coklat)', 'mengkudu (merah)', 'kunyit (kuning)'];

const STEP_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uDye;
uniform sampler2D uWax;
uniform sampler2D uCrack;
uniform float uTexel;
uniform float uDx;       // mm per texel
uniform float uDt;       // s per iterasi
uniform float uDw;       // difusivitas arah lusi (u), mm^2/s
uniform float uDp;       // difusivitas arah pakan (v), mm^2/s
uniform float uRate;     // laju serap dari bak (1/s)
uniform vec4 uBath;      // kanal pewarna yang sedang dicelup (one-hot), 0 jika tidak
uniform float uUseWax;   // 0 untuk uji solver tanpa malam
uniform float uClamp;    // 1 = batasi 0..1 (aplikasi), 0 = tanpa batas (uji solver)

float resist(vec2 uv) {
  vec4 w = texture(uWax, uv);
  return uUseWax * clamp(w.r / 0.08, 0.0, 1.0) * smoothstep(0.15, 0.6, w.g) * (1.0 - texture(uCrack, uv).r);
}

void main() {
  vec2 ex = vec2(uTexel, 0.0), ey = vec2(0.0, uTexel);
  vec4 c = texture(uDye, vUv);
  vec4 cE = texture(uDye, vUv + ex), cW = texture(uDye, vUv - ex);
  vec4 cN = texture(uDye, vUv + ey), cS = texture(uDye, vUv - ey);
  float r = resist(vUv);
  float g = 1.0 - 0.9 * r;
  // difusivitas di sisi sel (rata-rata), tepi kain = fluks nol karena CLAMP_TO_EDGE
  float kE = 0.5 * (g + 1.0 - 0.9 * resist(vUv + ex));
  float kW = 0.5 * (g + 1.0 - 0.9 * resist(vUv - ex));
  float kN = 0.5 * (g + 1.0 - 0.9 * resist(vUv + ey));
  float kS = 0.5 * (g + 1.0 - 0.9 * resist(vUv - ey));
  vec4 lap = (uDw * (kE * (cE - c) + kW * (cW - c)) + uDp * (kN * (cN - c) + kS * (cS - c))) / (uDx * uDx);
  vec4 cn = c + uDt * lap;
  cn += uDt * uRate * (1.0 - r) * uBath * (1.0 - c);
  if (uClamp > 0.5) cn = clamp(cn, 0.0, 1.0);
  outColor = cn;
}`;

export class DyeStage extends Stage {
  static id = 'dye';
  static label = '4 Celup';
  static owner = 'C';
  static help = 'Pilih pewarna lalu celup. Pewarna masuk lewat retakan dan bagian tanpa malam, lalu merembes di serat (lebih jauh searah benang lusi).';

  params() {
    return [
      { key: 'dyeIndex', label: 'Pewarna (1 nila, 2 soga, 3 mengkudu, 4 kunyit)', min: 1, max: 4, step: 1, value: 1 },
      { key: 'duration', label: 'Lama celup (s, waktu simulasi)', min: 2, max: 120, step: 1, value: 30 },
      { key: 'Dwarp', label: 'Difusi arah lusi D_u (mm²/s)', min: 0, max: 0.2, step: 0.001, value: 0.02 },
      { key: 'Dweft', label: 'Difusi arah pakan D_v (mm²/s)', min: 0, max: 0.2, step: 0.001, value: 0.012 },
      { key: 'rate', label: 'Laju serap dari bak (1/s)', min: 0.05, max: 2, step: 0.05, value: 0.5 },
      { key: 'cfl', label: 'Faktor langkah waktu (× batas stabil)', min: 0.1, max: 1.2, step: 0.05, value: 0.9 },
      { key: 'iters', label: 'Iterasi per frame', min: 1, max: 100, step: 1, value: 20 },
    ];
  }

  constructor(gl, fabric) {
    super(gl, fabric);
    this.pass = createPass(gl, STEP_FS);
    this.bath = null; // { index, elapsed, duration }
    this.history = []; // urutan celupan, untuk preset/reproduksi
  }

  actions() {
    return [
      { label: 'Celup', run: () => this.startBath(this.p.dyeIndex - 1) },
      { label: 'Angkat dari bak', run: () => { this.bath = null; } },
      { label: 'Hapus pewarna', run: () => { this.fabric.clearTexture('dye'); this.history = []; } },
    ];
  }

  startBath(index, duration = this.p.duration) {
    this.bath = { index, elapsed: 0, duration };
    this.history.push({ dye: index + 1, duration });
  }

  /** Langkah waktu per iterasi (s) sesuai syarat stabil. */
  timeStep(p = this.p) {
    const dx = FABRIC_SIZE_MM / this.fabric.res;
    const dMax = Math.max(p.Dwarp + p.Dweft, 1e-9);
    return Math.min(p.cfl * dx * dx / (2 * dMax), 0.2 / p.rate);
  }

  /** Jalankan n iterasi solver. Dipakai aplikasi dan uji solver (opsi useWax/clamp/bath). */
  iterate(n, { dt = this.timeStep(), Dw = this.p.Dwarp, Dp = this.p.Dweft, rate = this.p.rate, bathIndex = -1, useWax = 1, clamp = 1 } = {}) {
    const f = this.fabric, gl = this.gl;
    const bath = [0, 0, 0, 0];
    if (bathIndex >= 0) bath[bathIndex] = 1;
    for (let i = 0; i < n; i++) {
      runPass(gl, this.pass, f.dye.write, {
        uDye: f.dye.read, uWax: f.wax.read, uCrack: f.crack.read,
        uTexel: 1 / f.res, uDx: FABRIC_SIZE_MM / f.res, uDt: dt, uDw: Dw, uDp: Dp,
        uRate: rate, uBath: bath, uUseWax: useWax, uClamp: clamp,
      });
      f.dye.swap();
    }
  }

  update() {
    if (!this.bath) return;
    const dt = this.timeStep();
    const n = Math.min(this.p.iters, Math.ceil((this.bath.duration - this.bath.elapsed) / dt));
    this.iterate(n, { dt, bathIndex: this.bath.index });
    this.bath.elapsed += n * dt;
    if (this.bath.elapsed >= this.bath.duration - 1e-6) this.bath = null;
  }

  /** Celup sampai selesai tanpa animasi (untuk motif contoh dan evaluasi). */
  runBathToEnd(index, duration = this.p.duration) {
    this.startBath(index, duration);
    while (this.bath) this.update();
  }

  info() {
    const dt = this.timeStep();
    const b = this.bath ? ` · di bak ${DYE_NAMES[this.bath.index]}: ${this.bath.elapsed.toFixed(1)}/${this.bath.duration}s` : '';
    return `Δt = ${dt.toFixed(3)} s per iterasi${b}`;
  }

  reset() { this.bath = null; this.history = []; }
}
