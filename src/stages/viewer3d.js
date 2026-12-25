// TAHAP 6: TAMPILAN KAIN 3D.
// Membaca: fabric.color, fabric.wax, fabric.crack
//
// Kain jadi digantung (baris atas dipin) dan disimulasikan dengan mass-spring yang sama
// (src/sim/clothSim.js) plus angin lembut. Shading ada di src/render/clothRenderer.js:
// Lambert + sheen untuk kain, specular GGX untuk lapisan malam sebelum nglorod.
// Seret untuk memutar kamera, scroll untuk zoom.

import { Stage } from './Stage.js';
import { ClothSim } from '../sim/clothSim.js';
import { ClothRenderer } from '../render/clothRenderer.js';
import { OrbitCamera } from '../math/mat4.js';
import { FABRIC_SIZE_MM } from '../fabric.js';

const N = 56;

export class Viewer3DStage extends Stage {
  static id = 'viewer3d';
  static label = '6 Kain 3D';
  static owner = 'D';
  static help = 'Kain jadi digantung dan tertiup angin. Seret untuk memutar, scroll untuk zoom.';

  params() {
    return [
      { key: 'roughness', label: 'Kekasaran malam (GGX α)', min: 0.05, max: 1, step: 0.01, value: 0.25 },
      { key: 'sheen', label: 'Sheen kain', min: 0, max: 1, step: 0.01, value: 0.3 },
      { key: 'wind', label: 'Angin', min: 0, max: 3000, step: 50, value: 900 },
      { key: 'showWax', label: 'Tampilkan malam (0/1)', min: 0, max: 1, step: 1, value: 1 },
    ];
  }

  constructor(gl, fabric) {
    super(gl, fabric);
    this.sim = new ClothSim(N, FABRIC_SIZE_MM, 'hanging');
    this.renderer = new ClothRenderer(gl, this.sim);
    this.camera = new OrbitCamera({ yaw: 0.35, pitch: 0.12, dist: 500, target: [0, 190, 0] });
    this.#pinTop();
    this.time = 0;
    this.drag = null;
  }

  #pinTop() {
    for (let i = 0; i < N; i++) {
      this.sim.pinned[i] = 1;
      this.sim.target.set(this.sim.rest.subarray(3 * i, 3 * i + 3), 3 * i);
    }
  }

  update(dt) {
    this.time += dt;
    const t = this.time, w = this.p.wind;
    const gust = w * (0.6 + 0.4 * Math.sin(t * 0.9) * Math.sin(t * 2.3 + 1.0));
    this.sim.step(dt, {
      k: 2.5e5, kShear: 1.2e5, kBend: 2e4, damping: 1.5, gravity: 9810, substeps: 16, friction: 0,
      maxStretch: 0.03, provotIters: 3, integrator: 'symplectic', springDamping: 0.03,
      wind: [0.25 * gust, 0, gust],
    });
    if (!this.sim.isFinite()) { this.sim.reset(); this.#pinTop(); }
  }

  render() {
    const f = this.fabric;
    const cam = this.camera.matrices(1);
    this.renderer.draw(cam, { color: f.texture('color'), wax: f.texture('wax'), crack: f.texture('crack') }, {
      roughness: this.p.roughness, sheen: this.p.sheen, showWax: this.p.showWax, lightDir: [0.5, 0.8, 0.9],
    });
    return true;
  }

  onPointerDown(uv) { this.drag = { uv, yaw: this.camera.yaw, pitch: this.camera.pitch }; }
  onPointerMove(uv) {
    if (!this.drag) return;
    this.camera.yaw = this.drag.yaw - (uv[0] - this.drag.uv[0]) * 4;
    this.camera.pitch = Math.max(-1.2, Math.min(1.4, this.drag.pitch + (uv[1] - this.drag.uv[1]) * 3));
  }
  onPointerUp() { this.drag = null; }
  onWheel(dy) { this.camera.dist = Math.max(200, Math.min(2000, this.camera.dist * Math.exp(dy * 0.001))); }

  reset() { this.sim.reset(); this.#pinTop(); this.time = 0; }
}
