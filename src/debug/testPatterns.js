// INPUT PALSU untuk mengembangkan tiap tahap secara terpisah, sebelum tahap sebelumnya jadi.
// Contoh: C bisa menguji difusi dengan "malam uji" + "retak uji" tanpa menunggu A dan B.
// Ini alat bantu pengembangan, BUKAN metode di laporan.

import { createPass, runPass } from '../gl/gl.js';

const FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform int uPattern;      // 0 malam, 1 lipatan, 2 retak, 3 warna
uniform sampler2D uPrev;   // isi tekstur sebelumnya (dipertahankan untuk kanal lain)
uniform sampler2D uWax;
uniform float uSeed;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + uSeed) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}

void main() {
  vec4 prev = texture(uPrev, vUv);
  vec2 p = vUv;

  if (uPattern == 0) {
    // Motif uji: cincin konsentris + pita diagonal (mirip parang sederhana).
    float r = length(p - 0.5);
    float rings = smoothstep(0.012, 0.0, abs(fract(r * 14.0) - 0.5) - 0.18);
    float band = smoothstep(0.01, 0.0, abs(fract((p.x + p.y) * 6.0) - 0.5) - 0.12);
    float mask = max(rings * step(r, 0.33), band * step(0.38, r));
    float H = 0.35 * mask;                 // mm
    float P = mix(0.3, 1.0, p.x);          // makin ke kanan makin meresap
    outColor = vec4(H, H > 0.0 ? P : 0.0, prev.b, prev.a);
  } else if (uPattern == 1) {
    // Lipatan uji: beberapa garis lipat lurus dengan arah acak.
    float K = 0.0, ang = 0.0;
    for (int i = 0; i < 7; i++) {
      float fi = float(i);
      vec2 c = vec2(hash(vec2(fi, 1.0)), hash(vec2(fi, 2.0)));
      float a = hash(vec2(fi, 3.0)) * 3.14159;
      vec2 d = vec2(cos(a), sin(a));
      vec2 n = vec2(-d.y, d.x);
      float dist = abs(dot(p - c, n));
      float k = 0.25 * exp(-dist * dist / 0.00004);  // 1/mm
      if (k > K) { K = k; ang = a; }
    }
    outColor = vec4(K, ang, K * cos(2.0 * ang), K * sin(2.0 * ang));
  } else if (uPattern == 2) {
    // Retak uji: garis noise tipis hanya di area bermalam.
    float H = texture(uWax, p).r;
    float n = noise(p * 40.0) + 0.5 * noise(p * 90.0);
    float line = smoothstep(0.03, 0.0, abs(n - 0.75));
    outColor = vec4(H > 0.01 ? line : 0.0, prev.g, prev.b, prev.a);
  } else {
    // Warna uji: pewarna 1 di luar malam, pewarna 2 bercak.
    float H = texture(uWax, p).r;
    float c1 = H > 0.01 ? 0.0 : 1.0;
    float c2 = smoothstep(0.55, 0.7, noise(p * 6.0)) * c1;
    outColor = vec4(c1, c2, 0.0, 0.0);
  }
}`;

export class TestPatterns {
  constructor(gl, fabric) {
    this.gl = gl;
    this.fabric = fabric;
    this.pass = createPass(gl, FS);
    this.seed = 0;
  }

  /** @param {'wax'|'fold'|'crack'|'dye'} which */
  fill(which) {
    const pattern = { wax: 0, fold: 1, crack: 2, dye: 3 }[which];
    const pp = this.fabric[which];
    this.seed += 1.37;
    runPass(this.gl, this.pass, pp.write, {
      uPattern: pattern,
      uPrev: pp.read,
      uWax: this.fabric.wax.read,
      uSeed: this.seed,
    });
    pp.swap();
  }
}
