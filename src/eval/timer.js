// Pengukuran performa untuk bagian Results di laporan.
// GPU bekerja asinkron, jadi waktu per tahap hanya akurat jika "sync" aktif
// (sinkron setelah tiap tahap). Mode sync membuat FPS turun; matikan saat demo.

export class Timer {
  constructor(gl) {
    this.gl = gl;
    this.sync = false;
    this.stageMs = {};       // rata-rata bergerak per tahap
    this.frameTimes = [];
  }

  /** Ukur fn() dan simpan rata-rata bergerak dengan label tertentu. */
  // gl.finish() tidak menunggu GPU di Chrome; readPixels satu piksel memaksa sinkron.
  #sync() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.px || (this.px = new Uint8Array(4)));
  }

  measure(label, fn) {
    if (!this.sync) return fn();
    this.#sync();
    const t0 = performance.now();
    const out = fn();
    this.#sync();
    const ms = performance.now() - t0;
    const prev = this.stageMs[label];
    this.stageMs[label] = prev === undefined ? ms : prev * 0.9 + ms * 0.1;
    return out;
  }

  frame(now) {
    this.frameTimes.push(now);
    while (this.frameTimes.length && now - this.frameTimes[0] > 1000) this.frameTimes.shift();
  }

  get fps() { return this.frameTimes.length; }

  summary() {
    if (!this.sync) return '';
    return Object.entries(this.stageMs).map(([k, v]) => `${k}: ${v.toFixed(2)} ms`).join('\n');
  }
}
