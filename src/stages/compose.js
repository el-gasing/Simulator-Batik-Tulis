// TAHAP 5: CELUPAN BERULANG, NGLOROD, DAN WARNA AKHIR.
// Membaca: fabric.dye     Menulis: fabric.color (RGB linear)
//
// Warna kain dihitung secara subtraktif per kanal RGB (Beer-Lambert):
//     R_lambda = R_kain,lambda * exp( - s * sum_i sigma_i,lambda * c_i )
// sigma_i = koefisien serap pewarna i (ditentukan manual agar mirip pewarna alam batik),
// s = kepekatan. Nglorod melepas malam (H = 0, P = 0); retakan tetap terlihat karena
// pewarna sudah masuk ke serat di jalur retak.
// Urutan klasik: malam 1 -> celup muda -> malam 2 -> celup tua -> nglorod.

import { Stage } from './Stage.js';
import { createPass, runPass } from '../gl/gl.js';

// Koefisien serap per kanal (R, G, B) untuk empat pewarna.
export const SIGMA = [
  [2.2, 1.3, 0.35],   // nila
  [0.45, 1.05, 1.9],  // soga
  [0.2, 1.8, 1.4],    // mengkudu
  [0.05, 0.3, 1.6],   // kunyit
];
const CLOTH = [0.92, 0.88, 0.80]; // kain mori putih gading (linear)

const FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uDye;
uniform vec3 uCloth;
uniform vec3 uS0, uS1, uS2, uS3;
uniform float uStrength;
void main() {
  vec4 c = texture(uDye, vUv);
  vec3 tau = uS0 * c.r + uS1 * c.g + uS2 * c.b + uS3 * c.a;
  outColor = vec4(uCloth * exp(-uStrength * tau), 1.0);
}`;

const LOROD_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uWax;
void main() { vec4 w = texture(uWax, vUv); outColor = vec4(0.0, 0.0, w.b, w.a); }`;

export class ComposeStage extends Stage {
  static id = 'compose';
  static label = '5 Nglorod';
  static owner = 'C';
  static help = 'Lepas malam (nglorod) untuk melihat hasil akhir. Untuk celupan berulang: kembali ke Canting, tutup bagian yang ingin dipertahankan, lalu celup warna lain.';

  params() {
    return [{ key: 'strength', label: 'Kepekatan warna', min: 0, max: 4, step: 0.05, value: 1.6 }];
  }

  constructor(gl, fabric) {
    super(gl, fabric);
    this.pass = createPass(gl, FS);
    this.lorodPass = createPass(gl, LOROD_FS);
  }

  actions() {
    return [{ label: 'Nglorod (lepas malam)', run: () => this.lorod() }];
  }

  lorod() {
    const w = this.fabric.wax;
    runPass(this.gl, this.lorodPass, w.write, { uWax: w.read });
    w.swap();
  }

  /** Dipanggil tiap frame oleh main.js, apa pun tahap yang aktif. */
  compose() {
    runPass(this.gl, this.pass, this.fabric.color, {
      uDye: this.fabric.dye.read, uCloth: CLOTH,
      uS0: SIGMA[0], uS1: SIGMA[1], uS2: SIGMA[2], uS3: SIGMA[3], uStrength: this.p.strength,
    });
  }
}
