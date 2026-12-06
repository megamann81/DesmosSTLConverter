/* STL parsing and vertex welding. Works in the browser, in a worker, and in Node. */
(function (global, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.S2D = Object.assign(global.S2D || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function isBinaryStl(buf) {
    if (buf.byteLength < 84) return false;
    const n = new DataView(buf).getUint32(80, true);
    if (84 + n * 50 === buf.byteLength) return true;
    // Some ASCII files start with "solid" and contain facet keywords near the top.
    const head = new Uint8Array(buf, 0, Math.min(buf.byteLength, 2048));
    let s = '';
    for (let i = 0; i < head.length; i++) s += String.fromCharCode(head[i]);
    if (/^\s*solid/i.test(s) && /facet|vertex/i.test(s)) return false;
    return 84 + n * 50 < buf.byteLength; // binary file with trailing bytes
  }

  /** Returns a triangle soup: Float64Array of 9 numbers per triangle. */
  function parseStl(buf) {
    if (isBinaryStl(buf)) {
      const dv = new DataView(buf);
      const n = dv.getUint32(80, true);
      const out = new Float64Array(n * 9);
      let o = 84;
      for (let f = 0; f < n; f++) {
        o += 12; // skip the stored normal
        for (let k = 0; k < 9; k++, o += 4) out[f * 9 + k] = dv.getFloat32(o, true);
        o += 2; // attribute byte count
      }
      return out;
    }
    const text = new TextDecoder().decode(buf);
    const re = /vertex\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)/gi;
    const vals = [];
    let m;
    while ((m = re.exec(text))) vals.push(parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]));
    const usable = vals.length - (vals.length % 9);
    return Float64Array.from(vals.slice(0, usable));
  }

  /** Merges identical vertices and drops degenerate triangles. */
  function weld(soup) {
    const count = soup.length / 3;
    let minx = Infinity, miny = Infinity, minz = Infinity, maxx = -Infinity, maxy = -Infinity, maxz = -Infinity;
    for (let i = 0; i < soup.length; i += 3) {
      const x = soup[i], y = soup[i + 1], z = soup[i + 2];
      if (x < minx) minx = x; if (x > maxx) maxx = x;
      if (y < miny) miny = y; if (y > maxy) maxy = y;
      if (z < minz) minz = z; if (z > maxz) maxz = z;
    }
    const diag = Math.hypot(maxx - minx, maxy - miny, maxz - minz) || 1;
    const eps = diag * 1e-7;
    const map = new Map();
    const pos = [];
    const remap = new Uint32Array(count);
    for (let i = 0; i < count; i++) {
      const x = soup[i * 3], y = soup[i * 3 + 1], z = soup[i * 3 + 2];
      const key = Math.round(x / eps) + ',' + Math.round(y / eps) + ',' + Math.round(z / eps);
      let id = map.get(key);
      if (id === undefined) { id = pos.length / 3; map.set(key, id); pos.push(x, y, z); }
      remap[i] = id;
    }
    const idx = [];
    let degenerate = 0;
    for (let f = 0; f < count; f += 3) {
      const a = remap[f], b = remap[f + 1], c = remap[f + 2];
      if (a === b || b === c || a === c) { degenerate++; continue; }
      idx.push(a, b, c);
    }
    return { positions: Float64Array.from(pos), indices: Uint32Array.from(idx), degenerate };
  }

  function loadStl(buf) {
    const soup = parseStl(buf);
    if (soup.length === 0) throw new Error('No triangles found. Is this an STL file?');
    const mesh = weld(soup);
    if (mesh.indices.length === 0) throw new Error('The file has no usable triangles.');
    mesh.sourceTriangles = soup.length / 9;
    return mesh;
  }

  return { parseStl, weld, loadStl };
});
