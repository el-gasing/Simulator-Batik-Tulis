// TAHAP 2: REMASAN KAIN.
// Menulis: fabric.fold  (R = kelengkungan maksimum K dalam 1/mm, G = arah lipatan dalam radian,
//                       BA = K cos 2a, K sin 2a)
//
// Kain di atas meja disimulasikan dengan mass-spring (src/sim/clothSim.js). Pengguna meremas
// dengan menyeret titik kain, atau dengan aksi "Remas" yang mendorong tepi kain ke dalam
// sepanjang sumbu acak sehingga kain menekuk membentuk lipatan. Kelengkungan utama
// maksimum tiap vertex sepanjang waktu dirasterisasi ke ruang UV (src/render/foldRaster.js).

import { Stage } from './Stage.js';
import { ClothSim } from '../sim/clothSim.js';
import { ClothRenderer } from '../render/clothRenderer.js';
import { FoldRaster } from '../render/foldRaster.js';
import { OrbitCamera, transform4 } from '../math/mat4.js';
import { FABRIC_SIZE_MM } from '../fabric.js';

export const CLOTH_N = 56;

/**
 * Parameter simulasi dari slider. Saat diremas, kain ada di tangan (di udara): tanpa gravitasi
 * dan tanpa meja. Di luar itu kain terletak di meja.
 */
export function simParams(p, inHands = false) {
  return {
    k: p.k, kShear: 0.5 * p.k, kBend: p.bend,
    damping: 4, gravity: inHands ? 0 : 9810, floor: !inHands, substeps: p.substeps, friction: 0.05,
    maxStretch: 0.08, provotIters: 2, integrator: 'symplectic', springDamping: 0.1,
  };
}

/** Pembangkit acak yang bisa diulang (mulberry32) untuk eksperimen. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class ClothStage extends Stage {
  static id = 'cloth';
  static label = '2 Remas';
  static owner = 'B';
  static help = 'Seret titik kain untuk mengangkat dan meremasnya, atau tekan "Remas". Lipatan tajam dicatat sebagai kelengkungan K. Ulangi dari arah lain untuk retakan bersilang.';

  params() {
    return [
      { key: 'k', label: 'Kekakuan pegas k/m (1/s²)', min: 2e4, max: 4e5, step: 1e4, value: 1.5e5 },
      { key: 'bend', label: 'Kekakuan tekuk k_b (1/s²)', min: 5000, max: 150000, step: 5000, value: 60000 },
      { key: 'substeps', label: 'Substep per frame', min: 8, max: 40, step: 1, value: 16 },
      { key: 'squeeze', label: 'Kekuatan remas', min: 0.1, max: 0.7, step: 0.01, value: 0.45 },
    ];
  }

  constructor(gl, fabric) {
    super(gl, fabric);
    this.sim = new ClothSim(CLOTH_N, FABRIC_SIZE_MM, 'flat');
    this.renderer = new ClothRenderer(gl, this.sim);
    this.raster = new FoldRaster(gl, fabric, this.sim);
    this.camera = new OrbitCamera({ yaw: 0, pitch: 1.0, dist: 470, target: [0, 0, 15] });
    this.grab = null;
    this.squeezeAnim = null;
    this.queue = 0;
    this.random = Math.random;
    this.dirty = false; // jangan timpa "lipatan uji" sebelum kain disentuh
  }

  actions() {
    return [
      { label: 'Remas', run: () => this.startSqueeze() },
      { label: 'Remas 3× acak', run: () => { this.queue += 3; } },
      { label: 'Ratakan kain', run: () => this.flatten() },
      { label: 'Hapus catatan lipatan', run: () => { this.sim.clearCurvature(); this.dirty = true; } },
    ];
  }

  info() {
    let kmax = 0;
    for (const k of this.sim.vertK) if (k > kmax) kmax = k;
    const s = this.squeezeAnim ? ' · meremas…' : (this.queue ? ` · antre ${this.queue}` : '');
    return `K maks ${kmax.toFixed(3)} /mm (jari-jari ${kmax > 0 ? (1 / kmax).toFixed(1) : '∞'} mm)${s}`;
  }

  flatten() {
    this.sim.reset();
    this.sim.recordCurvature = true;
    this.sim.noRecord.fill(0);
    this.squeezeAnim = null;
    this.grab = null;
  }

  /**
   * Remas: tepi kain didorong ke tengah sepanjang sumbu acak (kuat) dan tegak lurusnya
   * (lemah), ditahan sebentar, lalu dilepas. Gangguan acak kecil memilih arah tekukan.
   */
  startSqueeze(seedRandom = this.random) {
    const sim = this.sim, n = sim.n;
    const angle = seedRandom() * Math.PI;
    const center = [(seedRandom() - 0.5) * 60, (seedRandom() - 0.5) * 60];
    const boundary = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      if (i === 0 || j === 0 || i === n - 1 || j === n - 1) boundary.push(j * n + i);
    }
    sim.reset(); // mulai dari kain rata
    const start = boundary.map((k) => [sim.pos[3 * k], sim.pos[3 * k + 2]]);
    for (const k of boundary) sim.pinned[k] = 1;
    // lipatan di dekat tangan (3 baris dari tepi) adalah artefak pegangan, tidak dicatat
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) sim.noRecord[j * n + i] = Math.min(i, j, n - 1 - i, n - 1 - j) < 3 ? 1 : 0;
    sim.perturbSmooth(3, seedRandom);
    this.squeezeAnim = { t: 0, angle, center, boundary, start, amount: this.p.squeeze };
  }

  #animateSqueeze(dt) {
    const a = this.squeezeAnim, sim = this.sim;
    a.t += dt;
    const Tin = 1.4, Thold = 0.5, Tout = 1.0;
    const ease = (x) => x * x * (3 - 2 * x);
    let alpha;
    sim.recordCurvature = a.t < Tin + Thold;   // retak terjadi saat ditekan, bukan saat dibuka
    if (a.t < Tin) alpha = ease(a.t / Tin);
    else if (a.t < Tin + Thold) alpha = 1;
    else if (a.t < Tin + Thold + Tout) alpha = 1 - ease((a.t - Tin - Thold) / Tout);
    else alpha = 0;
    const ax = [Math.cos(a.angle), Math.sin(a.angle)], bx = [-ax[1], ax[0]];
    a.boundary.forEach((k, idx) => {
      const [x0, z0] = a.start[idx];
      const rx = x0 - a.center[0], rz = z0 - a.center[1];
      const s = rx * ax[0] + rz * ax[1], t = rx * bx[0] + rz * bx[1];
      const s2 = s * (1 - a.amount * alpha), t2 = t * (1 - 0.3 * a.amount * alpha);
      sim.target[3 * k] = a.center[0] + s2 * ax[0] + t2 * bx[0];
      sim.target[3 * k + 1] = 0;
      sim.target[3 * k + 2] = a.center[1] + s2 * ax[1] + t2 * bx[1];
    });
    if (a.t >= Tin + Thold + Tout) {
      this.squeezeAnim = null;
      this.flatten(); // kain dibuka dan diratakan lagi di meja
    }
  }

  /** Satu langkah simulasi (dipakai juga oleh eksperimen evaluasi). */
  simulate(dt) {
    if (!this.squeezeAnim && this.queue > 0 && !this.grab) { this.queue--; this.startSqueeze(); }
    if (this.squeezeAnim) this.#animateSqueeze(dt);
    this.sim.step(dt, simParams(this.p, !!this.squeezeAnim));
    if (!this.sim.isFinite()) { this.sim.reset(); this.squeezeAnim = null; throw new Error('Simulasi kain meledak: turunkan kekakuan atau naikkan substep.'); }
    this.dirty = true;
  }

  update(dt) {
    this.simulate(dt);
  }

  writeFold() {
    if (!this.dirty) return;
    this.raster.write();
    this.dirty = false;
  }

  render() {
    this.writeFold();
    const f = this.fabric;
    this.cam = this.camera.matrices(1);
    this.renderer.draw(this.cam, { color: f.texture('color'), wax: f.texture('wax'), crack: f.texture('crack') }, { roughness: 0.2, sheen: 0.25 });
    return true;
  }

  onLeave() { this.writeFold(); }

  // ---- Seret titik kain ----
  #toNDC(uv) { return [uv[0] * 2 - 1, 1 - uv[1] * 2]; }

  onPointerDown(uv) {
    if (!this.cam) return;
    const [nx, ny] = this.#toNDC(uv);
    const sim = this.sim, N = sim.n * sim.n;
    let best = -1, bestD = 0.06, bestZ = 0;
    for (let k = 0; k < N; k++) {
      const c = transform4(this.cam.viewProj, [sim.pos[3 * k], sim.pos[3 * k + 1], sim.pos[3 * k + 2]]);
      const d = Math.hypot(c[0] / c[3] - nx, c[1] / c[3] - ny);
      if (d < bestD) { bestD = d; best = k; bestZ = c[2] / c[3]; }
    }
    if (best < 0) return;
    this.grab = { k: best, z: bestZ, wasPinned: sim.pinned[best] };
    sim.pinned[best] = 1;
    sim.target.set(sim.pos.subarray(3 * best, 3 * best + 3), 3 * best);
  }

  onPointerMove(uv) {
    if (!this.grab) return;
    const [nx, ny] = this.#toNDC(uv);
    const w = transform4(this.cam.invViewProj, [nx, ny, this.grab.z]);
    const k = this.grab.k;
    this.sim.target[3 * k] = w[0] / w[3];
    this.sim.target[3 * k + 1] = Math.max(0, w[1] / w[3]);
    this.sim.target[3 * k + 2] = w[2] / w[3];
  }

  onPointerUp() {
    if (!this.grab) return;
    this.sim.pinned[this.grab.k] = this.grab.wasPinned;
    this.grab = null;
  }

  reset() {
    this.flatten();
    this.sim.clearCurvature();
    this.dirty = true;
  }
}
