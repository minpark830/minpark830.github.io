/**
 * The 3D board on the home page is drawn from a mesh built out of the board's
 * KiCad file (design-assets/board-mesh.mjs). These checks catch a mesh that is
 * malformed or no longer matches the layout.
 */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

const raw = gunzipSync(readFileSync('public/assets/showcase/spectra.mesh'));
const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
const nv = view.getUint32(4, true);
const ni = view.getUint32(8, true);
const mapW = view.getUint32(12, true);
const mapH = view.getUint32(16, true);
const pcb = readFileSync('circuit-projects/spectra/spectra.kicad_pcb', 'utf8');

describe('the board mesh', () => {
  it('has the expected header and exactly the bytes it declares', () => {
    expect(raw.subarray(0, 4).toString('latin1')).toBe('PCB2');
    expect(nv).toBeGreaterThan(65_535);
    expect(view.getFloat32(28, true)).toBe(300);
    expect(raw.length).toBe(32 + nv * 8 + ni * 4 + mapW * mapH * 2);
  });

  it('is the size of the KiCad board outline', () => {
    const edges = [...pcb.matchAll(/\(gr_line\s+\(start ([\d.]+) ([\d.]+)\)\s+\(end ([\d.]+) ([\d.]+)\)[\s\S]*?\(layer "Edge\.Cuts"\)/g)];
    const xs = edges.flatMap((m) => [Number(m[1]), Number(m[3])]);
    const ys = edges.flatMap((m) => [Number(m[2]), Number(m[4])]);
    expect(view.getFloat32(20, true)).toBeCloseTo(Math.max(...xs) - Math.min(...xs), 3);
    expect(view.getFloat32(24, true)).toBeCloseTo(Math.max(...ys) - Math.min(...ys), 3);
  });

  it('indexes only vertices that exist, and keeps every vertex on or near the board', () => {
    const indices = new Uint32Array(raw.buffer.slice(raw.byteOffset + 32 + nv * 8, raw.byteOffset + 32 + nv * 8 + ni * 4));
    expect(indices.reduce((m, id) => Math.max(id, m), 0)).toBeLessThan(nv);
    const w = view.getFloat32(20, true);
    const h = view.getFloat32(24, true);
    let maxX = 0, maxY = 0;
    for (let k = 0; k < nv; k++) {
      const x = view.getInt16(32 + k * 8, true) / 300;
      const y = view.getInt16(32 + k * 8 + 2, true) / 300;
      maxX = Math.max(maxX, Math.abs(x));
      maxY = Math.max(maxY, Math.abs(y));
    }
    expect(maxX).toBeLessThanOrEqual(w/2 + .01);
    expect(maxY).toBeLessThanOrEqual(h/2 + 2); // end of USB connector
  });

  it('was built from the current layout, with its parts in place', () => {
    // The mesh holds part bodies (layer 5) for the 288 footprints it was built from.
    // A new footprint means the mesh needs rebuilding: node design-assets/board-mesh.mjs
    const footprints = (pcb.match(/^\(footprint "/gm) ?? []).length;
    const parts = Array.from({ length: nv }, (_, k) => view.getUint8(32 + k * 8 + 6) >> 4).filter((layer) => layer === 5).length;
    expect(footprints).toBe(288);
    expect(pcb.match(/Spectra:Pixel"/g)).toHaveLength(128);
    expect(parts).toBeGreaterThan(1000);
  });
});
