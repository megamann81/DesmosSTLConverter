/* Runs simplification off the main thread so the page stays responsive. */
importScripts('simplify.js');

self.onmessage = function (e) {
  const d = e.data;
  try {
    const r = self.S2D.simplify(d.positions, d.indices, { targetVertices: d.targetVertices }, function (p) {
      self.postMessage({ id: d.id, progress: p });
    });
    self.postMessage({ id: d.id, done: true, positions: r.positions, indices: r.indices },
      [r.positions.buffer, r.indices.buffer]);
  } catch (err) {
    self.postMessage({ id: d.id, error: String(err && err.message || err) });
  }
};
