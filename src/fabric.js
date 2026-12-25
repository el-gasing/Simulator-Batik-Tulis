// KONTRAK TEKSTUR: satu-satunya cara tahap-tahap bertukar data.
// Semua tekstur memetakan kain dalam ruang UV [0,1]^2, format RGBA16F (dye, fold: RGBA32F).
// Jangan ubah arti kanal tanpa sepakat dengan seluruh tim.
//
// | Tekstur | R                         | G                          | B / A        | Ditulis oleh       | Dibaca oleh            |
// |---------|---------------------------|----------------------------|--------------|--------------------|------------------------|
// | wax     | H tebal malam (mm)        | P daya resap (0..1)        | -            | canting (A)        | crack, dye, render     |
// | fold    | K kelengkungan maks (1/mm)| arah lipatan a (radian)    | K cos2a, K sin2a | cloth (B)          | crack                  |
// | crack   | C retak (0..1)            | -                          | -            | crack (B)          | dye                    |
// | dye     | c1 pewarna 1              | c2 pewarna 2               | c3, c4       | dye (C)            | compose, render        |
// | color   | warna akhir kain (RGB lin)| -                          | A = 1        | compose (C)        | viewer3d (D), tampilan |
//
// Satuan: 1 satuan UV = FABRIC_SIZE_MM milimeter kain.

import { PingPong, createTexture } from './gl/gl.js';

export const FABRIC_SIZE_MM = 300;

export class Fabric {
  constructor(gl, resolution = 1024) {
    this.gl = gl;
    this.res = resolution;
    this.mmPerTexel = FABRIC_SIZE_MM / resolution;
    this.wax = new PingPong(gl, resolution, resolution);
    this.fold = new PingPong(gl, resolution, resolution, { float32: true }); // turunan K antar texel terlalu kecil untuk half float
    this.crack = new PingPong(gl, resolution, resolution);
    this.dye = new PingPong(gl, resolution, resolution, { float32: true }); // solver difusi butuh presisi penuh
    this.color = createTexture(gl, resolution, resolution);
    this.clear();
  }

  /** Daftar tekstur yang bisa ditampilkan di panel "Tampilan". */
  views() {
    return [
      { id: 'composite', label: 'Komposit (pratinjau kain)' },
      { id: 'wax.r', label: 'wax.R: tebal malam H' },
      { id: 'wax.g', label: 'wax.G: daya resap P' },
      { id: 'fold.r', label: 'fold.R: kelengkungan K' },
      { id: 'fold.g', label: 'fold.G: arah lipatan' },
      { id: 'crack.r', label: 'crack.R: retak C' },
      { id: 'dye.r', label: 'dye.R: pewarna 1' },
      { id: 'dye.g', label: 'dye.G: pewarna 2' },
      { id: 'color', label: 'color: warna akhir' },
    ];
  }

  texture(name) {
    const t = this[name];
    return t instanceof PingPong ? t.read : t;
  }

  clear() {
    const gl = this.gl;
    for (const pp of [this.wax, this.fold, this.crack, this.dye]) {
      for (const t of [pp.a, pp.b]) this.#fill(t, [0, 0, 0, 0]);
    }
    this.#fill(this.color, [1, 1, 1, 1]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Kosongkan satu tekstur (kedua buffer ping-pong). */
  clearTexture(name) {
    const t = this[name];
    if (t instanceof PingPong) { this.#fill(t.a, [0, 0, 0, 0]); this.#fill(t.b, [0, 0, 0, 0]); }
    else this.#fill(t, name === 'color' ? [1, 1, 1, 1] : [0, 0, 0, 0]);
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
  }

  #fill(t, rgba) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.viewport(0, 0, t.w, t.h);
    gl.clearColor(...rgba);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
}
