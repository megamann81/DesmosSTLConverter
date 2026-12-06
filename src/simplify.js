/*
 * Mesh simplification by quadric error edge collapse (Garland and Heckbert, 1997).
 * Keeps open boundaries in place, refuses collapses that would flip faces or
 * pinch the surface, and stops at a target vertex or triangle count.
 */
(function (global, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.S2D = Object.assign(global.S2D || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* Binary min-heap of edge candidates, ordered by cost. */
  class Heap {
    constructor() { this.a = []; }
    get size() { return this.a.length; }
    push(e) {
      const a = this.a;
      let i = a.length;
      a.push(e);
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (a[p].c <= e.c) break;
        a[i] = a[p];
        i = p;
      }
      a[i] = e;
    }
    pop() {
      const a = this.a;
      const top = a[0];
      const last = a.pop();
      if (a.length) {
        let i = 0;
        const n = a.length;
        for (;;) {
          let l = 2 * i + 1;
          if (l >= n) break;
          const r = l + 1;
          if (r < n && a[r].c < a[l].c) l = r;
          if (a[l].c >= last.c) break;
          a[i] = a[l];
          i = l;
        }
        a[i] = last;
      }
      return top;
    }
  }

  function simplify(positions, indices, opts, onProgress) {
    opts = opts || {};
    const V = positions.length / 3;
    const F = indices.length / 3;
    const targetVerts = opts.targetVertices > 0 ? Math.max(4, Math.floor(opts.targetVertices)) : 0;
    const targetFaces = opts.targetFaces > 0 ? Math.max(4, Math.floor(opts.targetFaces)) : 0;

    const pos = Float64Array.from(positions);
    const faces = Uint32Array.from(indices);
    const faceAlive = new Uint8Array(F).fill(1);
    const vFaces = new Array(V);
    for (let v = 0; v < V; v++) vFaces[v] = [];
    for (let f = 0; f < F; f++) for (let k = 0; k < 3; k++) vFaces[faces[3 * f + k]].push(f);

    const vAlive = new Uint8Array(V);
    let aliveVerts = 0;
    for (let v = 0; v < V; v++) if (vFaces[v].length) { vAlive[v] = 1; aliveVerts++; }
    let aliveFaces = F;

    const Q = new Float64Array(10 * V); // symmetric 4x4: a2 ab ac ad b2 bc bd c2 cd d2
    const bound = new Uint8Array(V);
    const ver = new Uint32Array(V);
    const mark1 = new Uint32Array(V);
    const mark2 = new Uint32Array(V);
    let stamp = 0;

    function addPlane(v, a, b, c, d, w) {
      const o = 10 * v;
      Q[o] += w * a * a; Q[o + 1] += w * a * b; Q[o + 2] += w * a * c; Q[o + 3] += w * a * d;
      Q[o + 4] += w * b * b; Q[o + 5] += w * b * c; Q[o + 6] += w * b * d;
      Q[o + 7] += w * c * c; Q[o + 8] += w * c * d; Q[o + 9] += w * d * d;
    }

    // Face quadrics, weighted by area.
    for (let f = 0; f < F; f++) {
      const i0 = faces[3 * f], i1 = faces[3 * f + 1], i2 = faces[3 * f + 2];
      const ax = pos[3 * i0], ay = pos[3 * i0 + 1], az = pos[3 * i0 + 2];
      const ux = pos[3 * i1] - ax, uy = pos[3 * i1 + 1] - ay, uz = pos[3 * i1 + 2] - az;
      const wx = pos[3 * i2] - ax, wy = pos[3 * i2 + 1] - ay, wz = pos[3 * i2 + 2] - az;
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const len = Math.hypot(nx, ny, nz);
      if (len < 1e-300) continue;
      nx /= len; ny /= len; nz /= len;
      const d = -(nx * ax + ny * ay + nz * az);
      const area = len / 2;
      addPlane(i0, nx, ny, nz, d, area);
      addPlane(i1, nx, ny, nz, d, area);
      addPlane(i2, nx, ny, nz, d, area);
    }

    // Edges: collect unique ones, find open boundaries, add boundary-holding planes.
    const edgeCount = new Map();
    const key = (a, b) => (a < b ? a * V + b : b * V + a);
    for (let f = 0; f < F; f++) {
      for (let k = 0; k < 3; k++) {
        const k1 = key(faces[3 * f + k], faces[3 * f + (k + 1) % 3]);
        edgeCount.set(k1, (edgeCount.get(k1) || 0) + 1);
      }
    }
    for (let f = 0; f < F; f++) {
      const i0 = faces[3 * f], i1 = faces[3 * f + 1], i2 = faces[3 * f + 2];
      const ax = pos[3 * i0], ay = pos[3 * i0 + 1], az = pos[3 * i0 + 2];
      const ux = pos[3 * i1] - ax, uy = pos[3 * i1 + 1] - ay, uz = pos[3 * i1 + 2] - az;
      const wx = pos[3 * i2] - ax, wy = pos[3 * i2 + 1] - ay, wz = pos[3 * i2 + 2] - az;
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-300) continue;
      nx /= nl; ny /= nl; nz /= nl;
      for (let k = 0; k < 3; k++) {
        const p = faces[3 * f + k], q = faces[3 * f + (k + 1) % 3];
        const cnt = edgeCount.get(key(p, q));
        if (cnt === 1) {
          const ex = pos[3 * q] - pos[3 * p], ey = pos[3 * q + 1] - pos[3 * p + 1], ez = pos[3 * q + 2] - pos[3 * p + 2];
          const el = Math.hypot(ex, ey, ez);
          if (el < 1e-300) continue;
          // plane through the edge, perpendicular to the face
          let mx = ey * nz - ez * ny, my = ez * nx - ex * nz, mz = ex * ny - ey * nx;
          const ml = Math.hypot(mx, my, mz);
          mx /= ml; my /= ml; mz /= ml;
          const d = -(mx * pos[3 * p] + my * pos[3 * p + 1] + mz * pos[3 * p + 2]);
          const w = 100 * el * el;
          addPlane(p, mx, my, mz, d, w);
          addPlane(q, mx, my, mz, d, w);
        }
        if (cnt !== 2) { bound[p] = 1; bound[q] = 1; }
      }
    }

    const heap = new Heap();
    const tmp = { c: 0, x: 0, y: 0, z: 0 };

    function quadricError(o, x, y, z) {
      return Q[o] * x * x + 2 * Q[o + 1] * x * y + 2 * Q[o + 2] * x * z + 2 * Q[o + 3] * x +
        Q[o + 4] * y * y + 2 * Q[o + 5] * y * z + 2 * Q[o + 6] * y +
        Q[o + 7] * z * z + 2 * Q[o + 8] * z + Q[o + 9];
    }

    const sum = new Float64Array(10);
    function evalEdge(a, b) {
      for (let k = 0; k < 10; k++) sum[k] = Q[10 * a + k] + Q[10 * b + k];
      const ax = pos[3 * a], ay = pos[3 * a + 1], az = pos[3 * a + 2];
      const bx = pos[3 * b], by = pos[3 * b + 1], bz = pos[3 * b + 2];
      const err = (x, y, z) => Math.max(0,
        sum[0] * x * x + 2 * sum[1] * x * y + 2 * sum[2] * x * z + 2 * sum[3] * x +
        sum[4] * y * y + 2 * sum[5] * y * z + 2 * sum[6] * y +
        sum[7] * z * z + 2 * sum[8] * z + sum[9]);
      let best = Infinity, bxp = ax, byp = ay, bzp = az;
      const consider = (x, y, z) => {
        const e = err(x, y, z);
        if (e < best) { best = e; bxp = x; byp = y; bzp = z; }
      };
      const ba = bound[a], bb = bound[b];
      if (ba && !bb) consider(ax, ay, az);
      else if (bb && !ba) consider(bx, by, bz);
      else {
        if (!ba && !bb) {
          const a2 = sum[0], ab = sum[1], ac = sum[2], b2 = sum[4], bc = sum[5], c2 = sum[7];
          const det = a2 * (b2 * c2 - bc * bc) - ab * (ab * c2 - bc * ac) + ac * (ab * bc - b2 * ac);
          const scale = Math.abs(a2 * b2 * c2);
          if (scale > 0 && Math.abs(det) > 1e-8 * scale) {
            const r0 = -sum[3], r1 = -sum[6], r2 = -sum[8];
            const x = (r0 * (b2 * c2 - bc * bc) - ab * (r1 * c2 - bc * r2) + ac * (r1 * bc - b2 * r2)) / det;
            const y = (a2 * (r1 * c2 - bc * r2) - r0 * (ab * c2 - bc * ac) + ac * (ab * r2 - r1 * ac)) / det;
            const z = (a2 * (b2 * r2 - r1 * bc) - ab * (ab * r2 - r1 * ac) + r0 * (ab * bc - b2 * ac)) / det;
            const el = Math.hypot(bx - ax, by - ay, bz - az);
            const dm = Math.hypot(x - (ax + bx) / 2, y - (ay + by) / 2, z - (az + bz) / 2);
            if (isFinite(x + y + z) && dm <= 3 * el) consider(x, y, z);
          }
        }
        consider(ax, ay, az);
        consider(bx, by, bz);
        consider((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
      }
      tmp.c = best; tmp.x = bxp; tmp.y = byp; tmp.z = bzp;
    }

    function pushEdge(a, b) {
      evalEdge(a, b);
      heap.push({ c: tmp.c, a, b, va: ver[a], vb: ver[b], x: tmp.x, y: tmp.y, z: tmp.z });
    }

    function liveFaces(v) {
      const l = vFaces[v];
      let j = 0;
      for (let i = 0; i < l.length; i++) if (faceAlive[l[i]]) l[j++] = l[i];
      l.length = j;
      return l;
    }

    // Seed the heap with every edge once.
    for (const k of edgeCount.keys()) {
      const a = Math.floor(k / V), b = k - a * V;
      pushEdge(a, b);
    }

    function wouldFlip(f, moving, x, y, z) {
      // face f with vertex `moving` relocated to (x, y, z)
      let p0x, p0y, p0z, p1x, p1y, p1z, p2x, p2y, p2z;
      const g = (v, o) => (v === moving ? (o === 0 ? x : o === 1 ? y : z) : pos[3 * v + o]);
      const i0 = faces[3 * f], i1 = faces[3 * f + 1], i2 = faces[3 * f + 2];
      p0x = pos[3 * i0]; p0y = pos[3 * i0 + 1]; p0z = pos[3 * i0 + 2];
      p1x = pos[3 * i1]; p1y = pos[3 * i1 + 1]; p1z = pos[3 * i1 + 2];
      p2x = pos[3 * i2]; p2y = pos[3 * i2 + 1]; p2z = pos[3 * i2 + 2];
      const ox = (p1y - p0y) * (p2z - p0z) - (p1z - p0z) * (p2y - p0y);
      const oy = (p1z - p0z) * (p2x - p0x) - (p1x - p0x) * (p2z - p0z);
      const oz = (p1x - p0x) * (p2y - p0y) - (p1y - p0y) * (p2x - p0x);
      const q0x = g(i0, 0), q0y = g(i0, 1), q0z = g(i0, 2);
      const q1x = g(i1, 0), q1y = g(i1, 1), q1z = g(i1, 2);
      const q2x = g(i2, 0), q2y = g(i2, 1), q2z = g(i2, 2);
      const nx = (q1y - q0y) * (q2z - q0z) - (q1z - q0z) * (q2y - q0y);
      const ny = (q1z - q0z) * (q2x - q0x) - (q1x - q0x) * (q2z - q0z);
      const nz = (q1x - q0x) * (q2y - q0y) - (q1y - q0y) * (q2x - q0x);
      const lo = Math.hypot(ox, oy, oz), ln = Math.hypot(nx, ny, nz);
      if (ln < 1e-300 || lo < 1e-300) return true;
      return (ox * nx + oy * ny + oz * nz) / (lo * ln) < 0.2;
    }

    function hasVertex(f, v) {
      return faces[3 * f] === v || faces[3 * f + 1] === v || faces[3 * f + 2] === v;
    }

    function tryCollapse(e) {
      const a = e.a, b = e.b;
      const fa = liveFaces(a), fb = liveFaces(b);
      let shared = 0;
      for (let i = 0; i < fa.length; i++) if (hasVertex(fa[i], b)) shared++;
      if (shared === 0 || shared > 2) return false;
      if (bound[a] && bound[b] && shared !== 1) return false; // would pinch the boundary

      // Link condition: neighbours common to a and b must be exactly the apexes of the shared faces.
      stamp++;
      let nbA = 0;
      for (let i = 0; i < fa.length; i++) {
        const f = fa[i];
        for (let k = 0; k < 3; k++) {
          const w = faces[3 * f + k];
          if (w !== a && w !== b && mark1[w] !== stamp) { mark1[w] = stamp; nbA++; }
        }
      }
      let common = 0, onlyB = 0;
      for (let i = 0; i < fb.length; i++) {
        const f = fb[i];
        for (let k = 0; k < 3; k++) {
          const w = faces[3 * f + k];
          if (w !== a && w !== b && mark2[w] !== stamp) {
            mark2[w] = stamp;
            if (mark1[w] === stamp) common++; else onlyB++;
          }
        }
      }
      if (common !== shared) return false;
      if (nbA + onlyB < 3) return false; // result would have fewer than 3 neighbours

      for (let i = 0; i < fa.length; i++) {
        const f = fa[i];
        if (!hasVertex(f, b) && wouldFlip(f, a, e.x, e.y, e.z)) return false;
      }
      for (let i = 0; i < fb.length; i++) {
        const f = fb[i];
        if (!hasVertex(f, a) && wouldFlip(f, b, e.x, e.y, e.z)) return false;
      }

      // Commit: merge b into a.
      for (let i = 0; i < fb.length; i++) {
        const f = fb[i];
        if (hasVertex(f, a)) {
          faceAlive[f] = 0;
          aliveFaces--;
        } else {
          for (let k = 0; k < 3; k++) if (faces[3 * f + k] === b) faces[3 * f + k] = a;
          fa.push(f);
        }
      }
      pos[3 * a] = e.x; pos[3 * a + 1] = e.y; pos[3 * a + 2] = e.z;
      for (let k = 0; k < 10; k++) Q[10 * a + k] += Q[10 * b + k];
      if (bound[b]) bound[a] = 1;
      vAlive[b] = 0;
      vFaces[b] = [];
      aliveVerts--;
      ver[a]++;

      // Re-queue every edge around a.
      const live = liveFaces(a);
      stamp++;
      for (let i = 0; i < live.length; i++) {
        const f = live[i];
        for (let k = 0; k < 3; k++) {
          const w = faces[3 * f + k];
          if (w !== a && mark1[w] !== stamp) { mark1[w] = stamp; pushEdge(a, w); }
        }
      }
      return true;
    }

    let collapses = 0;
    const startVerts = aliveVerts;
    const goalVerts = targetVerts || 0;
    while (heap.size) {
      if (goalVerts && aliveVerts <= goalVerts) break;
      if (targetFaces && aliveFaces <= targetFaces) break;
      if (!goalVerts && !targetFaces) break;
      const e = heap.pop();
      if (!vAlive[e.a] || !vAlive[e.b] || ver[e.a] !== e.va || ver[e.b] !== e.vb) continue;
      if (tryCollapse(e)) {
        collapses++;
        if (onProgress && (collapses & 1023) === 0) {
          const total = Math.max(1, startVerts - (goalVerts || Math.ceil(startVerts * targetFaces / F)));
          onProgress(Math.min(1, collapses / total));
        }
      }
    }

    // Compact the result.
    const remap = new Int32Array(V).fill(-1);
    const outPos = [];
    const outIdx = [];
    for (let f = 0; f < F; f++) {
      if (!faceAlive[f]) continue;
      const tri = [faces[3 * f], faces[3 * f + 1], faces[3 * f + 2]];
      if (tri[0] === tri[1] || tri[1] === tri[2] || tri[0] === tri[2]) continue;
      for (let k = 0; k < 3; k++) {
        const v = tri[k];
        if (remap[v] < 0) {
          remap[v] = outPos.length / 3;
          outPos.push(pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]);
        }
        outIdx.push(remap[v]);
      }
    }
    if (onProgress) onProgress(1);
    return {
      positions: Float64Array.from(outPos),
      indices: Uint32Array.from(outIdx),
      collapses
    };
  }

  return { simplify };
});
