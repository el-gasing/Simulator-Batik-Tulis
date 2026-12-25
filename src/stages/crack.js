// TAHAP 3: RETAK DARI REGANGAN LENTUR (kontribusi utama).
// Membaca: fabric.wax (H), fabric.fold (K, arah)
// Menulis: fabric.crack (R = C, 0..1)
//
// 1. Regangan permukaan lapisan malam setebal h yang dilengkungkan kappa (teori pelat tipis):
//        eps = kappa h / 2,   retak jika eps > eps_c(phi) = eps_c0 (1 - 0.7 phi)
//    phi = kadar parafin: makin banyak parafin, malam makin getas.
//    Medan lipatan dibelokkan sedikit dengan noise (domain warp) agar retakan tidak lurus sempurna.
// 2. Non-maximum suppression tegak lurus arah lipatan: hanya puncak lipatan yang tersisa (garis tipis).
//    Tebal malam dirata-ratakan ~1.2 mm (malam melentur sebagai satu lapisan).
// 3. Histeresis seperti Canny: retak dimulai di puncak dengan eps > eps_c dan merambat sepanjang
//    puncak selama eps > low * eps_c. Ini meniru retakan yang menjalar melewati batas ambang.
// 4. Lebar retak ∝ (eps/eps_c - 1). Retak cabang (jaringan Voronoi halus) muncul di pita
//    regangan tinggi di sekitar retak utama. Retak berhenti di tepi malam.
//
// Mode baseline (untuk evaluasi): jaringan retak dari titik awal acak (sel Voronoi),
// tidak bergantung pada lipatan, terinspirasi Wyvill dkk. (NPAR 2004). Bukan reimplementasi
// lengkap metode mereka; ini pembanding "retak acak" dengan malam dan tampilan yang sama.

import { Stage } from './Stage.js';
import { createPass, runPass, createTexture, PingPong } from '../gl/gl.js';
import { NOISE_GLSL } from '../glsl/noise.js';
import { FABRIC_SIZE_MM } from '../fabric.js';

const HEAD = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform float uTexel;
uniform float uSize;
${NOISE_GLSL}
vec2 warpUV(vec2 uv, float ampMM) {
  vec2 q = uv * uSize / 8.0;
  return uv + (vec2(fbm(q), fbm(q + 31.7)) - 0.5) * 2.0 * ampMM / uSize;
}
`;

const STRAIN_FS = HEAD + `
uniform sampler2D uWax;
uniform sampler2D uFold;
uniform float uEpsC;
uniform float uWarpMM;
void main() {
  vec4 fo = texture(uFold, warpUV(vUv, uWarpMM));
  // Lapisan malam melentur sebagai satu pelat: pakai tebal rata-rata dalam radius ~1.2 mm,
  // agar alur goresan canting tidak terbaca sebagai puncak regangan.
  float r = 1.2 / uSize;
  float H = texture(uWax, vUv).r * 0.2;
  for (int k = 0; k < 8; k++) {
    float a = float(k) * 0.785398;
    H += texture(uWax, vUv + vec2(cos(a), sin(a)) * r).r * 0.1;
  }
  float eps = fo.r * H * 0.5;
  // Sudut dibaca dari bentuk sudut ganda: menginterpolasi sudutnya langsung salah di sekitar 0/pi.
  outColor = vec4(eps / uEpsC, 0.5 * atan(fo.a, fo.b), fo.r, H);
}`;

const NMS_FS = HEAD + `
uniform sampler2D uS;
uniform float uLow;
void main() {
  // Puncak kelengkungan K (kanal B) tegak lurus arah lipatan; ambang memakai rasio regangan (R).
  vec4 s = texture(uS, vUv);
  float k0 = s.b;
  // Parabola lewat tiga sampel berjarak 1 mm; puncaknya harus jatuh di dalam texel ini.
  float stepUV = 1.0 / uSize;
  vec2 n = vec2(-sin(s.g), cos(s.g)) * stepUV;
  float kp = texture(uS, vUv + n).b, km = texture(uS, vUv - n).b;
  float curv = kp - 2.0 * k0 + km;
  float t = curv < 0.0 ? 0.5 * (km - kp) / curv * stepUV / uTexel : 1e9;   // jarak ke puncak (texel)
  bool crest = k0 > 0.0 && abs(t) <= 0.71;
  float strong = (crest && s.r >= 1.0) ? 1.0 : 0.0;
  float weak = (crest && s.r >= uLow) ? 1.0 : 0.0;
  outColor = vec4(strong, weak, s.r, s.g);
}`;

const HYST_FS = HEAD + `
uniform sampler2D uNms;
uniform sampler2D uPrev;
void main() {
  float c = texture(uPrev, vUv).r;
  if (c < 0.5 && texture(uNms, vUv).g > 0.5) {
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      if (texture(uPrev, vUv + vec2(float(i), float(j)) * uTexel).r > 0.5) c = 1.0;
    }
  }
  outColor = vec4(c, 0.0, 0.0, 0.0);
}`;

const FINAL_FS = HEAD + `
uniform sampler2D uWax;
uniform sampler2D uS;
uniform sampler2D uNms;
uniform sampler2D uHyst;
uniform int uMode;
uniform float uBranch;
uniform float uBranchCell;
uniform float uBaseCell;
uniform float uWidth;
float lineMM(float distMM, float halfMM) {
  float aa = 0.6 * uSize * uTexel;  // ~0.6 texel
  return smoothstep(halfMM + aa, halfMM - aa * 0.5, distMM);
}
void main() {
  float H = texture(uWax, vUv).r;
  float waxMask = smoothstep(0.02, 0.05, H);
  if (waxMask <= 0.0) { outColor = vec4(0.0); return; }
  float c = 0.0;
  if (uMode == 0) {
    // Retak utama: tebalkan garis histeresis sesuai kelebihan regangan.
    for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
      vec2 o = vec2(float(i), float(j));
      vec2 q = vUv + o * uTexel;
      if (texture(uHyst, q).r > 0.5) {
        float r = texture(uNms, q).b;
        float hw = uWidth * (0.35 + 0.45 * clamp(r - 1.0, 0.0, 2.0));
        c = max(c, smoothstep(hw + 0.8, hw - 0.2, length(o)));
      }
    }
    // Retak cabang: jaringan halus di pita regangan tinggi sekitar lipatan.
    float env = texture(uS, vUv).r;
    for (int k = 0; k < 8; k++) {
      float a = float(k) * 0.785398;
      env = max(env, texture(uS, vUv + vec2(cos(a), sin(a)) * (2.5 / uSize)).r);
    }
    float vb = voronoiBorder(warpUV(vUv, 0.6) * uSize / uBranchCell) * uBranchCell;
    float keep = step(0.45, hash1(floor(warpUV(vUv, 0.6) * uSize / uBranchCell)));
    c = max(c, 0.8 * uBranch * keep * lineMM(vb, 0.06) * smoothstep(0.55, 1.3, env));
  } else {
    // Baseline acak: jaringan sel Voronoi dengan titik acak, tidak peduli lipatan.
    float vb = voronoiBorder(warpUV(vUv, 0.8) * uSize / uBaseCell) * uBaseCell;
    c = lineMM(vb, 0.08);
  }
  outColor = vec4(c * waxMask, 0.0, 0.0, 0.0);
}`;

export class CrackStage extends Stage {
  static id = 'crack';
  static label = '3 Retak';
  static owner = 'B';
  static help = 'Retakan dihitung dari tebal malam dan lipatan kain. Mode 1 = baseline retak acak untuk perbandingan.';

  params() {
    return [
      { key: 'paraffin', label: 'Kadar parafin φ', min: 0, max: 1, step: 0.01, value: 0.4 },
      { key: 'epsC', label: 'Regangan kritis dasar ε_c0', min: 0.002, max: 0.06, step: 0.001, value: 0.015 },
      { key: 'low', label: 'Ambang rambat (× ε_c)', min: 0.2, max: 1, step: 0.01, value: 0.5 },
      { key: 'width', label: 'Lebar retak (texel)', min: 0.5, max: 4, step: 0.1, value: 1.4 },
      { key: 'warp', label: 'Kelokan retak (mm)', min: 0, max: 3, step: 0.05, value: 0.8 },
      { key: 'branch', label: 'Retak cabang', min: 0, max: 1, step: 0.01, value: 0.35 },
      { key: 'branchCell', label: 'Ukuran sel cabang (mm)', min: 1, max: 15, step: 0.5, value: 4 },
      { key: 'mode', label: 'Mode (0 lipatan, 1 baseline acak)', min: 0, max: 1, step: 1, value: 0 },
      { key: 'baseCell', label: 'Ukuran sel baseline (mm)', min: 2, max: 40, step: 0.5, value: 9 },
      { key: 'seed', label: 'Seed noise', min: 0, max: 50, step: 1, value: 1 },
    ];
  }

  constructor(gl, fabric) {
    super(gl, fabric);
    const res = fabric.res;
    this.strain = createTexture(gl, res, res, { float32: true });
    this.nms = createTexture(gl, res, res);
    this.hyst = new PingPong(gl, res, res);
    this.pStrain = createPass(gl, STRAIN_FS);
    this.pNms = createPass(gl, NMS_FS);
    this.pHyst = createPass(gl, HYST_FS);
    this.pFinal = createPass(gl, FINAL_FS);
    this.propagation = 48; // iterasi histeresis = jangkauan rambat (texel)
  }

  actions() {
    return [
      { label: 'Hapus retak', run: () => this.fabric.clearTexture('crack') },
    ];
  }

  epsCritical() { return this.p.epsC * (1 - 0.7 * this.p.paraffin); }

  /** Hitung ulang peta retak. Dipakai tiap frame saat tab aktif, dan oleh evaluasi. */
  compute(overrides = {}) {
    const gl = this.gl, f = this.fabric, p = { ...this.p, ...overrides };
    const common = { uTexel: 1 / f.res, uSize: FABRIC_SIZE_MM, uSeed: p.seed };
    const epsC = p.epsC * (1 - 0.7 * p.paraffin);
    runPass(gl, this.pStrain, this.strain, { ...common, uWax: f.wax.read, uFold: f.fold.read, uEpsC: epsC, uWarpMM: p.warp });
    if (p.mode === 0) {
      runPass(gl, this.pNms, this.nms, { ...common, uS: this.strain, uLow: p.low });
      // inisialisasi histeresis dari titik kuat (kanal R dari NMS), sekaligus satu langkah rambat
      runPass(gl, this.pHyst, this.hyst.write, { ...common, uNms: this.nms, uPrev: this.nms });
      this.hyst.swap();
      for (let i = 0; i < this.propagation; i++) {
        runPass(gl, this.pHyst, this.hyst.write, { ...common, uNms: this.nms, uPrev: this.hyst.read });
        this.hyst.swap();
      }
    }
    runPass(gl, this.pFinal, f.crack.write, {
      ...common, uWax: f.wax.read, uS: this.strain, uNms: this.nms, uHyst: this.hyst.read,
      uMode: p.mode, uBranch: p.branch, uBranchCell: p.branchCell, uBaseCell: p.baseCell, uWidth: p.width,
    });
    f.crack.swap();
  }

  info() {
    return `ε_c = ${(this.epsCritical() * 100).toFixed(2)}% (φ = ${this.p.paraffin.toFixed(2)})`;
  }

  update() { this.compute(); }
  onLeave() { this.compute(); }
}
