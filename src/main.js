// Perakit aplikasi: UI, input pointer, dan loop render.
// Algoritma ada di src/stages/, src/sim/, dan src/render/.

import { createGL } from './gl/gl.js';
import { Fabric } from './fabric.js';
import { TestPatterns } from './debug/testPatterns.js';
import { TextureView } from './debug/view.js';
import { Timer } from './eval/timer.js';
import { CantingStage } from './stages/canting.js';
import { ClothStage } from './stages/cloth.js';
import { CrackStage } from './stages/crack.js';
import { DyeStage } from './stages/dye.js';
import { ComposeStage } from './stages/compose.js';
import { Viewer3DStage } from './stages/viewer3d.js';
import { runDemo } from './presets.js';

const STAGES = [CantingStage, ClothStage, CrackStage, DyeStage, ComposeStage, Viewer3DStage];
const params = new URLSearchParams(location.search);
const RESOLUTION = Number(params.get('res')) || 1024; // ?res=512 jika lambat

const $ = (id) => document.getElementById(id);
const statusEl = $('status');

function setStatus(msg, isError = false) {
  statusEl.textContent = msg;
  statusEl.classList.toggle('error', isError);
}

/** Buat seluruh aplikasi pada kanvas. Dipakai juga oleh halaman evaluasi. */
export function createApp(canvas, resolution = RESOLUTION) {
  const gl = createGL(canvas);
  const fabric = new Fabric(gl, resolution);
  const stages = STAGES.map((S) => {
    const s = new S(gl, fabric);
    s.p = Object.fromEntries(s.params().map((d) => [d.key, d.value]));
    return s;
  });
  return { gl, fabric, stages, compose: stages.find((s) => s instanceof ComposeStage) };
}

function start() {
  const canvas = $('gl');
  const app = createApp(canvas);
  const { gl, fabric, stages } = app;
  const tests = new TestPatterns(gl, fabric);
  const view = new TextureView(gl, fabric);
  const timer = new Timer(gl);
  let active = stages[0];
  let viewId = 'composite';
  let busy = false;

  // ---- Panel: tab tahap ----
  const tabs = $('stage-tabs');
  for (const s of stages) {
    const b = document.createElement('button');
    b.textContent = s.constructor.label;
    b.onclick = () => selectStage(s);
    s._tab = b;
    tabs.appendChild(b);
  }

  function selectStage(s) {
    if (s !== active) {
      try { active.onLeave(); } catch (e) { setStatus(e.message, true); }
    }
    active = s;
    s.onEnter();
    for (const t of stages) t._tab.classList.toggle('active', t === s);
    $('stage-help').textContent = s.constructor.help;
    buildParams(s);
  }

  function buildParams(s) {
    const box = $('stage-params');
    box.innerHTML = '';
    const acts = s.actions();
    if (acts.length) {
      const row = document.createElement('div');
      row.className = 'buttons';
      for (const a of acts) {
        const b = document.createElement('button');
        b.textContent = a.label;
        b.onclick = () => { try { a.run(); } catch (e) { setStatus(e.message, true); } };
        row.appendChild(b);
      }
      box.appendChild(row);
    }
    for (const d of s.params()) {
      const wrap = document.createElement('div');
      wrap.className = 'param';
      wrap.innerHTML = '<div class="head"><span></span><span class="value"></span></div>';
      wrap.querySelector('span').textContent = d.label;
      const val = wrap.querySelector('.value');
      const input = document.createElement('input');
      Object.assign(input, { type: 'range', min: d.min, max: d.max, step: d.step, value: s.p[d.key] });
      const show = () => { const v = s.p[d.key]; val.textContent = Math.abs(v) >= 1e4 ? v.toExponential(1) : String(v); };
      input.oninput = () => { s.p[d.key] = Number(input.value); show(); };
      show();
      wrap.appendChild(input);
      box.appendChild(wrap);
    }
  }

  // ---- Panel: tampilan ----
  const sel = $('view-select');
  for (const v of fabric.views()) {
    const o = document.createElement('option');
    o.value = v.id; o.textContent = v.label;
    sel.appendChild(o);
  }
  sel.onchange = () => { viewId = sel.value; };

  // ---- Panel: debug ----
  $('btn-test-wax').onclick = () => tests.fill('wax');
  $('btn-test-fold').onclick = () => { tests.fill('fold'); sel.value = viewId = 'fold.r'; };
  $('btn-test-crack').onclick = () => tests.fill('crack');
  $('btn-test-dye').onclick = () => tests.fill('dye');
  $('btn-reset').onclick = () => { fabric.clear(); stages.forEach((s) => s.reset()); };
  $('btn-png').onclick = () => {
    const a = document.createElement('a');
    a.download = `batik-${active.constructor.id}-${viewId}-${Date.now()}.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
  };
  $('btn-demo').onclick = async () => {
    if (busy) return;
    busy = true;
    try {
      selectStage(stages.find((s) => s.constructor.id === 'cloth'));
      await runDemo(app, { onStep: (msg) => setStatus('Demo: ' + msg) });
      sel.value = viewId = 'composite';
      selectStage(stages.find((s) => s.constructor.id === 'viewer3d'));
    } catch (e) {
      console.error(e);
      setStatus(e.message, true);
    }
    busy = false;
  };
  $('sync-timing').onchange = (e) => { timer.sync = e.target.checked; };

  // ---- Input pointer -> koordinat kanvas [0,1]^2 (u ke kanan, v ke bawah) ----
  const toUV = (e) => {
    const r = canvas.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    active.onPointerDown(toUV(e), e.pressure || 0.5, performance.now());
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.buttons) active.onPointerMove(toUV(e), e.pressure || 0.5, performance.now());
  });
  canvas.addEventListener('pointerup', (e) => active.onPointerUp(toUV(e), performance.now()));
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); active.onWheel(e.deltaY); }, { passive: false });

  // ---- Loop ----
  let last = performance.now();
  function frame(now) {
    const dt = Math.min((now - last) / 1000, 1 / 30); // batasi dt agar simulasi tidak meledak saat tab tidak aktif
    last = now;
    try {
      if ($('run-toggle').checked && !busy) timer.measure(active.constructor.id, () => active.update(dt));
      timer.measure('compose', () => app.compose.compose());
      const drewSelf = timer.measure('render', () => active.render());
      if (!drewSelf) view.draw(viewId);
    } catch (e) {
      console.error(e);
      setStatus(e.message, true);
    }
    timer.frame(now);
    const info = active.info();
    $('fps').textContent = `${timer.fps} fps` + (info ? `  ·  ${info}` : '');
    $('timings').textContent = timer.summary() ? '\n' + timer.summary() : '';
    requestAnimationFrame(frame);
  }

  selectStage(active);
  window.batik = { ...app, tests, timer, runDemo: () => $('btn-demo').click() }; // akses dari console
  setStatus(`Siap. Tekstur kain ${RESOLUTION}×${RESOLUTION}.`);
  requestAnimationFrame(frame);
}

if ($('gl') && !document.body.dataset.noAutostart) {
  try {
    start();
  } catch (err) {
    console.error(err);
    setStatus(err.message, true);
  }
}
