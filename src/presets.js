// Urutan proses lengkap yang bisa diulang (untuk demo, video, dan gambar laporan).
// Semua langkah memakai tahap yang sama dengan interaksi manual.

import { rng } from './stages/cloth.js';

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

export function stageById(app, id) {
  return app.stages.find((s) => s.constructor.id === id);
}

/** Remas kain beberapa kali dari arah acak (dengan seed), ratakan di antaranya. */
export async function crumple(app, { times = 3, seed = 7, animate = true, dt = 1 / 60 } = {}) {
  const cloth = stageById(app, 'cloth');
  const random = rng(seed);
  for (let r = 0; r < times; r++) {
    cloth.startSqueeze(random);
    let i = 0;
    while (cloth.squeezeAnim) {
      cloth.simulate(dt);
      if (animate && i++ % 3 === 0) await nextFrame();
    }
  }
  cloth.writeFold();
}

/** Lingkaran-lingkaran malam kedua di pusat motif kawung (menahan warna celupan pertama). */
function secondWax(canting) {
  const cells = 4, margin = 0.08, c = (1 - 2 * margin) / cells;
  let t = performance.now();
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
    const cx = margin + (i + 0.5) * c, cy = margin + (j + 0.5) * c, r = c * 0.11;
    for (let ring = 0; ring < 3; ring++) {
      const rr = r * (1 - ring * 0.3);
      const pts = [];
      for (let k = 0; k <= 40; k++) pts.push([cx + rr * Math.cos(k / 40 * 2 * Math.PI), cy + rr * Math.sin(k / 40 * 2 * Math.PI)]);
      t = canting.drawPath(pts, 12, { t0: t + 300 });
    }
  }
  canting.dip();
}

/**
 * Demo lengkap: kawung -> remas -> retak -> celup nila -> malam kedua -> celup soga -> nglorod.
 * onStep(label) dipanggil di tiap langkah agar UI bisa menampilkan progres.
 */
export async function runDemo(app, { seed = 7, onStep = () => {}, animate = true } = {}) {
  const canting = stageById(app, 'canting'), crack = stageById(app, 'crack');
  const dye = stageById(app, 'dye'), compose = stageById(app, 'compose');
  app.fabric.clear();
  app.stages.forEach((s) => s.reset());

  onStep('Nyanting motif kawung');
  canting.drawKawung();
  if (animate) await nextFrame();

  onStep('Meremas kain 3 kali');
  await crumple(app, { times: 3, seed, animate });

  onStep('Menghitung retak');
  crack.compute();

  onStep('Celup nila');
  dye.runBathToEnd(0, 30);
  if (animate) await nextFrame();

  onStep('Malam kedua');
  secondWax(canting);

  onStep('Celup soga');
  dye.runBathToEnd(1, 25);

  onStep('Nglorod');
  compose.lorod();
  compose.compose();
  onStep('Selesai');
}
