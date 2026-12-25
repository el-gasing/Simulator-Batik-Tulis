// Eksperimen evaluasi untuk laporan. Dijalankan dari eval.html.
// Semua eksperimen memakai kode tahap yang sama dengan aplikasi.
//
// E1  Akurasi dan kestabilan solver difusi terhadap solusi analitik (kernel Gaussian).
// E2  Keselarasan arah retak dengan arah lipatan: metode kita vs baseline retak acak.
// E3  Studi parameter: luas retak terhadap kadar parafin dan tebal malam.
// E4  Kestabilan simulasi kain: Euler maju vs Euler simplektik.
// E5  Performa per tahap pada beberapa resolusi.
// E6  Kelengkungan dan arah lipatan terhadap silinder yang diketahui, pada berbagai sudut.

import { createApp } from '../main.js';
import { readTexture } from '../gl/gl.js';
import { stageById, crumple } from '../presets.js';
import { ClothSim } from '../sim/clothSim.js';
import { simParams, rng, CLOTH_N } from '../stages/cloth.js';
import { FABRIC_SIZE_MM } from '../fabric.js';

const tick = () => new Promise((r) => setTimeout(r, 0));

export function upload(gl, target, data) {
  gl.bindTexture(gl.TEXTURE_2D, target.tex);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, target.w, target.h, gl.RGBA, gl.FLOAT, data);
}

/** Isi malam seragam (H mm, P) di seluruh kain kecuali tepi selebar margin (UV). */
export function uniformWax(app, H, P = 1, margin = 0.08) {
  const { gl, fabric } = app, n = fabric.res;
  const d = new Float32Array(4 * n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = (x + 0.5) / n, v = (y + 0.5) / n;
    if (u > margin && u < 1 - margin && v > margin && v < 1 - margin) { d[4 * (y * n + x)] = H; d[4 * (y * n + x) + 1] = P; }
  }
  upload(gl, fabric.wax.read, d);
}

// ---------------------------------------------------------------- E1
export async function e1Solver(app, { D = 0.02, sigma0 = 2, T = 300, cfls = [0.25, 0.5, 0.9, 0.99, 1.05, 1.2], aniso = [0.03, 0.01] } = {}) {
  const { gl, fabric } = app, dye = stageById(app, 'dye'), n = fabric.res;
  const dx = FABRIC_SIZE_MM / n;
  fabric.clearTexture('wax'); fabric.clearTexture('crack');
  const init = () => {
    const d = new Float32Array(4 * n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const rx = (x + 0.5 - n / 2) * dx, ry = (y + 0.5 - n / 2) * dx;
      d[4 * (y * n + x)] = Math.exp(-(rx * rx + ry * ry) / (2 * sigma0 * sigma0));
    }
    upload(gl, fabric.dye.read, d);
  };
  const run = (Dw, Dp, cfl) => {
    init();
    const limit = dx * dx / (2 * (Dw + Dp));
    const steps = Math.max(1, Math.round(T / (cfl * limit)));
    const dt = T / steps;
    dye.iterate(steps, { dt, Dw, Dp, rate: 0, bathIndex: -1, useWax: 0, clamp: 0 });
    const out = readTexture(gl, fabric.dye.read);
    const sx2 = sigma0 * sigma0 + 2 * Dw * T, sy2 = sigma0 * sigma0 + 2 * Dp * T;
    const amp = sigma0 * sigma0 / Math.sqrt(sx2 * sy2);
    let se = 0, sr = 0, maxErr = 0, finite = true;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const rx = (x + 0.5 - n / 2) * dx, ry = (y + 0.5 - n / 2) * dx;
      const ref = amp * Math.exp(-rx * rx / (2 * sx2) - ry * ry / (2 * sy2));
      const v = out[4 * (y * n + x)];
      if (!Number.isFinite(v)) { finite = false; continue; }
      se += (v - ref) ** 2; sr += ref * ref; maxErr = Math.max(maxErr, Math.abs(v - ref));
    }
    return { Dw, Dp, cfl, dt: +dt.toFixed(4), steps, relL2: finite ? Math.sqrt(se / sr) : null, maxAbsErr: finite ? maxErr : null, finite, peak: amp };
  };
  const rows = [];
  for (const cfl of cfls) { rows.push(run(D, D, cfl)); await tick(); }
  rows.push(run(aniso[0], aniso[1], 0.9));
  return { name: 'E1 solver difusi', T, sigma0, dx, rows };
}

// ---------------------------------------------------------------- E2 / E3 helpers
/** Orientasi garis retak dari structure tensor, dibandingkan dengan arah lipatan. */
export function crackStats(crack, fold, wax, n) {
  const c = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) c[i] = crack[4 * i];
  const gx = new Float32Array(n * n), gy = new Float32Array(n * n);
  for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
    const i = y * n + x;
    gx[i] = (c[i + 1 - n] + 2 * c[i + 1] + c[i + 1 + n]) - (c[i - 1 - n] + 2 * c[i - 1] + c[i - 1 + n]);
    gy[i] = (c[i + n - 1] + 2 * c[i + n] + c[i + n + 1]) - (c[i - n - 1] + 2 * c[i - n] + c[i - n + 1]);
  }
  // tensor struktur diratakan dengan kotak 7x7 (dua pass terpisah)
  const R = 3;
  const blur = (src) => {
    const tmp = new Float32Array(n * n), out = new Float32Array(n * n);
    for (let y = 0; y < n; y++) { let s = 0; for (let x = -R; x < n; x++) { if (x + R < n) s += src[y * n + x + R]; if (x - R - 1 >= 0) s -= src[y * n + x - R - 1]; if (x >= 0) tmp[y * n + x] = s; } }
    for (let x = 0; x < n; x++) { let s = 0; for (let y = -R; y < n; y++) { if (y + R < n) s += tmp[(y + R) * n + x]; if (y - R - 1 >= 0) s -= tmp[(y - R - 1) * n + x]; if (y >= 0) out[y * n + x] = s; } }
    return out;
  };
  const Jxx = blur(gx.map((v) => v * v)), Jyy = blur(gy.map((v) => v * v));
  const Jxy = blur(gx.map((v, i) => v * gy[i]));
  const hist = new Array(9).fill(0);
  let onGrid = 0, count = 0, sumDelta = 0, within15 = 0, waxPx = 0, kAll = 0, kCrack = 0;
  for (let i = 0; i < n * n; i++) {
    if (wax[4 * i] < 0.05) continue;
    waxPx++; kAll += fold[4 * i];
    if (c[i] < 0.5) continue;
    kCrack += fold[4 * i];
    const thetaG = 0.5 * Math.atan2(2 * Jxy[i], Jxx[i] - Jyy[i]);
    const thetaLine = thetaG + Math.PI / 2;
    // jarak sudut ke arah edge mesh terdekat (0, 45, 90, 135 derajat); acak: 20/45 = 44,4%
    const g = (((thetaLine * 180 / Math.PI) % 45) + 45) % 45;
    if (Math.min(g, 45 - g) <= 10) onGrid++;
    let d = Math.abs(thetaLine - fold[4 * i + 1]) % Math.PI;
    if (d > Math.PI / 2) d = Math.PI - d;
    const deg = d * 180 / Math.PI;
    hist[Math.min(8, Math.floor(deg / 10))]++;
    sumDelta += deg; if (deg <= 15) within15++;
    count++;
  }
  return {
    coverage: waxPx ? count / waxPx : 0,
    meanAngleDeg: count ? sumDelta / count : null,
    within15: count ? within15 / count : null,
    gridAligned: count ? onGrid / count : null,
    foldLocality: count && kAll ? (kCrack / count) / (kAll / waxPx) : null,
    hist: hist.map((h) => (count ? h / count : 0)),
  };
}

function readAll(app) {
  const { gl, fabric } = app;
  return {
    crack: readTexture(gl, fabric.crack.read),
    fold: readTexture(gl, fabric.fold.read),
    wax: readTexture(gl, fabric.wax.read),
  };
}

function coverageOnly(app) {
  const { crack, wax } = readAll(app);
  let w = 0, c = 0;
  for (let i = 0; i < wax.length; i += 4) if (wax[i] >= 0.05) { w++; if (crack[i] >= 0.5) c++; }
  return w ? c / w : 0;
}

/** Cari ukuran sel baseline sehingga luas retaknya mendekati target. */
function matchBaseline(app, target) {
  const crack = stageById(app, 'crack');
  let lo = 2, hi = 60, best = null;
  for (let it = 0; it < 10; it++) {
    const mid = Math.sqrt(lo * hi);
    crack.compute({ mode: 1, baseCell: mid });
    const cov = coverageOnly(app);
    best = { baseCell: mid, coverage: cov };
    if (cov > target) lo = mid; else hi = mid;
  }
  return best;
}

// ---------------------------------------------------------------- E2
export async function e2Alignment(app, { seeds = [1, 2, 3, 4, 5], H = 0.25, log = () => {} } = {}) {
  const crack = stageById(app, 'crack'), n = app.fabric.res;
  const rows = [], cracks = [], folds = [];
  let wax = null;
  for (const seed of seeds) {
    log(`E2 seed ${seed}: meremas kain`);
    stageById(app, 'cloth').reset();
    app.fabric.clear();
    uniformWax(app, H, 1);
    await crumple(app, { times: 3, seed, animate: false });
    const result = { seed };
    for (const [label, over] of [['ours', { mode: 0 }], ['oursPrimary', { mode: 0, branch: 0 }]]) {
      crack.compute({ ...over, seed });
      const t = readAll(app);
      result[label] = crackStats(t.crack, t.fold, t.wax, n);
      if (label === 'ours') { cracks.push(t.crack); folds.push(t.fold); wax = t.wax; }
    }
    const m = matchBaseline(app, result.ours.coverage);
    crack.compute({ mode: 1, baseCell: m.baseCell, seed });
    const t = readAll(app);
    result.baseline = { ...crackStats(t.crack, t.fold, t.wax, n), baseCell: m.baseCell };
    crack.compute({ mode: 0 });
    rows.push(result);
    await tick();
  }
  // Kontrol: retak dari satu remasan dibandingkan dengan lipatan dari remasan lain. Jika skor di atas
  // peluang acak hanya berasal dari bias grid atau dari cara mengukur, kontrol ini juga ikut tinggi.
  log('E2 kontrol: lipatan dari remasan lain');
  rows.forEach((r, i) => {
    const others = folds.filter((_, j) => j !== i).map((fo) => crackStats(cracks[i], fo, wax, n));
    const avg = (f) => others.reduce((a, s) => a + s[f], 0) / others.length;
    r.shuffled = {
      coverage: r.ours.coverage, meanAngleDeg: avg('meanAngleDeg'), within15: avg('within15'),
      gridAligned: avg('gridAligned'), foldLocality: avg('foldLocality'),
      hist: others[0].hist.map((_, b) => others.reduce((a, s) => a + s.hist[b], 0) / others.length),
    };
  });
  const agg = (key, field) => {
    const v = rows.map((r) => r[key][field]).filter((x) => x !== null);
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, v.length - 1));
    return { mean, sd };
  };
  const summary = {};
  for (const k of ['ours', 'oursPrimary', 'baseline', 'shuffled']) {
    summary[k] = {};
    for (const f of ['coverage', 'meanAngleDeg', 'within15', 'gridAligned', 'foldLocality']) summary[k][f] = agg(k, f);
    summary[k].hist = rows[0][k].hist.map((_, b) => rows.reduce((a, r) => a + r[k].hist[b], 0) / rows.length);
  }
  return { name: 'E2 keselarasan retak', H, seeds, summary, rows };
}

// ---------------------------------------------------------------- E3
export async function e3Params(app, { seed = 1, phis = [0, 0.25, 0.5, 0.75, 1], Hs = [0.1, 0.2, 0.3, 0.4, 0.5], log = () => {} } = {}) {
  const crack = stageById(app, 'crack');
  stageById(app, 'cloth').reset();
  app.fabric.clear();
  log('E3: meremas kain');
  await crumple(app, { times: 3, seed, animate: false });
  const grid = [];
  for (const H of Hs) {
    uniformWax(app, H, 1);
    const row = [];
    for (const phi of phis) {
      crack.compute({ mode: 0, paraffin: phi, seed });
      row.push(coverageOnly(app));
    }
    grid.push(row);
    await tick();
  }
  crack.compute({ mode: 0 });
  return { name: 'E3 studi parameter', seed, phis, Hs, coverage: grid };
}

// ---------------------------------------------------------------- E4 (CPU saja)
export function e4Integrators({ substepsList = [8, 16, 32, 64, 128], seconds = 3, seed = 3, bend = 60000, k = 1.5e5 } = {}) {
  const rows = [];
  for (const integrator of ['forward', 'symplectic']) {
    for (const substeps of substepsList) {
      const sim = new ClothSim(CLOTH_N, FABRIC_SIZE_MM, 'flat');
      const random = rng(seed);
      sim.perturbSmooth(3, random);
      const p = { ...simParams({ k, bend, substeps }, true), integrator };
      const n = sim.n, boundary = [];
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (i === 0 || j === 0 || i === n - 1 || j === n - 1) boundary.push(j * n + i);
      const start = boundary.map((q) => [sim.pos[3 * q], sim.pos[3 * q + 2]]);
      boundary.forEach((q) => { sim.pinned[q] = 1; });
      let blowup = null, maxStrain = 0, maxEnergy = 0;
      const frames = Math.round(seconds * 60);
      for (let f = 0; f < frames; f++) {
        const alpha = Math.min(1, f / 84);
        boundary.forEach((q, idx) => {
          sim.target[3 * q] = start[idx][0] * (1 - 0.45 * alpha);
          sim.target[3 * q + 1] = 0;
          sim.target[3 * q + 2] = start[idx][1] * (1 - 0.15 * alpha);
        });
        sim.step(1 / 60, { ...p, provotIters: 0 });
        if (!sim.isFinite()) { blowup = f; break; }
        const e = sim.energy(p).total;
        maxEnergy = Math.max(maxEnergy, e);
        maxStrain = Math.max(maxStrain, sim.maxStrain());
        if (e > 1e15) { blowup = f; break; }
      }
      rows.push({ integrator, substeps, dt: 1 / 60 / substeps, stable: blowup === null, blowupFrame: blowup, maxStrain, maxEnergy });
    }
  }
  return { name: 'E4 integrator kain', seconds, rows };
}

// ---------------------------------------------------------------- E5
export async function e5Performance({ resolutions = [512, 1024, 2048], reps = 10, log = () => {} } = {}) {
  const rows = [];
  for (const res of resolutions) {
    log(`E5 resolusi ${res}`);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1024;
    let app;
    try { app = createApp(canvas, res); } catch (e) { rows.push({ res, error: e.message }); continue; }
    const { gl } = app;
    const S = (id) => stageById(app, id);
    // gl.finish() dan readPixels dari layar tidak menunggu pass yang menulis ke tekstur lain di
    // Chrome (ANGLE/Metal). Membaca satu piksel dari tekstur yang ditulis tahap itu memaksa GPU
    // menyelesaikan semua pekerjaan untuk tekstur tersebut.
    const f = app.fabric;
    const pxF = new Float32Array(4), pxB = new Uint8Array(4);
    const sync = (target) => {
      if (target) { gl.bindFramebuffer(gl.FRAMEBUFFER, target().fbo); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, pxF); }
      else { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pxB); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    };
    const time = (fn, n = reps, target = null) => {
      fn(); sync(target);
      const t0 = performance.now();
      for (let i = 0; i < n; i++) fn();
      sync(target);
      return (performance.now() - t0) / n;
    };
    const canting = S('canting');
    const strokeMs = time(() => canting.drawPath([[0.2, 0.5], [0.4, 0.45], [0.6, 0.55], [0.8, 0.5]], 15), 5, () => f.wax.read);
    uniformWax(app, 0.25, 1);
    const cloth = S('cloth');
    cloth.startSqueeze(rng(1));
    const clothMs = time(() => cloth.simulate(1 / 60), 20);
    const foldMs = time(() => { cloth.dirty = true; cloth.writeFold(); }, reps, () => f.fold.read);
    const crackMs = time(() => S('crack').compute(), reps, () => f.crack.read);
    const dye = S('dye');
    const dyeMs = time(() => dye.iterate(20, { bathIndex: 0 }), reps, () => f.dye.read);
    const composeMs = time(() => app.compose.compose(), reps, () => f.color);
    const viewer = S('viewer3d');
    const renderMs = time(() => viewer.render());
    const viewerSimMs = time(() => viewer.update(1 / 60), 20);
    rows.push({ res, strokeMs, clothSimMs: clothMs, foldRasterMs: foldMs, crackMs, dye20ItersMs: dyeMs, composeMs, render3DMs: renderMs, viewerSimMs });
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    await tick();
  }
  return { name: 'E5 performa (ms)', userAgent: navigator.userAgent, renderer: rendererName(), rows };
}

function rendererName() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  } catch { return 'unknown'; }
}

// ---------------------------------------------------------------- E6 (CPU saja)
/** Lengkungkan kain menjadi silinder berjari-jari r dengan sumbu bersudut tertentu, lalu ukur K dan arahnya. */
export function e6Curvature({ r = 20, step = 7.5 } = {}) {
  const rows = [];
  for (let deg = 0; deg < 180; deg += step) {
    const sim = new ClothSim(CLOTH_N, FABRIC_SIZE_MM, 'flat'), n = sim.n;
    const a = deg * Math.PI / 180, dx = Math.cos(a), dz = Math.sin(a);
    for (let k = 0; k < n * n; k++) {
      const x = sim.rest[3 * k], z = sim.rest[3 * k + 2];
      const along = x * dx + z * dz, across = -x * dz + z * dx;
      const q = r * Math.sin(across / r);
      sim.pos[3 * k] = along * dx - q * dz;
      sim.pos[3 * k + 1] = r * (1 - Math.cos(across / r));
      sim.pos[3 * k + 2] = along * dz + q * dx;
    }
    sim.updateCurvature(1);
    let errK = 0, errDeg = 0;
    for (let j = 5; j < n - 5; j++) for (let i = 5; i < n - 5; i++) {
      const v = j * n + i;
      errK = Math.max(errK, Math.abs(sim.vertK[v] * r - 1));
      const d = Math.abs(sim.vertA[v] * 180 / Math.PI - deg) % 180;
      errDeg = Math.max(errDeg, Math.min(d, 180 - d));
    }
    rows.push({ deg, maxRelErrK: errK, maxErrDeg: errDeg });
  }
  return { name: 'E6 kelengkungan silinder', r, rows, maxRelErrK: Math.max(...rows.map((q) => q.maxRelErrK)), maxErrDeg: Math.max(...rows.map((q) => q.maxErrDeg)) };
}
