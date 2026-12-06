(function () {
  'use strict';
  const S = window.S2D;
  const $ = (id) => document.getElementById(id);
  const fmt = (n) => Math.round(n).toLocaleString('en-US');

  const el = {
    start: $('start'), work: $('work'), drop: $('drop'), file: $('file'), error: $('error'), again: $('again'),
    view: $('view'), progress: $('progress'), bar: $('bar'), readout: $('readout'), filename: $('filename'),
    simplify: $('simplify'), targetBox: $('targetBox'), targetRange: $('targetRange'), targetNum: $('targetNum'),
    originalInfo: $('originalInfo'), size: $('size'), center: $('center'), decimals: $('decimals'), perFile: $('perFile'),
    dlTxt: $('dlTxt'), dlZip: $('dlZip'), note: $('note'), copyLoader: $('copyLoader')
  };
  const viewer = new S.Viewer(el.view);

  const DEFAULT_TARGET = 1500;
  const state = {
    name: 'model',
    welded: null,          // { positions, indices } straight from the file
    simplified: null,      // result for simplifiedTarget
    simplifiedTarget: 0,
    min: 4, max: 4,
    request: 0,
    worker: null,
    timer: 0
  };

  /* ---------- file loading ---------- */

  function showError(msg) {
    el.error.textContent = msg;
    el.error.hidden = false;
  }

  async function openFile(file) {
    if (!file) return;
    el.error.hidden = true;
    el.start.hidden = false; el.work.hidden = true;
    el.drop.querySelector('h2').textContent = 'Reading ' + file.name + '…';
    await new Promise((r) => setTimeout(r, 30)); // let the message paint
    try {
      const mesh = S.loadStl(await file.arrayBuffer());
      state.name = file.name.replace(/\.[^.]+$/, '') || 'model';
      state.welded = mesh;
      state.simplified = null; state.simplifiedTarget = 0;
      const V = mesh.positions.length / 3;
      state.max = V;
      state.min = Math.min(4, V);
      el.filename.textContent = file.name;
      el.originalInfo.textContent = 'The file has ' + fmt(V) + ' vertices and ' + fmt(mesh.indices.length / 3) + ' triangles.';
      el.targetNum.min = state.min; el.targetNum.max = state.max;
      const big = V > DEFAULT_TARGET;
      el.simplify.checked = big;
      setTarget(big ? DEFAULT_TARGET : V);
      el.start.hidden = true; el.work.hidden = false; el.again.hidden = false;
      note('');
      apply();
    } catch (err) {
      el.drop.querySelector('h2').textContent = 'Drop an STL file here';
      showError(err && err.message ? err.message : 'That file could not be read.');
    }
  }

  /* ---------- target control (slider is logarithmic, so small values are easy to hit) ---------- */

  function toSlider(v) {
    if (state.max <= state.min) return 1000;
    const lo = Math.log(state.min), hi = Math.log(state.max);
    return Math.round(1000 * (Math.log(Math.max(state.min, v)) - lo) / (hi - lo));
  }
  function fromSlider(s) {
    const lo = Math.log(state.min), hi = Math.log(state.max);
    return Math.round(Math.exp(lo + (hi - lo) * s / 1000));
  }
  function target() {
    const v = parseInt(el.targetNum.value, 10);
    return Math.min(state.max, Math.max(state.min, isNaN(v) ? state.max : v));
  }
  function setTarget(v) {
    v = Math.min(state.max, Math.max(state.min, Math.round(v)));
    el.targetNum.value = v;
    el.targetRange.value = toSlider(v);
  }
  function syncEnabled() {
    const on = el.simplify.checked;
    el.targetBox.classList.toggle('off', !on);
    el.targetNum.disabled = !on; el.targetRange.disabled = !on;
  }

  /* ---------- simplification (worker with main-thread fallback) ---------- */

  function stopWorker() {
    if (state.worker) { state.worker.terminate(); state.worker = null; }
  }
  function busy(on, p) {
    el.progress.hidden = !on;
    if (on) el.bar.style.width = Math.round((p || 0) * 100) + '%';
  }

  function runSimplify(goal) {
    const id = ++state.request;
    stopWorker();
    busy(true, 0);
    el.readout.textContent = 'Simplifying…';
    const finish = (res) => {
      if (id !== state.request) return;
      state.simplified = res; state.simplifiedTarget = goal;
      busy(false);
      render();
    };
    const fallback = () => {
      setTimeout(() => {
        if (id !== state.request) return;
        try {
          finish(S.simplify(state.welded.positions, state.welded.indices, { targetVertices: goal }));
        } catch (e) { busy(false); note('Simplifying failed: ' + e.message); }
      }, 20);
    };
    let worker = null;
    try { worker = new Worker('src/worker.js'); } catch (e) { worker = null; }
    if (!worker) { fallback(); return; }
    state.worker = worker;
    worker.onmessage = (e) => {
      const d = e.data;
      if (d.id !== state.request) return;
      if (d.progress !== undefined) busy(true, d.progress);
      else if (d.done) { stopWorker(); finish({ positions: d.positions, indices: d.indices }); }
      else if (d.error) { stopWorker(); busy(false); note('Simplifying failed: ' + d.error); }
    };
    worker.onerror = () => { stopWorker(); fallback(); }; // e.g. workers blocked when opened from a file
    worker.postMessage({ id, positions: state.welded.positions, indices: state.welded.indices, targetVertices: goal });
  }

  /* ---------- preview ---------- */

  function currentMesh() {
    if (el.simplify.checked && target() < state.max && state.simplified && state.simplifiedTarget === target()) return state.simplified;
    return state.welded;
  }
  function settings() {
    return {
      up: document.querySelector('input[name="up"]:checked').value,
      center: el.center.checked,
      size: Math.max(0, parseFloat(el.size.value) || 0)
    };
  }

  function apply() {
    if (!state.welded) return;
    syncEnabled();
    if (el.simplify.checked && target() < state.max) {
      if (!state.simplified || state.simplifiedTarget !== target()) { runSimplify(target()); render(true); return; }
    } else {
      state.request++; stopWorker(); busy(false);
    }
    render();
  }

  function render(pending) {
    if (!state.welded) return;
    const mesh = pending && state.simplified ? state.simplified : currentMesh();
    const pos = S.transform(mesh.positions, settings());
    viewer.setMesh(pos, mesh.indices);
    if (pending) return; // keep the "Simplifying…" message until the result arrives
    const v = mesh.positions.length / 3, t = mesh.indices.length / 3;
    el.readout.textContent = fmt(v) + ' vertices, ' + fmt(t) + ' triangles' + (viewer.thinned ? ' (preview thinned)' : '');
    note(t > 6000 ? 'That is a lot of triangles. Desmos gets slow beyond a few thousand.' : '');
  }

  function note(msg) { el.note.textContent = msg || ''; }

  /* ---------- export ---------- */

  function build() {
    const mesh = currentMesh();
    const pos = S.transform(mesh.positions, settings());
    return S.toTriangleLines(pos, mesh.indices, parseInt(el.decimals.value, 10));
  }
  function save(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  function exported(res, what) {
    note(fmt(res.lines.length) + ' triangles saved as ' + what + '.' +
      (res.dropped ? ' ' + fmt(res.dropped) + ' collapsed at this precision and were left out.' : ''));
  }

  el.dlTxt.addEventListener('click', function () {
    if (el.simplify.checked && target() < state.max && state.simplifiedTarget !== target()) { note('Wait for simplifying to finish.'); return; }
    const res = build();
    save(new Blob([res.lines.join('\n') + '\n'], { type: 'text/plain' }), state.name + '_desmos.txt');
    exported(res, 'one .txt file');
  });
  el.dlZip.addEventListener('click', function () {
    if (el.simplify.checked && target() < state.max && state.simplifiedTarget !== target()) { note('Wait for simplifying to finish.'); return; }
    const res = build();
    const files = S.folderFiles(res.lines, parseInt(el.perFile.value, 10) || 500);
    save(new Blob([S.makeZip(files)], { type: 'application/zip' }), state.name + '_desmos_folders.zip');
    exported(res, 'a .zip with ' + files.length + ' file' + (files.length === 1 ? '' : 's'));
  });

  el.copyLoader.addEventListener('click', async function () {
    try {
      const r = await fetch('tools/desmos_3d_triangle_loader.js');
      if (!r.ok) throw new Error('missing');
      await navigator.clipboard.writeText(await r.text());
      note('Loader script copied.');
    } catch (e) {
      note('Could not copy it from here. Open tools/desmos_3d_triangle_loader.js in the repository and copy it.');
    }
  });

  /* ---------- wiring ---------- */

  el.file.addEventListener('change', () => { openFile(el.file.files[0]); el.file.value = ''; });
  el.again.addEventListener('click', () => el.file.click());

  let depth = 0;
  window.addEventListener('dragenter', (e) => { e.preventDefault(); depth++; document.body.classList.add('dragging'); });
  window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging'); });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault(); depth = 0; document.body.classList.remove('dragging');
    if (e.dataTransfer && e.dataTransfer.files.length) openFile(e.dataTransfer.files[0]);
  });

  const later = () => { clearTimeout(state.timer); state.timer = setTimeout(apply, 280); };
  el.simplify.addEventListener('change', apply);
  el.targetRange.addEventListener('input', () => { setTarget(fromSlider(parseInt(el.targetRange.value, 10))); later(); });
  el.targetNum.addEventListener('input', () => { const v = parseInt(el.targetNum.value, 10); if (!isNaN(v)) { el.targetRange.value = toSlider(v); later(); } });
  el.targetNum.addEventListener('change', () => { setTarget(target()); apply(); });
  el.size.addEventListener('input', () => render());
  el.center.addEventListener('change', () => render());
  document.querySelectorAll('input[name="up"]').forEach((r) => r.addEventListener('change', () => render()));

  // Hook for automated tests.
  window.__s2d = { openFile, state };
})();
