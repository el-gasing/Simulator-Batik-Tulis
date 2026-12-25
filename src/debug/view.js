// Menampilkan tekstur kain ke kanvas. Alat bantu (non-inti).
// "Komposit" adalah pratinjau kasar agar tim bisa melihat semua lapisan sekaligus;
// warna akhir yang sebenarnya adalah tekstur "color" dari tahap compose (C).

import { createPass, runPass } from '../gl/gl.js';

const FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform sampler2D uWax;
uniform sampler2D uCrack;
uniform sampler2D uDye;
uniform sampler2D uColor;
uniform int uMode;      // 0 komposit, 1 satu kanal (skalar), 2 sudut (hue), 3 RGB apa adanya
uniform int uChannel;   // 0 R, 1 G, 2 B, 3 A
uniform float uScale;   // nilai yang dipetakan ke putih

vec3 hue(float h) { return clamp(abs(mod(h * 6.0 + vec3(0, 4, 2), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
vec3 heat(float x) { x = clamp(x, 0.0, 1.0); return vec3(smoothstep(0.0, 0.6, x), smoothstep(0.3, 0.9, x), smoothstep(0.7, 1.0, x) + 0.25 * (1.0 - x) * x); }
vec3 toSRGB(vec3 c) { return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)); }

void main() {
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y); // UV kain: v ke bawah, sama dengan koordinat pointer
  if (uMode == 0) {
    // Warna kain dari tahap compose, ditambah lapisan malam (kekuningan) dan retak di malam.
    vec3 col = texture(uColor, uv).rgb;
    float H = texture(uWax, uv).r;
    float cover = clamp(H / 0.08, 0.0, 1.0);
    col = mix(col, col * vec3(0.92, 0.78, 0.48), cover * 0.75);
    col *= 1.0 - 0.55 * texture(uCrack, uv).r * cover;
    outColor = vec4(toSRGB(col), 1.0);
  } else if (uMode == 1) {
    float v = texture(uTex, uv)[uChannel] / uScale;
    outColor = vec4(heat(v), 1.0);
  } else if (uMode == 2) {
    vec4 t = texture(uTex, uv);
    float strength = clamp(t.r / uScale, 0.0, 1.0);
    outColor = vec4(hue(t.g / 3.14159265) * strength, 1.0);
  } else {
    outColor = vec4(toSRGB(texture(uTex, uv).rgb), 1.0);
  }
}`;

// Skala default tiap tampilan (nilai yang jadi putih).
const VIEWS = {
  'wax.r': { tex: 'wax', mode: 1, ch: 0, scale: 0.5 },
  'wax.g': { tex: 'wax', mode: 1, ch: 1, scale: 1 },
  'fold.r': { tex: 'fold', mode: 1, ch: 0, scale: 0.3 },
  'fold.g': { tex: 'fold', mode: 2, ch: 1, scale: 0.3 },
  'crack.r': { tex: 'crack', mode: 1, ch: 0, scale: 1 },
  'dye.r': { tex: 'dye', mode: 1, ch: 0, scale: 1 },
  'dye.g': { tex: 'dye', mode: 1, ch: 1, scale: 1 },
  'color': { tex: 'color', mode: 3, ch: 0, scale: 1 },
};

export class TextureView {
  constructor(gl, fabric) {
    this.gl = gl;
    this.fabric = fabric;
    this.pass = createPass(gl, FS);
  }

  draw(viewId) {
    const f = this.fabric;
    const v = VIEWS[viewId] || { tex: 'wax', mode: 0, ch: 0, scale: 1 };
    runPass(this.gl, this.pass, null, {
      uTex: f.texture(v.tex),
      uWax: f.texture('wax'),
      uCrack: f.texture('crack'),
      uDye: f.texture('dye'),
      uColor: f.texture('color'),
      uMode: v.mode,
      uChannel: v.ch,
      uScale: v.scale,
    });
  }
}
