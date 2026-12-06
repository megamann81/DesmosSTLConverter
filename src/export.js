/* Turning a mesh into Desmos 3D text, and packing files into a .zip. */
(function (global, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.S2D = Object.assign(global.S2D || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /**
   * Orients, centres and scales a mesh.
   * opts: { up: 'z' | 'y', center: boolean, size: number (0 keeps the original size) }
   * Desmos 3D is z-up. 'y' remaps (x, y, z) to (x, -z, y), which is a rotation, not a mirror.
   */
  function transform(positions, opts) {
    const o = Object.assign({ up: 'z', center: true, size: 0 }, opts);
    const n = positions.length / 3;
    const out = new Float64Array(positions.length);
    for (let i = 0; i < n; i++) {
      const x = positions[3 * i], y = positions[3 * i + 1], z = positions[3 * i + 2];
      if (o.up === 'y') { out[3 * i] = x; out[3 * i + 1] = -z; out[3 * i + 2] = y; }
      else { out[3 * i] = x; out[3 * i + 1] = y; out[3 * i + 2] = z; }
    }
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {
        const v = out[3 * i + k];
        if (v < min[k]) min[k] = v;
        if (v > max[k]) max[k] = v;
      }
    }
    const extent = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]) || 1;
    const scale = o.size > 0 ? o.size / extent : 1;
    const c = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {
        const v = out[3 * i + k] - (o.center ? c[k] : 0);
        out[3 * i + k] = v * scale;
      }
    }
    return out;
  }

  /** Plain decimal text. Never scientific notation: Desmos reads the "e" as Euler's number. */
  function formatNumber(v, decimals) {
    let s = v.toFixed(decimals);
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s === '-0' ? '0' : s;
  }

  /** One `triangle((x,y,z),(x,y,z),(x,y,z))` line per face. */
  function toTriangleLines(positions, indices, decimals) {
    const n = positions.length / 3;
    const pt = new Array(n);
    for (let i = 0; i < n; i++) {
      pt[i] = '(' + formatNumber(positions[3 * i], decimals) + ',' +
        formatNumber(positions[3 * i + 1], decimals) + ',' +
        formatNumber(positions[3 * i + 2], decimals) + ')';
    }
    const lines = [];
    let dropped = 0;
    for (let f = 0; f < indices.length; f += 3) {
      const a = pt[indices[f]], b = pt[indices[f + 1]], c = pt[indices[f + 2]];
      if (a === b || b === c || a === c) { dropped++; continue; } // collapsed by rounding
      lines.push('triangle(' + a + ',' + b + ',' + c + ')');
    }
    return { lines, dropped };
  }

  function chunkLines(lines, size) {
    const per = Math.max(1, Math.floor(size) || 500);
    const out = [];
    for (let i = 0; i < lines.length; i += per) out.push(lines.slice(i, i + per));
    return out;
  }

  /** File list for the importer: triangle_folders/Folder_01/triangles_01.txt, ... */
  function folderFiles(lines, perFile) {
    const chunks = chunkLines(lines, perFile);
    const pad = Math.max(2, String(chunks.length).length);
    const enc = new TextEncoder();
    return chunks.map((chunk, i) => {
      const num = String(i + 1).padStart(pad, '0');
      return {
        name: 'triangle_folders/Folder_' + num + '/triangles_' + num + '.txt',
        data: enc.encode(chunk.join('\n') + '\n')
      };
    });
  }

  let crcTable = null;
  function crc32(bytes) {
    if (!crcTable) {
      crcTable = new Uint32Array(256);
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        crcTable[n] = c >>> 0;
      }
    }
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  /** Minimal uncompressed .zip writer. files: [{ name, data: Uint8Array }] */
  function makeZip(files) {
    const enc = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name);
      const crc = crc32(f.data);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true); // UTF-8 names
      local.setUint16(8, 0, true);      // stored
      local.setUint16(10, 0, true);
      local.setUint16(12, 33, true);    // 1980-01-01
      local.setUint32(14, crc, true);
      local.setUint32(18, f.data.length, true);
      local.setUint32(22, f.data.length, true);
      local.setUint16(26, name.length, true);
      local.setUint16(28, 0, true);
      parts.push(new Uint8Array(local.buffer), name, f.data);

      const cd = new DataView(new ArrayBuffer(46));
      cd.setUint32(0, 0x02014b50, true);
      cd.setUint16(4, 20, true);
      cd.setUint16(6, 20, true);
      cd.setUint16(8, 0x0800, true);
      cd.setUint16(10, 0, true);
      cd.setUint16(12, 0, true);
      cd.setUint16(14, 33, true);
      cd.setUint32(16, crc, true);
      cd.setUint32(20, f.data.length, true);
      cd.setUint32(24, f.data.length, true);
      cd.setUint16(28, name.length, true);
      cd.setUint32(42, offset, true);
      central.push(new Uint8Array(cd.buffer), name);

      offset += 30 + name.length + f.data.length;
    }
    let cdSize = 0;
    for (const p of central) cdSize += p.length;
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true);
    end.setUint32(16, offset, true);
    const all = parts.concat(central, [new Uint8Array(end.buffer)]);
    let total = 0;
    for (const p of all) total += p.length;
    const out = new Uint8Array(total);
    let o = 0;
    for (const p of all) { out.set(p, o); o += p.length; }
    return out;
  }

  return { transform, formatNumber, toTriangleLines, chunkLines, folderFiles, makeZip, crc32 };
});
