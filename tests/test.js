/* Run with: node tests/test.js */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadStl } = require('../src/stl.js');
const { simplify } = require('../src/simplify.js');
const X = require('../src/export.js');

let failures = 0;
function test(name, fn) {
  try { fn(); console.log('  ok   ' + name); }
  catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e)); }
}

// ---- helpers: build meshes and STL files -----------------------------------
function uvSphere(rings, segs, r) {
  const pos = [0, 0, r], idx = [];
  for (let i = 1; i < rings; i++) {
    const th = Math.PI * i / rings;
    for (let j = 0; j < segs; j++) {
      const ph = 2 * Math.PI * j / segs;
      pos.push(r * Math.sin(th) * Math.cos(ph), r * Math.sin(th) * Math.sin(ph), r * Math.cos(th));
    }
  }
  pos.push(0, 0, -r);
  const top = 0, bot = (pos.length / 3) - 1;
  const ring = (i, j) => 1 + (i - 1) * segs + (j % segs);
  for (let j = 0; j < segs; j++) idx.push(top, ring(1, j), ring(1, j + 1));
  for (let i = 1; i < rings - 1; i++)
    for (let j = 0; j < segs; j++) {
      idx.push(ring(i, j), ring(i + 1, j), ring(i + 1, j + 1));
      idx.push(ring(i, j), ring(i + 1, j + 1), ring(i, j + 1));
    }
  for (let j = 0; j < segs; j++) idx.push(bot, ring(rings - 1, j + 1), ring(rings - 1, j));
  return { pos, idx };
}
function grid(n, size) { // open flat sheet with a gentle bump
  const pos = [], idx = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const x = (i / n - 0.5) * size, y = (j / n - 0.5) * size;
    pos.push(x, y, 0.3 * Math.sin(x) * Math.cos(y));
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
    idx.push(a, b, d, a, d, c);
  }
  return { pos, idx };
}
function toBinaryStl(m) {
  const F = m.idx.length / 3;
  const buf = new ArrayBuffer(84 + 50 * F);
  const dv = new DataView(buf);
  dv.setUint32(80, F, true);
  let o = 84;
  for (let f = 0; f < F; f++) {
    o += 12;
    for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++, o += 4) dv.setFloat32(o, m.pos[3 * m.idx[3 * f + k] + c], true);
    o += 2;
  }
  return buf;
}
function toAsciiStl(m) {
  let s = 'solid test\n';
  for (let f = 0; f < m.idx.length; f += 3) {
    s += 'facet normal 0 0 0\n outer loop\n';
    for (let k = 0; k < 3; k++) s += '  vertex ' + [0, 1, 2].map(c => m.pos[3 * m.idx[f + k] + c].toExponential(6)).join(' ') + '\n';
    s += ' endloop\nendfacet\n';
  }
  return new TextEncoder().encode(s + 'endsolid test\n').buffer;
}
function edgeStats(idx) {
  const m = new Map();
  for (let f = 0; f < idx.length; f += 3) for (let k = 0; k < 3; k++) {
    const a = idx[f + k], b = idx[f + (k + 1) % 3];
    const key = Math.min(a, b) + '_' + Math.max(a, b);
    m.set(key, (m.get(key) || 0) + 1);
  }
  let boundary = 0, over = 0;
  for (const c of m.values()) { if (c === 1) boundary++; if (c > 2) over++; }
  return { edges: m.size, boundary, over };
}

// ---- parsing -----------------------------------------------------------------
console.log('parsing');
const sphere = uvSphere(60, 120, 1); // ~14k faces
test('binary STL welds to the original vertex count', () => {
  const m = loadStl(toBinaryStl(sphere));
  assert.strictEqual(m.positions.length / 3, sphere.pos.length / 3);
  assert.strictEqual(m.indices.length / 3, sphere.idx.length / 3);
});
test('ASCII STL parses to the same mesh', () => {
  const m = loadStl(toAsciiStl(uvSphere(10, 20, 1)));
  assert.strictEqual(m.indices.length / 3, uvSphere(10, 20, 1).idx.length / 3);
  assert.strictEqual(m.positions.length / 3, uvSphere(10, 20, 1).pos.length / 3);
});
test('garbage input is rejected with a clear message', () => {
  assert.throws(() => loadStl(new TextEncoder().encode('hello world, not an stl').buffer), /No triangles/);
});

// ---- simplification -----------------------------------------------------------
console.log('simplification');
test('closed sphere reaches the vertex target and stays a closed surface', () => {
  const m = loadStl(toBinaryStl(sphere));
  const r = simplify(m.positions, m.indices, { targetVertices: 500 });
  const nv = r.positions.length / 3, nf = r.indices.length / 3;
  assert.ok(nv <= 505 && nv >= 480, 'vertices ' + nv);
  const e = edgeStats(r.indices);
  assert.strictEqual(e.boundary, 0, 'no holes opened');
  assert.strictEqual(e.over, 0, 'no non-manifold edges');
  assert.strictEqual(nv - e.edges + nf, 2, 'Euler characteristic of a sphere');
});
test('simplified sphere stays on the sphere and faces point outwards', () => {
  const m = loadStl(toBinaryStl(sphere));
  const r = simplify(m.positions, m.indices, { targetVertices: 300 });
  let worst = 0;
  for (let i = 0; i < r.positions.length; i += 3)
    worst = Math.max(worst, Math.abs(Math.hypot(r.positions[i], r.positions[i + 1], r.positions[i + 2]) - 1));
  assert.ok(worst < 0.05, 'max radial error ' + worst);
  let inward = 0;
  for (let f = 0; f < r.indices.length; f += 3) {
    const [a, b, c] = [0, 1, 2].map(k => r.indices[f + k] * 3);
    const p = r.positions;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * (p[a] + p[b] + p[c]) + ny * (p[a + 1] + p[b + 1] + p[c + 1]) + nz * (p[a + 2] + p[b + 2] + p[c + 2]) < 0) inward++;
  }
  assert.strictEqual(inward, 0, inward + ' flipped faces');
});
test('open sheet keeps its outline', () => {
  const g = grid(40, 10);
  const m = loadStl(toBinaryStl(g));
  const before = edgeStats(m.indices).boundary;
  const r = simplify(m.positions, m.indices, { targetVertices: 200 });
  const e = edgeStats(r.indices);
  assert.ok(e.boundary > 0 && e.boundary <= before);
  let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
  for (let i = 0; i < r.positions.length; i += 3) {
    minx = Math.min(minx, r.positions[i]); maxx = Math.max(maxx, r.positions[i]);
    miny = Math.min(miny, r.positions[i + 1]); maxy = Math.max(maxy, r.positions[i + 1]);
  }
  assert.ok(Math.abs(minx + 5) < 1e-3 && Math.abs(maxx - 5) < 1e-3 && Math.abs(miny + 5) < 1e-3 && Math.abs(maxy - 5) < 1e-3, 'corners kept');
  assert.strictEqual(e.over, 0);
});
test('triangle target works too', () => {
  const m = loadStl(toBinaryStl(sphere));
  const r = simplify(m.positions, m.indices, { targetFaces: 1000 });
  const nf = r.indices.length / 3;
  assert.ok(nf <= 1004 && nf >= 950, 'faces ' + nf);
});
test('asking for more than exists returns the mesh unchanged', () => {
  const m = loadStl(toBinaryStl(uvSphere(10, 20, 1)));
  const r = simplify(m.positions, m.indices, { targetVertices: 100000 });
  assert.strictEqual(r.indices.length, m.indices.length);
});
test('very low targets stop at a valid closed shape', () => {
  const m = loadStl(toBinaryStl(sphere));
  const r = simplify(m.positions, m.indices, { targetVertices: 4 });
  const e = edgeStats(r.indices);
  assert.ok(r.indices.length / 3 >= 4);
  assert.strictEqual(e.boundary, 0);
});
test('speed: 200k triangles down to 2k vertices', () => {
  const big = uvSphere(316, 316, 1);
  const m = loadStl(toBinaryStl(big));
  const t = Date.now();
  const r = simplify(m.positions, m.indices, { targetVertices: 2000 });
  const ms = Date.now() - t;
  console.log('       ' + (m.indices.length / 3) + ' faces -> ' + (r.indices.length / 3) + ' in ' + ms + ' ms');
  assert.ok(r.positions.length / 3 <= 2010);
});

// ---- export -------------------------------------------------------------------
console.log('export');
test('number formatting never produces scientific notation or -0', () => {
  assert.strictEqual(X.formatNumber(-0.0004, 3), '0');
  assert.strictEqual(X.formatNumber(1.5, 3), '1.5');
  assert.strictEqual(X.formatNumber(2, 3), '2');
  assert.strictEqual(X.formatNumber(0.00001, 6), '0.00001');
  assert.ok(!/e/i.test(X.formatNumber(1e-9, 12)));
});
test('lines match the importer format', () => {
  const m = loadStl(toBinaryStl(uvSphere(10, 20, 1)));
  const p = X.transform(m.positions, { size: 10 });
  const { lines } = X.toTriangleLines(p, m.indices, 3);
  const re = /^triangle\(\((-?\d+(\.\d+)?,){2}-?\d+(\.\d+)?\),\((-?\d+(\.\d+)?,){2}-?\d+(\.\d+)?\),\((-?\d+(\.\d+)?,){2}-?\d+(\.\d+)?\)\)$/;
  assert.ok(lines.length > 0 && lines.every(l => re.test(l)));
});
test('size and centering', () => {
  const m = loadStl(toBinaryStl(uvSphere(10, 20, 3)));
  const p = X.transform(m.positions, { size: 10, center: true });
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < p.length; i++) { mn = Math.min(mn, p[i]); mx = Math.max(mx, p[i]); }
  assert.ok(Math.abs(mx - 5) < 1e-9 || Math.abs(mx + mn) < 1e-9);
  const sizeZ = (() => { let a = Infinity, b = -Infinity; for (let i = 2; i < p.length; i += 3) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); } return b - a; })();
  assert.ok(Math.abs(sizeZ - 10) < 1e-9, 'longest side is 10');
});
test('Y-up remap is a rotation: the old +Y becomes +Z', () => {
  const p = X.transform(new Float64Array([0, 1, 0, 0, 0, 1]), { up: 'y', center: false });
  assert.deepStrictEqual(Array.from(p, v => v + 0), [0, 0, 1, 0, -1, 0]); // + 0 turns -0 into 0
});
test('rounding that collapses a triangle drops it', () => {
  const r = X.toTriangleLines(new Float64Array([0, 0, 0, 0.0001, 0, 0, 1, 1, 1]), new Uint32Array([0, 1, 2]), 2);
  assert.strictEqual(r.lines.length, 0);
  assert.strictEqual(r.dropped, 1);
});
test('zip is valid and folder layout matches the importer', () => {
  const lines = Array.from({ length: 1234 }, (_, i) => 'triangle((0,0,0),(1,0,0),(0,' + i + ',0))');
  const files = X.folderFiles(lines, 500);
  assert.deepStrictEqual(files.map(f => f.name), [
    'triangle_folders/Folder_01/triangles_01.txt',
    'triangle_folders/Folder_02/triangles_02.txt',
    'triangle_folders/Folder_03/triangles_03.txt']);
  const zip = X.makeZip(files);
  const tmp = path.join(os.tmpdir(), 'stl2desmos-test.zip');
  fs.writeFileSync(tmp, zip);
  const out = require('child_process').execSync('python3 -c "import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); print(z.testzip()); print(sum(len(z.read(n).decode().splitlines()) for n in z.namelist()))" ' + tmp).toString().trim().split('\n');
  assert.strictEqual(out[0], 'None');
  assert.strictEqual(out[1], '1234');
});

console.log(failures ? '\n' + failures + ' test(s) failed' : '\nall tests passed');
process.exit(failures ? 1 : 0);
