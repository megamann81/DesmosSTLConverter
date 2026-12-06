/*
 * Desmos 3D triangle loader
 *
 * Paste this whole file into the browser console on https://www.desmos.com/3d and press Enter.
 * A blue "Load triangle files" button appears at the top of the page. Click it and choose one or
 * more .txt files made by STL to Desmos (lines like triangle((x,y,z),(x,y,z),(x,y,z))).
 * Everything is built locally and handed to Desmos in one setState call. Ctrl+Z undoes the import.
 */
(function () {
  'use strict';

  // ---- options -------------------------------------------------------------------
  const COLOR = '#2d70b3';          // colour for every triangle
  const COLLAPSE_FOLDERS = true;    // keep folders closed; thousands of open rows are slow
  const SINGLE_FOLDER = false;      // true: one folder for everything; false: one folder per file
  const Z_UP = false;               // true: remap a y-up model to z-up, (x, y, z) -> (x, -z, y)
  // --------------------------------------------------------------------------------

  const BUTTON_ID = 'stl-to-desmos-loader';
  const old = document.getElementById(BUTTON_ID);
  if (old) old.remove();

  function findCalc() {
    if (window.Calc && typeof window.Calc.getState === 'function' && typeof window.Calc.setState === 'function') return window.Calc;
    for (const k of Object.keys(window)) {
      try {
        const v = window[k];
        if (v && typeof v.getState === 'function' && typeof v.setState === 'function') return v;
      } catch (e) { /* some globals throw on access */ }
    }
    return null;
  }

  const NUM = '(-?(?:\\d+\\.?\\d*|\\.\\d+))';
  const PT = '\\(\\s*' + NUM + '\\s*,\\s*' + NUM + '\\s*,\\s*' + NUM + '\\s*\\)';
  const LINE = new RegExp('triangle\\s*\\(\\s*' + PT + '\\s*,\\s*' + PT + '\\s*,\\s*' + PT + '\\s*\\)', 'i');

  const negate = (s) => { const v = -parseFloat(s); return v === 0 ? '0' : String(v); };
  function point(x, y, z) {
    if (Z_UP) { const up = y; y = negate(z); z = up; }
    return '\\left(' + x + ',' + y + ',' + z + '\\right)';
  }
  function latex(m) {
    return '\\operatorname{triangle}\\left(' + point(m[1], m[2], m[3]) + ',' + point(m[4], m[5], m[6]) + ',' + point(m[7], m[8], m[9]) + '\\right)';
  }

  function naturalSort(a, b) {
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  }

  async function load(files, button) {
    const Calc = findCalc();
    if (!Calc) { button.textContent = 'Calculator object not found. Are you on desmos.com/3d?'; return; }
    files = Array.from(files).filter(f => /\.txt$/i.test(f.name)).sort(naturalSort);
    if (!files.length) { button.textContent = 'No .txt files in that selection'; return; }

    const state = Calc.getState();
    const list = state.expressions.list;
    const stamp = Date.now().toString(36);
    let total = 0, skipped = 0, n = 0, folders = 0;
    let sharedFolderId = null;

    for (const file of files) {
      const text = await file.text();
      const rows = [];
      for (const line of text.split(/\r?\n/)) {
        const t = line.trim();
        if (!t || t[0] === '#') continue;
        const m = LINE.exec(t);
        if (m) rows.push(latex(m)); else skipped++;
      }
      if (!rows.length) continue;

      let folderId;
      if (SINGLE_FOLDER && sharedFolderId) folderId = sharedFolderId;
      else {
        folderId = 'stl' + stamp + '_f' + (++folders);
        const title = SINGLE_FOLDER ? 'All triangles' : file.name.replace(/\.txt$/i, '');
        list.push({ type: 'folder', id: folderId, title: title, collapsed: COLLAPSE_FOLDERS });
        if (SINGLE_FOLDER) sharedFolderId = folderId;
      }
      for (const l of rows) {
        list.push({ type: 'expression', id: 'stl' + stamp + '_' + (++n), folderId: folderId, color: COLOR, latex: l });
      }
      total += rows.length;
      button.textContent = 'Loading ' + total.toLocaleString() + ' triangles…';
      await new Promise(r => setTimeout(r, 0));
    }

    if (!total) { button.textContent = 'No triangle lines found in those files'; return; }
    Calc.setState(state, { allowUndo: true });
    console.log('Loaded ' + total + ' triangles from ' + files.length + ' file(s) into ' + folders + ' folder(s)' +
      (skipped ? '; skipped ' + skipped + ' line(s) that did not match' : '') + '.');
    button.remove();
  }

  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.txt,text/plain';
  input.multiple = true;
  input.style.display = 'none';

  const button = document.createElement('button');
  button.id = BUTTON_ID;
  button.type = 'button';
  button.textContent = 'Load triangle files';
  button.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;' +
    'padding:10px 18px;border:0;border-radius:6px;background:#2d70b3;color:#fff;font:600 14px system-ui,sans-serif;' +
    'cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.25)';
  button.addEventListener('click', () => input.click());
  input.addEventListener('change', () => { if (input.files.length) load(input.files, button); input.value = ''; });
  document.body.append(button, input);
  console.log('Loader ready. Click the blue button at the top of the page.');
})();
