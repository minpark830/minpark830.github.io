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
    expect(raw.subarray(0, 4).toString('latin1')).toBe('PCB4');
    expect(nv).toBeGreaterThan(65_535);
    expect(view.getFloat32(28, true)).toBe(300);
    expect(raw.length).toBe(32 + nv * 8 + ni * 4 + mapW * mapH * (2 + 3*4) + 28*5*4);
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
      if ((view.getUint8(32 + k * 8 + 6) >> 4) >= 7) continue;
      const x = view.getInt16(32 + k * 8, true) / 300;
      const y = view.getInt16(32 + k * 8 + 2, true) / 300;
      maxX = Math.max(maxX, Math.abs(x));
      maxY = Math.max(maxY, Math.abs(y));
    }
    expect(maxX).toBeLessThanOrEqual(w/2 + .01);
    expect(maxY).toBeLessThanOrEqual(h/2 + 2); // end of USB connector
  });

  it('was built from the current layout, with its parts in place', () => {
    const footprints = (pcb.match(/^\s*\(footprint "/gm) ?? []).length;
    const counts = new Uint32Array(9);
    for(let k=0;k<nv;k++) {
      const layer=view.getUint8(32+k*8+6)>>4;
      counts[layer]=(counts[layer]??0)+1;
    }
    expect(footprints).toBe(289);
    expect(pcb.match(/Spectra:Pixel"/g)).toHaveLength(128);
    // Four copper slices followed by passives, RGB pixels and control hardware, then tray and lid.
    expect(counts.every(count => count > 1000)).toBe(true);
  });

  it('clears the board and registers the tray bosses to the four mounting holes', () => {
    const studs:number[][]=[];
    let shaft=0, bore=Infinity, cap=0;
    let front=-Infinity, rear=Infinity, top=-Infinity, floor=-Infinity, wall=Infinity, ceiling=Infinity;
    for(let k=32;k<32+nv*8;k+=8){
      const x=view.getInt16(k,true)/300,y=view.getInt16(k+2,true)/300,z=view.getInt16(k+4,true)/300;
      const meta=view.getUint8(k+6),layer=meta>>4,mat=meta&15;
      const radius=Math.hypot(x+64,y+24.5);
      if(layer===6 && radius<3.6) shaft=Math.max(shaft,z);
      else if(layer<7) top=Math.max(top,z);
      if(layer===8 && z<=15.56 && z>=12) bore=Math.min(bore,radius);
      if(layer===8 && mat===7) cap=Math.max(cap,z);
      if(layer===7 && mat===10) studs.push([x,y,z]);
      if(layer===7 && mat===0){
        front=Math.max(front,x);
        rear=Math.min(rear,y);
        if(z===-4.8) floor=z;
        if(z===9.7 && Math.abs(y)<44) wall=Math.min(wall,Math.abs(x));
      }
      if(layer===8 && Math.abs(x)<103.5 && Math.abs(y)<47) ceiling=Math.min(ceiling,z);
    }
    expect(front).toBe(108.5);
    expect(rear).toBe(-52);
    expect(wall).toBeGreaterThan(103.5);
    expect(floor).toBeLessThan(-3);
    expect(shaft).toBe(21.5);
    expect(bore).toBeCloseTo(4.2,2);
    expect(cap).toBe(23.5);
    expect(ceiling-top).toBeGreaterThan(1.3);
    for(const [x,y] of [[-99.5,43],[-71.5,-43],[99.5,43],[99.5,-43]] as const) {
      expect(studs.filter(([u,v,z])=>z===-1.6 && Math.hypot(u!-x,v!-y)<2)).toHaveLength(64);
    }
  });

  it('includes the saved ground and supply pours with opposite via clearances', () => {
    const zones = pcb.split(/\n\s*\(zone\s/).slice(1);
    expect(zones).toHaveLength(3);
    for(const [i, name] of ['B.Cu', 'In2.Cu', 'In1.Cu'].entries()) {
      const zone=zones.find(s=>s.includes(`(layer "${name}")`));
      expect(zone).toContain(i===1?'(net "/LED_5V")':'(net "/GND")');
      expect(zone).toContain('(filled_polygon');
    }
    const offset = 32 + nv * 8 + ni * 4 + mapW * mapH * 2;
    const sample = (x:number,y:number) => {
      const p=offset + 3 * (Math.floor((94-y)*8)*mapW*2+Math.floor(x*8));
      return [...raw.subarray(p,p+3)];
    };
    expect(sample(100,50)).toEqual([255,255,255]);
    expect(sample(74.05,14.8)).toEqual([255,0,255]);
    expect(sample(77.95,14.8)).toEqual([0,255,0]);
    expect(sample(4,4)).toEqual([0,0,0]);
  });
});
