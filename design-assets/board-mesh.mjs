/**
 * Turns a KiCad board file into the small mesh the home page draws live.
 *
 *   node design-assets/board-mesh.mjs [board-name]
 *
 * Reads circuit-projects/<board>/<board>.kicad_pcb directly (no KiCad needed)
 * and writes public/assets/showcase/<board>.mesh: the outline, four copper
 * layers, pads, vias, and silkscreen exactly where the layout puts them, plus
 * simplified package bodies, the two-piece enclosure and a baked shadow map. The output is
 * committed, so the site build does not run this script.
 *
 * File layout (little-endian, then gzipped):
 *   u32 magic 'PCB4', u32 vertex count, u32 index count, u32 map width, u32 map height
 *   f32 board width (mm), f32 board height (mm), f32 units per mm
 *   vertices: i16 x, i16 y, i16 z, u8 material | layer << 4, u8 occlusion
 *   indices:  u32 each
 *   plane masks follow the shadow map at 2x width and height (RGB = L4, L3, L2)
 *   shadow map: u8 key-light visibility, u8 sky visibility per texel
 *   palette at end: 28 RGB triplets in linear light and 28 finish pairs, all f32
 */
import sharp from 'sharp';
import { enclosure } from './enclosure.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const name = process.argv[2] ?? 'spectra';
const source = readFileSync(join(ROOT, 'circuit-projects', name, `${name}.kicad_pcb`), 'utf8');

// ---------- S-expressions ----------
function parse(text) {
  let i = 0;
  const read = () => {
    const list = [];
    for (;;) {
      const c = text[i];
      if (c === undefined) return list;
      if (c === '(') { i++; list.push(read()); }
      else if (c === ')') { i++; return list; }
      else if (c === '"') {
        let s = ''; i++;
        while (text[i] !== '"') { if (text[i] === '\\') i++; s += text[i++]; }
        i++; list.push(s);
      } else if (/\s/.test(c)) i++;
      else { let s = ''; while (!/[\s()]/.test(text[i])) s += text[i++]; list.push(s); }
    }
  };
  return read()[0];
}
const board = parse(source);
const all = (node, key) => node.filter((n) => Array.isArray(n) && n[0] === key);
const one = (node, key) => all(node, key)[0];
const nums = (node, key) => (one(node, key) ?? []).slice(1).map(Number);
const layerOf = (node) => one(node, 'layer')?.[1];

// ---------- materials and layers ----------
export const MAT = { fr4: 0, mask: 1, trace: 2, copper: 3, gold: 4, silk: 5, plastic: 6, chip: 7, tin: 8, ceramic: 9, hole: 10, mark: 11, lens: 12, led: 13, pico: 14, jack: 15, power: 4 };
const LAYER = { back: 0, power: 1, ground: 2, front: 3, silk: 3, passives: 4, pixels: 5, control: 6 };
const UNITS = 300; // per mm

const verts = []; // [x, y, z, mat, layer, ao]
const indices = [];
const V = (x, y, z, mat, layer, ao = 1) => verts.push([x, y, z, mat, layer, ao]) - 1;
const tri = (a, b, c) => indices.push(a, b, c);
const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };

/** A flat convex polygon at height z. */
function flat(points, z, mat, layer, ao = 1) {
  const ids = points.map(([x, y]) => V(x, y, z, mat, layer, ao));
  for (let k = 1; k < ids.length - 1; k++) tri(ids[0], ids[k], ids[k + 1]);
}
/** A convex polygon pulled from z0 up to z1, with its own side walls. */
function prism(points, z0, z1, top, side, layer, aoLow = 1) {
  flat(points, z1, top, layer);
  flat(points, z0, side, layer, aoLow);
  for (let k = 0; k < points.length; k++) {
    const [ax, ay] = points[k];
    const [bx, by] = points[(k + 1) % points.length];
    quad(V(ax, ay, z0, side, layer, aoLow), V(bx, by, z0, side, layer, aoLow), V(bx, by, z1, side, layer), V(ax, ay, z1, side, layer));
  }
}
const rot = ([x, y], deg) => {
  const a = (deg * Math.PI) / 180;
  return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
};
const rect = (cx, cy, w, h, deg = 0) =>
  [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map((p) => { const [x, y] = rot(p, deg); return [cx + x, cy + y]; });
function roundRect(cx, cy, w, h, r, deg = 0, steps = 3) {
  const pts = [];
  const corners = [[w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, 90], [-w / 2 + r, -h / 2 + r, 180], [w / 2 - r, -h / 2 + r, 270]];
  for (const [x, y, start] of corners) {
    for (let s = 0; s <= steps; s++) {
      const a = ((start + (90 * s) / steps) * Math.PI) / 180;
      const [px, py] = rot([x + r * Math.cos(a), y + r * Math.sin(a)], deg);
      pts.push([cx + px, cy + py]);
    }
  }
  return pts;
}
const circle = (cx, cy, r, n = 20) => Array.from({ length: n }, (_, k) => [cx + r * Math.cos((2 * Math.PI * k) / n), cy + r * Math.sin((2 * Math.PI * k) / n)]);
/** A flat band between two closed outlines with the same number of points. */
function band(outer, inner, z, mat, layer) {
  const o = outer.map(([x, y]) => V(x, y, z, mat, layer));
  const n = inner.map(([x, y]) => V(x, y, z, mat, layer));
  for (let k = 0; k < o.length; k++) { const j = (k + 1) % o.length; quad(o[k], o[j], n[j], n[k]); }
}
/** A line with round ends, flat at height z. */
function stroke([ax, ay], [bx, by], width, z, mat, layer, cap = 4) {
  const r = width / 2;
  const len = Math.hypot(bx - ax, by - ay);
  const dir = len > 1e-9 ? Math.atan2(by - ay, bx - ax) : 0;
  const pts = [];
  for (let k = 0; k <= cap; k++) { const a = dir - Math.PI / 2 + (Math.PI * k) / cap; pts.push([bx + r * Math.cos(a), by + r * Math.sin(a)]); }
  for (let k = 0; k <= cap; k++) { const a = dir + Math.PI / 2 + (Math.PI * k) / cap; pts.push([ax + r * Math.cos(a), ay + r * Math.sin(a)]); }
  flat(pts, z, mat, layer);
}

// ---------- board frame: millimetres, origin at the board centre, y up, top copper at z = 0 ----------
const edges = all(board, 'gr_line').filter((g) => layerOf(g) === 'Edge.Cuts');
const ex = edges.flatMap((g) => [nums(g, 'start')[0], nums(g, 'end')[0]]);
const ey = edges.flatMap((g) => [nums(g, 'start')[1], nums(g, 'end')[1]]);
const [x0, x1, y0, y1] = [Math.min(...ex), Math.max(...ex), Math.min(...ey), Math.max(...ey)];
const W = x1 - x0;
const H = y1 - y0;
const T = nums(one(board, 'general'), 'thickness')[0] ?? 1.6;
const P = ([x, y]) => [x - (x0 + x1) / 2, (y0 + y1) / 2 - y];
/** A point in a footprint's own frame, placed on the board. KiCad angles turn anticlockwise on a y-down sheet. */
const place = (fp, [lx, ly]) => {
  const [fx, fy, deg = 0] = nums(fp, 'at');
  const a = (deg * Math.PI) / 180;
  return P([fx + lx * Math.cos(a) + ly * Math.sin(a), fy - lx * Math.sin(a) + ly * Math.cos(a)]);
};

const Z = { trace: 0.012, silk: 0.022, pad: 0.032 };
const occluders = []; // boxes that cast shadows: {cx, cy, w, h, deg, z0, z1}

// KiCad saves items in UUID order. Reconstruct this convex outline in winding order.
const outline = edges.map(l=>P(nums(l,'start'))).sort((a,b)=>Math.atan2(a[1],a[0])-Math.atan2(b[1],b[0]));
// Split the 1.6 mm body into four illustrative slices. Each slice owns a copper
// layer. Keep the top mask, silkscreen and pads together on the signal layer.
const heights = [-T+.04,-1.1,-.5,0];
for (let i=0;i<4;i++) {
  prism(outline,heights[i-1]??-T,heights[i],MAT.mask,MAT.fr4,i);
}
for (const g of all(board,'gr_circle')) {
  const [x,y] = P(nums(g,'center'));
  const r = Math.abs(P(nums(g,'end'))[0]-x);
  if(layerOf(g)==='Edge.Cuts'){
    heights.forEach((z,i)=>flat(circle(x,y,r),z+.012,MAT.hole,i));
  } else band(circle(x,y,r+.11),circle(x,y,r-.11),Z.silk,MAT.silk,LAYER.silk);
}
for (const line of all(board,'gr_line').filter(l=>layerOf(l)==='F.SilkS')) {
  stroke(P(nums(line,'start')),P(nums(line,'end')),nums(one(line,'stroke'),'width')[0],Z.silk,MAT.silk,LAYER.silk,2);
}

// tracks and vias
for (const s of all(board, 'segment')) {
  const front = layerOf(s) === 'F.Cu';
  stroke(P(nums(s, 'start')), P(nums(s, 'end')), nums(s, 'width')[0], front ? Z.trace : -T - 0.03, front ? MAT.trace : MAT.copper, front ? LAYER.front : LAYER.back);
}
for (const v of all(board, 'via')) {
  const [cx, cy] = P(nums(v, 'at'));
  const [size] = nums(v, 'size');
  const [drill] = nums(v, 'drill');
  for (let i=0;i<3;i++) {
    flat(circle(cx,cy,size/2,8),heights[i]+.012,MAT.trace,i);
    flat(circle(cx,cy,drill/2,8),heights[i]+.02,MAT.hole,i);
  }
  band(circle(cx, cy, size / 2, 14), circle(cx, cy, drill / 2, 14), Z.trace + 0.004, MAT.trace, LAYER.front);
  flat(circle(cx, cy, drill / 2, 14), Z.trace + 0.002, MAT.hole, LAYER.front);
}

// ---------- silkscreen text, in KiCad's stroke font ----------
// Glyphs for the characters this board uses, from the NewStroke font KiCad
// draws silkscreen with. Each pair of characters is a point, offset from 'R'.
const GLYPHS = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'newstroke-ascii.json'), 'utf8'));
function text(string, [cx, cy], size, thickness, deg, layer = LAYER.silk,z = Z.silk,mat = MAT.silk) {
  const scale = size / 21;
  const glyphs = [...string].map((ch) => GLYPHS[ch.charCodeAt(0) - 32] ?? GLYPHS[0]);
  const code = (g, k) => g.charCodeAt(k) - 82;
  const width = glyphs.reduce((n, g) => n + (code(g, 1) - code(g, 0)) * scale, 0);
  let pen = -width / 2;
  for (const g of glyphs) {
    const left = code(g, 0);
    let last = null;
    for (let k = 2; k < g.length; k += 2) {
      if (g[k] === ' ' && g[k + 1] === 'R') { last = null; continue; }
      // y runs down in the font; the text is centred on the middle of a capital
      const local = [pen + (code(g, k) - left) * scale, -((code(g, k + 1) - 10) * scale + size / 2 + size * 0.05)];
      const [rx, ry] = rot(local, deg);
      const point = [cx + rx, cy + ry];
      if (last) stroke(last, point, thickness, z, mat, layer, 2);
      last = point;
    }
    pen += (code(g, 1) - left) * scale;
  }
}
for (const t of all(board, 'gr_text').filter((g) => layerOf(g) === 'F.SilkS')) {
  const [x, y, deg = 0] = nums(t, 'at');
  const font = one(one(t, 'effects'), 'font');
  text(t[1], P([x, y]), nums(font, 'size')[1], nums(font, 'thickness')[0], deg);
}

// ---------- footprints: pads, outlines, reference text, and a body per package ----------
let partLayer;
const box = (cx, cy, w, h, deg, z0, z1, mat, cast = true, aoLow = 0.62) => {
  prism(rect(cx, cy, w, h, deg), z0, z1, mat, mat, partLayer, aoLow);
  if (cast) occluders.push({ cx, cy, w, h, deg, z0, z1 });
};
function chip(fp, length, width, height, body, cap) {
  const [, , deg = 0] = nums(fp, 'at');
  const at = (lx) => place(fp, [lx, 0]);
  const mid = at(0);
  box(mid[0], mid[1], length - 2 * cap, width, deg, 0.04, height, body);
  for (const side of [-1, 1]) {
    const [x, y] = at((side * (length - cap)) / 2);
    box(x, y, cap, width + 0.02, deg, 0.035, height + 0.015, MAT.tin);
  }
}
// Dimensions in mm. Package bodies are illustrative, with pads and origins from KiCad.
const partPrism = (pts,z0,z1,top,side=top)=>prism(pts,z0,z1,top,side,partLayer,.57);
const disc = (x,y,r,z,m)=>flat(circle(x,y,r,20),z,m,partLayer);
const bodies = {
  R0603: fp => chip(fp,1.6,.8,.5,MAT.chip,.3),
  C0603: fp => chip(fp,1.6,.8,.85,MAT.ceramic,.3),
  Probe: () => {},
  Pixel(fp) {
    const [x,y]=place(fp,[0,0]);
    const sq=rect(x,y,5,5);
    sq.splice(3,1,[x-1.65,y+2.5],[x-2.5,y+1.65]);
    partPrism(sq,.08,1.43,MAT.led,MAT.plastic);
    partPrism(circle(x,y,2.18,16),1.44,1.61,MAT.lens,MAT.led);
    for (const dx of [-2.65,2.65]) for(const dy of [-1.6,1.6]) box(x+dx,y+dy,.46,1.22,0,.06,.61,MAT.tin,false);
    occluders.push({cx:x,cy:y,w:5,h:5,z1:1.6});
  },
  SOIC20(fp) {
    const [x,y]=place(fp,[0,0]);
    box(x,y,7.52,12.83,0,.2,2.4,MAT.chip);
    partPrism(roundRect(x,y,7.15,12.5,.35),2.4,2.57,MAT.chip);
    disc(x-2.4,y+5.2,.44,2.58,MAT.mark);
    for (const pad of all(fp,'pad')){
      const [px,py]=place(fp,nums(pad,'at'));
      const s=Math.sign(px-x);
      box(x+s*4.26,py,1.15,.43,0,.95,1.15,MAT.tin,false);
      box(x+s*4.81,py,.24,.43,0,.1,1.15,MAT.tin,false);
      box(x+s*5.38,py,1.18,.43,0,.05,.24,MAT.tin,false);
    }
    text('AHCT245',[x,y],1,.135,90,partLayer,2.59,MAT.mark);
  },
  Bulk(fp){
    const [x,y]=place(fp,[0,0]);
    for(const dx of [-1.75,1.75])box(x+dx,y,.55,.55,0,-2.4,.9,MAT.tin,false);
    partPrism(circle(x,y,4,32),.25,10.2,MAT.chip);
    partPrism(circle(x,y,3.95,32),10.2,10.52,MAT.tin);
    band(circle(x,y,4,32),circle(x,y,3.57,32),10.54,MAT.plastic,partLayer);
    disc(x,y,3.25,10.56,MAT.tin);
    for (const a of [35,-55])flat(rect(x,y,5.9,.17,a),10.61,MAT.mark,partLayer);
    for(let i=-3;i<3;i++){
      const pt=(i,z)=>[x+4.02*Math.cos(i*.18),y+4.02*Math.sin(i*.18),z,MAT.tin,partLayer];
      quad(V(...pt(i,.42)),V(...pt(i+1,.42)),V(...pt(i+1,10)),V(...pt(i,10)));
    }
    occluders.push({cx:x,cy:y,w:7.3,h:7.3,z1:10.5});
  },
  Power(fp) {
    const [x,y]=place(fp,[0,0]);
    for(const d of [-2.54,2.54]){
      box(x+d,y,4.99,8.1,0,.1,8.55,MAT.jack);
      partPrism(circle(x+d,y-.5,1.98),8.56,8.63,MAT.hole);
      partPrism(circle(x+d,y-.5,1.64),8.64,8.85,MAT.tin);
      flat(rect(x+d,y-.5,3.2,.38,d*12),8.86,MAT.mark,partLayer);
      box(x+d,y+4.1,3.33,.18,0,1.2,5.8,MAT.hole,false);
      box(x+d,y+4.22,2.5,.15,0,1.7,2.45,MAT.gold,false);
      box(x+d,y,.95,.95,0,-3,.25,MAT.tin,false);
    }
  },
  Encoder(fp) {
    // PEC11R, board mounted. The two ground stakes sit in plated slots.
    const [x,y]=place(fp,[0,0]);
    partPrism(roundRect(x,y,12.5,13.4,1),.08,4.7,MAT.plastic);
    partPrism(roundRect(x,y,12.5,13.4,.86),4.7,6.5,MAT.tin,MAT.mark);
    for(const pad of all(fp,'pad')) {
      const [px,py]=place(fp,nums(pad,'at'));
      const stake=pad[3]==='oval';
      box(px,py,stake?.55:.8,stake?1.9:.36,0,-3.7,stake?6.48:2.8,MAT.tin,false);
      if(!stake) box(px,(py+y)/2,.8,Math.abs(py-y),0,2.25,2.8,MAT.tin,false);
    }
    for(const dx of [-4.4,4.4]) for(const dy of [-5,5]) disc(x+dx,y+dy,.53,6.52,MAT.mark);
    const ring=(r,lo,hi,mat)=>partPrism(circle(x,y,r,48),lo,hi,mat);
    ring(4.8,6.5,6.95,MAT.mark);
    ring(3.4,6.95,11.5,MAT.tin);
    for(let i=0;i<9;i++) ring(3.5,7+i*.5,7.22+i*.5,MAT.tin);
    ring(3,11.5,14.5,MAT.tin);
    // Cut the last 7 mm to a D profile, aligned with the index at rest.
    const shaft=circle(x,y,3,48).filter(([u,v])=>.8660254*(v-y)-.5*(u-x)<=1.5001);
    partPrism(shaft,14.5,21.5,MAT.tin);
    occluders.push({cx:x,cy:y,w:12.5,h:13.4,z1:6.5});
  },
  Pico(fp) {
    const [x,y]=place(fp,[0,0]);
    // Separate module on two strips of 2.54 mm headers, USB facing the board edge.
    for (const s of [-1,1]) box(x+8.89*s,y,2.42,50.8,0,0,2.54,MAT.plastic);
    partPrism(roundRect(x,y,21,51,1.1),2.54,3.54,MAT.pico,MAT.fr4);
    for (const pad of all(fp,'pad')){
      const [px,py]=place(fp,nums(pad,'at'));
      disc(px,py,1.01,3.58,MAT.gold);
      partPrism(circle(px,py,.64,8),3.59,3.95,MAT.tin);
      box(px,py,.62,.62,0,-2.8,4.9,MAT.gold,false);
    }
    const block=(dx,dy,w,h,height,m,rot=0)=>box(x+dx,y+dy,w,h,rot,3.56,3.56+height,m,false);
    block(0,0,7.1,7.1,1.14,MAT.chip,45);
    disc(x-3.56,y,.22,4.73,MAT.silk);
    text('RP2040',[x,y],.74,.11,45,partLayer,4.73,MAT.mark);
    for (let i=0;i<14;i++) for(const a of [45,135,225,315]){
      const [dx,dy]=rot([3.64,(i-6.5)*.45],a);
      block(dx,dy,.25,.21,.4,MAT.tin,a);
    }
    for(const [dx,dy,w,h] of [[-2,-8,3.3,4],[4.48,-15.45,3,3],[-3.9,-16,3,2.7],[3.8,8,2.7,3.2]]) {
      block(dx,dy,w,h,1.4,MAT.chip);
      for(const s of [-1,1]) for(let i=-1.5;i<=1.5;i++)block(dx+s*(w/2+.41),dy+i*.7,.8,.35,.5,MAT.tin);
    }
    block(0,-23.65,7.45,5.8,2.6,MAT.tin);
    block(0,-26.57,6.48,.1,2.0,MAT.hole);
    block(0,-26.68,4.7,.1,.9,MAT.mark);
    for(const dx of [-1.8,1.8])block(dx,-24.5,.95,1.45,2.64,MAT.mark);
    block(.8,-15,3,3,1.72,MAT.tin);
    partPrism(circle(x+.8,y-15,1.18),5.31,5.93,MAT.silk);
    block(-2.5,8,3.5,2.8,1.3,MAT.tin);
    for (const dx of [-5.7,5.7]) for (const dy of [-23.3,23.3]){
      disc(x+dx,y+dy,1.56,3.62,MAT.gold);
      disc(x+dx,y+dy,1.08,3.66,MAT.hole);
    }
    for (const dx of [-5.95,5.95]) for(let i=0;i<22;i++){
      const dy=-20+i*1.83;
      if (i%5===3)continue;
      block(dx,dy,1.47,.79,.76,i%3===2?MAT.chip:MAT.ceramic);
      for(const s of [-1,1])block(dx+.65*s,dy,.33,.81,.79,MAT.tin);
    }
    for(const dx of [-2.54,0,2.54])disc(x+dx,y+23.9,.94,3.62,MAT.gold);
    text('PICO',[x,y+17],1.9,.28,180,partLayer,3.65);
    text('SWD',[x,y+21],.87,.15,180,partLayer,3.65);
    occluders.push({cx:x,cy:y,w:21,h:51,z1:4.2});
  },
};
for (const fp of all(board, 'footprint')) {
  const pkg = fp[1].split(':')[1];
  const [, , fdeg = 0] = nums(fp, 'at');
  for (const pad of all(fp, 'pad')) {
    const [kind, shape] = [pad[2], pad[3]];
    const [lx, ly, pdeg = fdeg] = nums(pad, 'at');
    const [cx, cy] = place(fp, [lx, ly]);
    const [w, h] = nums(pad, 'size');
    if (kind === 'smd') {
      const ratio = nums(pad, 'roundrect_rratio')[0] ?? 0;
      flat(ratio ? roundRect(cx, cy, w, h, Math.min(w, h) * ratio, pdeg) : rect(cx,cy,w,h,pdeg), Z.pad, MAT.gold, LAYER.front);
    } else {
      const [drill,dw,dh] = nums(pad, 'drill');
      const n = 24;
      const slot = one(pad,'drill')[1]==='oval';
      const hole = slot ? roundRect(cx,cy,dw,dh,dw/2,pdeg,5) : circle(cx, cy, drill / 2, n);
      // a square pad meets its round hole point for point along rays from the centre
      const outer = shape === 'rect'
        ? hole.map(([hx, hy]) => { const [ux, uy] = rot([hx - cx, hy - cy], -pdeg); const k = (w / 2) / Math.max(Math.abs(ux), Math.abs(uy)); const [qx, qy] = rot([ux * k, uy * k], pdeg); return [cx + qx, cy + qy]; })
        : slot ? roundRect(cx,cy,w,h,w/2,pdeg,5) : circle(cx, cy, w / 2, n);
      band(outer, hole, Z.pad, MAT.gold, LAYER.front);
      for (let i=0;i<3;i++) {
        band(outer,hole,heights[i]+.024,MAT.gold,i);
        flat(hole,heights[i]+.02,MAT.hole,i);
      }
      flat(hole, Z.pad - 0.004, MAT.hole, LAYER.front);
    }
  }
  for (const line of all(fp, 'fp_line').filter((l) => layerOf(l) === 'F.SilkS')) {
    stroke(place(fp, nums(line, 'start')), place(fp, nums(line, 'end')), nums(one(line, 'stroke'), 'width')[0], Z.silk, MAT.silk, LAYER.silk, 2);
  }
  const ref = all(fp, 'property').find((p) => p[1] === 'Reference' && layerOf(p) === 'F.SilkS' && !one(p, 'hide'));
  if (ref) {
    const [lx, ly, tdeg = 0] = nums(ref, 'at');
    const font = one(one(ref, 'effects'), 'font');
    text(ref[2], place(fp, [lx, ly]), nums(font, 'size')[1], nums(font, 'thickness')[0], tdeg);
  }
  partLayer = pkg === 'Pixel' ? LAYER.pixels
    : ['C0603','R0603'].includes(pkg) ? LAYER.passives : LAYER.control;
  if (bodies[pkg]) bodies[pkg](fp);
  else throw new Error(`No body for package ${pkg}`);
}

const originOf = pkg => place(all(board,'footprint').find(fp=>fp[1]==='Spectra:'+pkg),[0,0]);
const bores = all(board,'gr_circle').filter(g=>layerOf(g)==='Edge.Cuts').map(g=>P(nums(g,'center')));
enclosure({W,H,T,bores,usb:originOf('Pico'),power:originOf('Power'),dial:originOf('Encoder'),
  V,tri,quad,flat,band,prism,circle,roundRect,stroke,text,verts});

// ---------- shadow map: where the parts shade the board, baked once ----------
// Stamp short soft contact shadows and longer key-light shadows in local regions.
const PX=4;
const mapW=W*PX, mapH=H*PX;
const map = new Uint8Array(mapW*mapH*2).fill(255);
for(const b of occluders) {
  const h=b.z1;
  const blur=.25+.105*h;
  const extent=1.6+h;
  for(let j=Math.max(0,Math.floor((b.cy-b.h/2-extent+H/2)*PX));j<Math.min(mapH,(b.cy+b.h/2+extent+H/2)*PX);j++) {
    for(let i=Math.max(0,Math.floor((b.cx-b.w/2-extent+W/2)*PX));i<Math.min(mapW,(b.cx+b.w/2+extent+W/2)*PX);i++){
      const x=(i+.5)/PX-W/2-b.cx,y=(j+.5)/PX-H/2-b.cy;
      const distance=(dx,dy)=>Math.hypot(Math.max(0,Math.abs(x-dx)-b.w/2),Math.max(0,Math.abs(y-dy)-b.h/2));
      const k=(j*mapW+i)*2;
      const d=distance(0,0);
      map[k+1]=Math.min(map[k+1],Math.round(255*(1-.9*Math.exp(-d/(.38+h*.18)))));
      for(let t=0;t<=1;t+=.125) map[k]=Math.min(map[k],Math.round(255*Math.min(1,distance(.57*h*t,-.7*h*t)/blur)));
    }
  }
}

// Rasterize the actual saved KiCad polygons (including clearances) on the same
// board coordinates as the traces. Use 8 texels/mm, y up, for independent pours.
const fills = Buffer.alloc(4*mapW*mapH*3);
for (const [i,layer] of ['B.Cu','In2.Cu','In1.Cu'].entries()) {
  const zones = all(board,'zone').filter(zone=>layerOf(zone)===layer);
  const paths = zones.flatMap(zone=>all(zone,'filled_polygon')).map(poly=>{
    const points=all(one(poly,'pts'),'xy').map(([,x,y])=>[Number(x)-x0,y1-Number(y)].join(','));
    return '<polygon fill-rule="evenodd" points="'+points.join(' ')+'"/>';
  });
  if (!paths.length) throw new Error('Refill and save '+layer+' before generating the mesh');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${mapW*2}" height="${mapH*2}" viewBox="0 0 ${W} ${H}">${paths.join('')}</svg>`;
  const alpha = await sharp(Buffer.from(svg)).ensureAlpha().extractChannel(3).raw().toBuffer();
  for(let j=0;j<alpha.length;j++) fills[3*j+i]=alpha[j];
}

// ---------- write ----------
const head = Buffer.alloc(32);
head.write('PCB4', 0, 'latin1');
head.writeUInt32LE(verts.length, 4);
head.writeUInt32LE(indices.length, 8);
head.writeUInt32LE(mapW, 12);
head.writeUInt32LE(mapH, 16);
head.writeFloatLE(W, 20);
head.writeFloatLE(H, 24);
head.writeFloatLE(UNITS, 28);
const vb = Buffer.alloc(verts.length * 8);
verts.forEach(([x, y, z, mat, layer, ao], k) => {
  vb.writeInt16LE(Math.round(x * UNITS), k * 8);
  vb.writeInt16LE(Math.round(y * UNITS), k * 8 + 2);
  vb.writeInt16LE(Math.round(z * UNITS), k * 8 + 4);
  vb.writeUInt8(mat | (layer << 4), k * 8 + 6);
  vb.writeUInt8(Math.round(ao * 255), k * 8 + 7);
});
const ib = Buffer.from(new Uint32Array(indices).buffer);
/** sRGB colors and finish per material, in the order of MAT in board-mesh.mjs. */
const MATERIALS = [
  // [color, metal 0..1, shininess]
  ['#786245', 0, 8], // FR-4 edge
  ['#101b35', 0, 60], // solder mask
  ['#264379', 0, 60], // copper under the mask
  ['#192d51', 0, 60], // bottom copper, also under its mask
  ['#e8c06a', 1, 80], // gold (ENIG) pads and pins
  ['#f1f1ea', 0, 10], // silkscreen
  ['#1c1d1f', 0, 30], // header plastic
  ['#222426', 0, 22], // package bodies
  ['#c9ced3', 1, 70], // tin terminations and leads
  ['#b48d63', 0, 18], // ceramic capacitor
  ['#0c0d0e', 0, 4], // drilled hole
  ['#55595d', 0, 10], // pin-1 mark
  ['#364358', 0, 36], // diffusers
  ['#8190a0', 0, 15], // pixel body
  ['#087e64', 0, 50], // Pico
  ['#0674ba', 0, 26], // terminal block
  // Enclosure bank. The base and lid reuse the four low material bits.
  ['#323941',0,34], ['#07090c',0,8], ['#16191a',0,6],
  ['#c9c9c5',0,78], ['#dadad8',1,92], ['#1a2024',0,14],
  ['#0c121b',0,110], ['#ff5018',0,46], ['#ff7324',1,68],
  ['#fcfcf0',0,10], ['#d0a662',1,72], ['#737b85',1,38],
];

const palette = new Float32Array([
  ...MATERIALS.flatMap(([c])=> [1,3,5].map(i=>(parseInt(c.slice(i,i+2),16)/255)**2.2)),
  ...MATERIALS.flatMap(([,m,s])=>[m,s]),
]);
const raw = Buffer.concat([head, vb, ib, Buffer.from(map),fills,Buffer.from(palette.buffer)]);
const out = join(ROOT, 'public', 'assets', 'showcase', `${name}.mesh`);
const packed = gzipSync(raw, { level: 9 });
writeFileSync(out, packed);
console.log(`${name}: ${W} x ${H} mm, ${verts.length} vertices, ${indices.length / 3} triangles, map ${mapW} x ${mapH}, ${raw.length} bytes, ${packed.length} gzipped -> ${out}`);
