/*
 * Small canvas preview with drag to rotate and wheel to zoom.
 * The scene is z-up, like Desmos 3D, and axes are drawn in Desmos's own series colours.
 */
(function (global) {
  'use strict';

  const MAX_FACES = 25000;      // thin the preview above this
  const WIRE_FACES = 6000;      // draw edges below this

  function Viewer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.yaw = -0.7;
    this.pitch = 0.45;
    this.zoom = 1;
    this.mesh = null;
    this.thinned = false;
    this._raf = 0;
    const self = this;

    let drag = null;
    canvas.addEventListener('pointerdown', function (e) {
      drag = { x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', function (e) {
      if (!drag) return;
      self.yaw += (e.clientX - drag.x) * 0.01;
      self.pitch = Math.max(-1.5, Math.min(1.5, self.pitch + (e.clientY - drag.y) * 0.01));
      drag.x = e.clientX; drag.y = e.clientY;
      self.draw();
    });
    const end = function () { drag = null; };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      self.zoom = Math.max(0.3, Math.min(6, self.zoom * Math.exp(-e.deltaY * 0.0015)));
      self.draw();
    }, { passive: false });
    canvas.addEventListener('dblclick', function () { self.yaw = -0.7; self.pitch = 0.45; self.zoom = 1; self.draw(); });
    canvas.addEventListener('keydown', function (e) {
      const k = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] }[e.key];
      if (k) { e.preventDefault(); self.yaw += k[0]; self.pitch = Math.max(-1.5, Math.min(1.5, self.pitch + k[1])); self.draw(); }
    });

    if (global.ResizeObserver) new ResizeObserver(function () { self.draw(); }).observe(canvas);
    if (global.matchMedia) global.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () { self.draw(); });
  }

  /** positions are already oriented z-up; indices are triangles. */
  Viewer.prototype.setMesh = function (positions, indices) {
    const n = positions.length / 3;
    let cx = 0, cy = 0, cz = 0;
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
      const v = positions[3 * i + k];
      if (v < mn[k]) mn[k] = v;
      if (v > mx[k]) mx[k] = v;
    }
    cx = (mn[0] + mx[0]) / 2; cy = (mn[1] + mx[1]) / 2; cz = (mn[2] + mx[2]) / 2;
    let r = 0;
    for (let i = 0; i < n; i++) r = Math.max(r, Math.hypot(positions[3 * i] - cx, positions[3 * i + 1] - cy, positions[3 * i + 2] - cz));
    r = r || 1;
    // Keep the true origin visible: axes are drawn at the origin of the output, not the model centre.
    this.mesh = { p: positions, idx: indices, r, ox: cx, oy: cy, oz: cz, axis: Math.max(Math.abs(mn[0]), Math.abs(mx[0]), Math.abs(mn[1]), Math.abs(mx[1]), Math.abs(mn[2]), Math.abs(mx[2])) };
    const faces = indices.length / 3;
    this.thinned = faces > MAX_FACES;
    this.draw();
  };

  Viewer.prototype.clear = function () { this.mesh = null; this.draw(); };

  Viewer.prototype.draw = function () {
    const c = this.canvas, ctx = this.ctx;
    const dpr = global.devicePixelRatio || 1;
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const m = this.mesh;
    if (!m) return;

    const css = getComputedStyle(c);
    const dark = global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches;
    const lo = css.getPropertyValue('--mesh-dark').trim() || (dark ? '#2b3a52' : '#8fa4c4');
    const hi = css.getPropertyValue('--mesh-light').trim() || (dark ? '#a9c4ee' : '#eef3fb');
    const edge = css.getPropertyValue('--mesh-edge').trim() || 'rgba(20,30,50,.35)';
    const rgb = function (s) {
      const h6 = s.replace('#', '');
      return [parseInt(h6.slice(0, 2), 16), parseInt(h6.slice(2, 4), 16), parseInt(h6.slice(4, 6), 16)];
    };
    const A = rgb(lo), B = rgb(hi);
    const palette = [];
    for (let i = 0; i < 32; i++) {
      const t = i / 31;
      palette.push('rgb(' + Math.round(A[0] + (B[0] - A[0]) * t) + ',' + Math.round(A[1] + (B[1] - A[1]) * t) + ',' + Math.round(A[2] + (B[2] - A[2]) * t) + ')');
    }

    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const scale = 0.42 * Math.min(w, h) * this.zoom / m.r;
    const midx = w / 2, midy = h / 2;

    // project: model centre at screen centre; z is up
    const project = function (x, y, z, out) {
      const x1 = x * cy - y * sy, y1 = x * sy + y * cy;
      out[0] = midx + x1 * scale;
      out[1] = midy - (y1 * sp + z * cp) * scale;
      out[2] = y1 * cp - z * sp; // depth, larger is farther
    };

    const P = m.p, I = m.idx;
    const nv = P.length / 3;
    const sx = new Float32Array(nv), sy2 = new Float32Array(nv), sz = new Float32Array(nv);
    const tmp = [0, 0, 0];
    for (let i = 0; i < nv; i++) {
      project(P[3 * i] - m.ox, P[3 * i + 1] - m.oy, P[3 * i + 2] - m.oz, tmp);
      sx[i] = tmp[0]; sy2[i] = tmp[1]; sz[i] = tmp[2];
    }

    const nf = I.length / 3;
    const stride = nf > MAX_FACES ? Math.ceil(nf / MAX_FACES) : 1;
    const list = [];
    for (let f = 0; f < nf; f += stride) list.push(f);
    const depth = new Float32Array(nf);
    for (let q = 0; q < list.length; q++) {
      const f = list[q];
      depth[f] = sz[I[3 * f]] + sz[I[3 * f + 1]] + sz[I[3 * f + 2]];
    }
    list.sort(function (a, b) { return depth[b] - depth[a]; });

    // Light direction in view space (fixed: from upper left, towards the viewer)
    const L = [-0.35, -0.75, 0.55], ll = Math.hypot(L[0], L[1], L[2]);
    const lx = L[0] / ll, ly = L[1] / ll, lz = L[2] / ll;
    const wire = list.length <= WIRE_FACES;
    ctx.lineJoin = 'round';
    ctx.lineWidth = wire ? 0.8 : 0.6;
    if (wire) ctx.strokeStyle = edge;
    for (let q = 0; q < list.length; q++) {
      const f = list[q];
      const a = I[3 * f], b = I[3 * f + 1], d = I[3 * f + 2];
      // normal in view space from screen xy + depth
      const ux = sx[b] - sx[a], uy = -(sy2[b] - sy2[a]), uz = sz[b] - sz[a];
      const vx = sx[d] - sx[a], vy = -(sy2[d] - sy2[a]), vz = sz[d] - sz[a];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      // screen y is flipped relative to view-up; light uses (x, up, depth)
      const lam = Math.abs(nx * lx + ny * lz + nz * ly);
      const col = palette[Math.max(0, Math.min(31, Math.round((0.18 + 0.82 * lam) * 31)))];
      ctx.beginPath();
      ctx.moveTo(sx[a], sy2[a]); ctx.lineTo(sx[b], sy2[b]); ctx.lineTo(sx[d], sy2[d]); ctx.closePath();
      ctx.fillStyle = col;
      ctx.fill();
      if (wire) ctx.stroke(); else { ctx.strokeStyle = col; ctx.stroke(); }
    }

    // Axes at the output origin, in Desmos series colours.
    const len = Math.max(m.axis, m.r) * 1.15;
    const o = [0, 0, 0], e = [0, 0, 0];
    project(-m.ox, -m.oy, -m.oz, o);
    const axes = [
      ['x', len, 0, 0, '#c74440'],
      ['y', 0, len, 0, '#388c46'],
      ['z', 0, 0, len, '#2d70b3']
    ];
    ctx.lineWidth = 1.5;
    ctx.font = '600 12px ' + (css.fontFamily || 'sans-serif');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const ax of axes) {
      project(ax[1] - m.ox, ax[2] - m.oy, ax[3] - m.oz, e);
      ctx.strokeStyle = ax[4]; ctx.fillStyle = ax[4];
      ctx.globalAlpha = 0.9;
      ctx.beginPath(); ctx.moveTo(o[0], o[1]); ctx.lineTo(e[0], e[1]); ctx.stroke();
      ctx.globalAlpha = 1;
      const dx = e[0] - o[0], dy = e[1] - o[1], dl = Math.hypot(dx, dy) || 1;
      ctx.fillText(ax[0], e[0] + dx / dl * 10, e[1] + dy / dl * 10);
    }
  };

  global.S2D = Object.assign(global.S2D || {}, { Viewer });
})(typeof globalThis !== 'undefined' ? globalThis : window);
