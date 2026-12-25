"""Membuat ulang gambar laporan di report/figures/.

Kebutuhan: Python 3, playwright (pip install playwright), matplotlib, Pillow, dan Google Chrome.
Jalankan dari folder proyek:  python3 tools/figures.py [--res 1024] [--chrome /path/ke/chrome]

Gambar tangkapan layar diambil dari aplikasi yang sebenarnya (demo dengan seed tetap),
grafik dibuat dari results/*.json.
"""
import argparse, json, os, subprocess, sys, time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FIG = ROOT / 'report' / 'figures'
RES = ROOT / 'results'

# JavaScript yang dijalankan di halaman: menjalankan pipeline langkah demi langkah dan
# mengembalikan PNG kanvas di tiap langkah.
PIPELINE_JS = r"""
async ({ seed }) => {
  const P = await import('/src/presets.js');
  const G = await import('/src/gl/gl.js');
  const E = await import('/src/eval/experiments.js');
  const app = window.batik, S = (id) => P.stageById(app, id);
  const canvas = document.getElementById('gl');
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const shots = {};
  const sel = document.getElementById('view-select');
  const tab = (i) => document.querySelectorAll('#stage-tabs button')[i].click();
  const view = async (id, name) => { tab(4); sel.value = id; sel.dispatchEvent(new Event('change')); await frame(); shots[name] = canvas.toDataURL('image/png'); };
  document.getElementById('run-toggle').checked = false;

  app.fabric.clear(); app.stages.forEach((s) => s.reset());
  S('canting').drawKawung();
  await view('composite', 'a_wax');

  // remas: tangkap kain di tengah remasan
  const cloth = S('cloth'), random = (await import('/src/stages/cloth.js')).rng(seed);
  tab(1);
  for (let r = 0; r < 3; r++) {
    cloth.startSqueeze(random);
    let t = 0;
    while (cloth.squeezeAnim) {
      cloth.simulate(1 / 60); t += 1 / 60;
      if (r === 2 && Math.abs(t - 1.75) < 0.5 / 60) { cloth.render(); shots['b_crumple'] = canvas.toDataURL('image/png'); }
    }
  }
  cloth.writeFold();
  await view('fold.r', 'c_fold');
  await view('fold.g', 'c_folddir');

  const crack = S('crack');
  crack.compute({ mode: 0 });
  await view('composite', 'd_crack');
  await view('crack.r', 'd_crackmap');
  const waxSaved = G.readTexture(app.gl, app.fabric.wax.read);

  // baseline dengan ukuran sel rata-rata hasil penyamaan luas retak di E2
  crack.compute({ mode: 1, baseCell: 14.8 });
  await view('composite', 'e_baseline');
  // hasil akhir baseline: celup nila lalu nglorod
  S('dye').runBathToEnd(0, 30); S('compose').lorod(); app.compose.compose();
  await view('composite', 'e_baseline_final');

  // kembali ke metode kita
  E.upload(app.gl, app.fabric.wax.read, waxSaved);
  app.fabric.clearTexture('dye');
  crack.compute({ mode: 0 });
  S('dye').runBathToEnd(0, 30);
  await view('composite', 'f_nila');
  E.upload(app.gl, app.fabric.wax.read, waxSaved);
  S('compose').lorod(); app.compose.compose();
  await view('composite', 'f_ours_final_single');
  E.upload(app.gl, app.fabric.wax.read, waxSaved);

  // dua warna: malam kedua + soga
  // gambar ulang lingkaran malam kedua seperti di demo
  const canting = S('canting');
  const cells = 4, margin = 0.08, c = (1 - 2 * margin) / cells;
  let tt = performance.now();
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
    const cx = margin + (i + 0.5) * c, cy = margin + (j + 0.5) * c, rr0 = c * 0.11;
    for (let ring = 0; ring < 3; ring++) {
      const rr = rr0 * (1 - ring * 0.3), pts = [];
      for (let k = 0; k <= 40; k++) pts.push([cx + rr * Math.cos(k / 40 * 2 * Math.PI), cy + rr * Math.sin(k / 40 * 2 * Math.PI)]);
      tt = canting.drawPath(pts, 12, { t0: tt + 300 });
    }
  }
  S('dye').runBathToEnd(1, 25);
  S('compose').lorod(); app.compose.compose();
  await view('composite', 'g_final');

  // kain 3D
  tab(5);
  document.getElementById('run-toggle').checked = true;
  for (let i = 0; i < 150; i++) await frame();
  document.getElementById('run-toggle').checked = false;
  await frame();
  shots['h_3d'] = canvas.toDataURL('image/png');
  return shots;
}
"""


EXTRA_JS = r"""
async () => {
  const P = await import('/src/presets.js');
  const E = await import('/src/eval/experiments.js');
  const G = await import('/src/gl/gl.js');
  const app = window.batik, S = (id) => P.stageById(app, id);
  const canvas = document.getElementById('gl');
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const sel = document.getElementById('view-select');
  const tab = (i) => document.querySelectorAll('#stage-tabs button')[i].click();
  const shots = {};
  const view = async (id, name) => { tab(4); sel.value = id; sel.dispatchEvent(new Event('change')); await frame(); shots[name] = canvas.toDataURL('image/png'); };
  document.getElementById('run-toggle').checked = false;

  // Canting: baris = kecepatan tangan, kolom = umur malam sejak dicelup
  app.fabric.clear(); app.stages.forEach((s) => s.reset());
  const canting = S('canting');
  const speeds = [5, 10, 20, 40], ages = [0, 5, 10, 14];
  speeds.forEach((v, r) => ages.forEach((age, c) => {
    const y = 0.08 + r * 0.08, x0 = 0.055 + c * 0.08;
    const t0 = 1e6 * (r * 4 + c + 1);
    canting.dip(t0 - age * 1000);
    const path = [];
    for (let k = 0; k <= 20; k++) path.push([x0 + 0.065 * k / 20, y + 0.006 * Math.sin(k / 3)]);
    canting.drawPath(path, v, { dip: false, t0 });
  }));
  await view('wax.r', 'k_canting');
  S('dye').runBathToEnd(0, 40);
  S('compose').lorod(); app.compose.compose();
  await view('composite', 'k_canting_dyed');

  // Kadar parafin pada kawung dan lipatan yang sama
  app.fabric.clear(); app.stages.forEach((s) => s.reset());
  canting.drawKawung();
  await P.crumple(app, { times: 3, seed: 7, animate: false });
  const wax = G.readTexture(app.gl, app.fabric.wax.read);
  for (const [phi, name] of [[0, 'p0'], [0.5, 'p05'], [1, 'p1']]) {
    E.upload(app.gl, app.fabric.wax.read, wax);
    app.fabric.clearTexture('dye');
    S('crack').compute({ mode: 0, paraffin: phi });
    S('dye').runBathToEnd(0, 30);
    S('compose').lorod(); app.compose.compose();
    await view('composite', name);
  }
  return shots;
}
"""


def capture(res, chrome, seed=7):
    from playwright.sync_api import sync_playwright
    import base64
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8777'], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    try:
        with sync_playwright() as p:
            args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] if chrome else []
            b = p.chromium.launch(executable_path=chrome, args=args) if chrome else p.chromium.launch(channel='chrome')
            pg = b.new_page(viewport={'width': 1400, 'height': 1100}, device_scale_factor=1)
            pg.goto(f'http://localhost:8777/?res={res}')
            pg.wait_for_timeout(1500)
            shots = pg.evaluate(PIPELINE_JS, {'seed': seed})
            pg.click('#stage-tabs button >> nth=5'); pg.wait_for_timeout(1500)
            pg.set_viewport_size({'width': 1240, 'height': 900}); pg.wait_for_timeout(800)
            pg.screenshot(path=str(FIG / 'ui.png'))
            pg.set_viewport_size({'width': 1400, 'height': 1100}); pg.wait_for_timeout(800)
            shots.update(pg.evaluate(EXTRA_JS))
            b.close()
    finally:
        srv.terminate()
    out = {}
    for k, v in shots.items():
        path = FIG / f'shot_{k}.png'
        path.write_bytes(base64.b64decode(v.split(',')[1]))
        out[k] = path
    return out


def compose_figures():
    """Simpan tiap panel sebagai berkas sendiri; label (a), (b), ... ditulis oleh LaTeX."""
    from PIL import Image
    S = lambda k: Image.open(FIG / f'shot_{k}.png').convert('RGB')
    detail = (0.60, 0.44, 0.92, 0.76)
    paraffin = (0.30, 0.30, 0.62, 0.62)

    def save(fig, shots, size):
        for letter, (shot, box) in zip('abcdef', shots):
            im = S(shot)
            if box:
                w, h = im.size
                im = im.crop((int(box[0] * w), int(box[1] * h), int(box[2] * w), int(box[3] * h)))
            im.resize((size, size), Image.LANCZOS).save(FIG / f'{fig}_{letter}.png')

    save('teaser', [('g_final', None), ('g_final', detail), ('h_3d', None)], 900)
    save('pipeline', [('a_wax', None), ('b_crumple', None), ('c_fold', None), ('d_crack', detail), ('f_nila', None), ('g_final', None)], 600)
    save('comparison', [('c_fold', detail), ('d_crack', detail), ('e_baseline', detail), ('f_ours_final_single', detail), ('e_baseline_final', detail)], 600)
    save('paraffin', [('p0', paraffin), ('p05', paraffin), ('p1', paraffin)], 500)
    cb = (0.045, 0.045, 0.375, 0.355)
    for shot, name in [('k_canting', 'canting_a'), ('k_canting_dyed', 'canting_b')]:
        im = S(shot); w, h = im.size
        im.crop((int(cb[0] * w), int(cb[1] * h), int(cb[2] * w), int(cb[3] * h))).save(FIG / f'{name}.png')


def plots(lang='en'):
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    plt.rcParams.update({
        'font.size': 8, 'font.family': 'STIXGeneral', 'mathtext.fontset': 'stix',
        'axes.labelsize': 8, 'xtick.labelsize': 7, 'ytick.labelsize': 7, 'legend.fontsize': 7,
        'axes.linewidth': 0.6, 'xtick.major.width': 0.6, 'ytick.major.width': 0.6,
        'pdf.fonttype': 42, 'savefig.bbox': 'tight', 'savefig.pad_inches': 0.01,
    })
    WIDTH = 3.33  # lebar satu kolom acmtog (inci)
    ID = lang == 'id'
    T = (lambda en, id_: id_ if ID else en)
    sfx = '_id' if ID else ''
    if ID:
        plt.rcParams['axes.formatter.use_locale'] = False

    dec = (lambda t: t.replace('.', ',')) if ID else (lambda t: t)

    # Sudut antara retak dan lipatan
    e2 = json.loads((RES / 'e2.json').read_text())['e2']['summary']
    fig, ax = plt.subplots(figsize=(WIDTH, 1.75))
    x = range(9)
    series = [('ours', T('ours', 'kami'), '#2b4a7a'), ('shuffled', T('ours, other folds', 'kami, lipatan lain'), '#9aa7b8'), ('baseline', T('random baseline', 'baseline acak'), '#c98a3d')]
    for k, (key, label, color) in enumerate(series):
        ax.bar([i + (k - 1) * 0.27 for i in x], [100 * h for h in e2[key]['hist']], 0.27, label=label, color=color)
    ax.axhline(100 / 9, color='black', lw=0.7, ls='--')
    ax.set_xticks([i - 0.5 for i in range(10)]); ax.set_xticklabels([str(10 * i) for i in range(10)])
    ax.set_xlim(-0.5, 8.5)
    ax.set_xlabel(T('angle between crack and fold (degrees)', 'sudut antara retak dan lipatan (derajat)'))
    ax.set_ylabel(T('crack pixels (%)', 'piksel retak (%)'))
    ax.spines[['top', 'right']].set_visible(False)
    ax.legend(frameon=False)
    fig.savefig(FIG / f'hist{sfx}.pdf'); plt.close(fig)

    # Luas retak terhadap parafin dan tebal malam
    e3 = json.loads((RES / 'e3.json').read_text())['e3']
    import numpy as np
    cov = np.array(e3['coverage']) * 100
    fig, ax = plt.subplots(figsize=(WIDTH, 1.75))
    im = ax.imshow(cov, origin='lower', cmap='magma', aspect='auto')
    ax.set_xticks(range(len(e3['phis']))); ax.set_xticklabels([dec(f'{p:g}') for p in e3['phis']])
    ax.set_yticks(range(len(e3['Hs']))); ax.set_yticklabels([dec(f'{h:g}') for h in e3['Hs']])
    ax.tick_params(length=0)
    ax.set_xlabel(T('paraffin fraction $\\phi$', 'kadar parafin $\\phi$')); ax.set_ylabel(T('wax thickness $h$ (mm)', 'tebal malam $h$ (mm)'))
    for i in range(cov.shape[0]):
        for j in range(cov.shape[1]):
            ax.text(j, i, dec(f'{cov[i, j]:.1f}'), ha='center', va='center', fontsize=7, color='white' if cov[i, j] < cov.max() * 0.6 else 'black')
    fig.colorbar(im, ax=ax, label=T('crack coverage (%)', 'luas retak (%)'), pad=0.02)
    fig.savefig(FIG / f'params{sfx}.pdf'); plt.close(fig)

    # Galat solver; titik di atas batas stabil divergen dan tidak digambar pada skala ini
    e1 = json.loads((RES / 'e1.json').read_text())['e1']['rows']
    f16 = json.loads((RES / 'e1_fp16.json').read_text())['rows']
    fig, ax = plt.subplots(figsize=(WIDTH, 1.65))
    for rows, style, color, label in [
        ([r for r in e1 if r['Dw'] == r['Dp']], 'o-', '#2b4a7a', 'float32'), (f16, 's--', '#c98a3d', 'float16')]:
        ok = [r for r in rows if r['cfl'] < 1]
        ax.semilogy([r['cfl'] for r in ok], [100 * r['relL2'] for r in ok], style, color=color, ms=4, lw=1.2, label=label)
    ax.axvspan(1.0, 1.25, color='#e3e3e3', lw=0)
    ax.text(1.125, 1, T('unstable', 'tidak stabil'), ha='center', va='center', fontsize=7)
    ax.set_xlim(0.2, 1.25); ax.set_ylim(0.005, 100)
    ax.set_xlabel(T('$\\Delta t/\\Delta t_{\\max}$', '$\\Delta t/\\Delta t_{\\max}$')); ax.set_ylabel(T('relative $L_2$ error (%)', 'galat $L_2$ relatif (%)'))
    ax.spines[['top', 'right']].set_visible(False)
    ax.legend(frameon=False, loc='center left', bbox_to_anchor=(0.02, 0.5))
    fig.savefig(FIG / f'solver{sfx}.pdf'); plt.close(fig)

    # Goresan canting: baris = kecepatan tangan, kolom = umur malam
    fig, axes = plt.subplots(1, 2, figsize=(WIDTH, 1.62))
    for ax, name, title in zip(axes, 'ab', [T('(a) wax thickness', '(a) tebal malam'), T('(b) after dyeing', '(b) setelah celup')]):
        ax.imshow(plt.imread(FIG / f'canting_{name}.png'), extent=(0.045, 0.375, 0.355, 0.045), aspect='equal')
        ax.set_xticks([0.0875 + 0.08 * c for c in range(4)]); ax.set_xticklabels(['0', '5', '10', '14'])
        ax.set_yticks([0.08 + 0.08 * r for r in range(4)]); ax.set_yticklabels(['5', '10', '20', '40'] if name == 'a' else [])
        ax.tick_params(length=0); ax.set_title(title, fontsize=8, pad=3)
        ax.set_xlabel(T('time since dip (s)', 'waktu sejak celup (s)'))
        for sp in ax.spines.values():
            sp.set_visible(False)
    axes[0].set_ylabel(T('hand speed (mm/s)', 'kecepatan tangan (mm/s)'))
    fig.subplots_adjust(wspace=0.05)
    fig.savefig(FIG / f'canting{sfx}.pdf', dpi=400); plt.close(fig)


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--res', type=int, default=1024)
    ap.add_argument('--chrome', default=None, help='path Chrome; tanpa ini memakai Chrome terpasang')
    ap.add_argument('--plots-only', action='store_true')
    a = ap.parse_args()
    FIG.mkdir(parents=True, exist_ok=True)
    if not a.plots_only:
        capture(a.res, a.chrome)
        compose_figures()
    plots('en')
    plots('id')
    print('Gambar tersimpan di', FIG)
