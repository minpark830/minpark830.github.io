/**
 * Turns a KiCad board file into the small mesh the home page draws live.
 *
 *   node design-assets/board-mesh.mjs [board-name]
 *
 * Reads circuit-projects/<board>/<board>.kicad_pcb directly (no KiCad needed)
 * and writes public/assets/showcase/<board>.mesh: the outline, both copper
 * layers, pads, vias, and silkscreen exactly where the layout puts them, plus
 * simplified bodies for each package and a baked shadow map. The output is
 * committed, so the site build does not run this script.
 *
 * File layout (little-endian, then gzipped):
 *   u32 magic 'PCB1', u32 vertex count, u32 index count, u32 map width, u32 map height
 *   f32 board width (mm), f32 board height (mm), f32 units per mm
 *   vertices: i16 x, i16 y, i16 z, u8 material | layer << 4, u8 occlusion
 *   indices:  u16 each
 *   shadow map: u8 key-light visibility, u8 sky visibility per texel
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const name = process.argv[2] ?? 'current-monitor';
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
export const MAT = { fr4: 0, mask: 1, trace: 2, copper: 3, gold: 4, silk: 5, plastic: 6, chip: 7, tin: 8, ceramic: 9, hole: 10, mark: 11 };
const LAYER = { back: 0, core: 1, front: 2, silk: 3, parts: 4 };
const UNITS = 1000; // per mm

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

// substrate, with the solder mask as its top and bottom faces
prism(rect(0, 0, W, H), -T, 0, MAT.mask, MAT.fr4, LAYER.core);
// the ground pour on the back, drawn as one sheet inside the board edge
flat(rect(0, 0, W - 1.2, H - 1.2), -T - 0.02, MAT.copper, LAYER.back);

// tracks and vias
for (const s of all(board, 'segment')) {
  const front = layerOf(s) === 'F.Cu';
  stroke(P(nums(s, 'start')), P(nums(s, 'end')), nums(s, 'width')[0], front ? Z.trace : -T - 0.03, front ? MAT.trace : MAT.copper, front ? LAYER.front : LAYER.back);
}
for (const v of all(board, 'via')) {
  const [cx, cy] = P(nums(v, 'at'));
  const [size] = nums(v, 'size');
  const [drill] = nums(v, 'drill');
  band(circle(cx, cy, size / 2, 14), circle(cx, cy, drill / 2, 14), Z.trace + 0.004, MAT.trace, LAYER.front);
  flat(circle(cx, cy, drill / 2, 14), Z.trace + 0.002, MAT.hole, LAYER.front);
}

// ---------- silkscreen text, in KiCad's stroke font ----------
// Glyphs for the characters this board uses, from the NewStroke font KiCad
// draws silkscreen with. Each pair of characters is a point, offset from 'R'.
const GLYPHS = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'newstroke-ascii.json'), 'utf8'));
function text(string, [cx, cy], size, thickness, deg, layer = LAYER.silk) {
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
      if (last) stroke(last, point, thickness, Z.silk, MAT.silk, layer, 2);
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
const box = (cx, cy, w, h, deg, z0, z1, mat, cast = true, aoLow = 0.62) => {
  prism(rect(cx, cy, w, h, deg), z0, z1, mat, mat, LAYER.parts, aoLow);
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
const bodies = {
  R_0603_1608Metric: (fp) => chip(fp, 1.6, 0.8, 0.45, MAT.chip, 0.3),
  C_0603_1608Metric: (fp) => chip(fp, 1.6, 0.8, 0.8, MAT.ceramic, 0.35),
  R_2512_6332Metric: (fp) => chip(fp, 6.3, 3.2, 0.6, MAT.chip, 0.6),
  'SOT-23-5': (fp) => {
    const [, , deg = 0] = nums(fp, 'at');
    const [cx, cy] = place(fp, [0, 0]);
    box(cx, cy, 1.6, 2.9, deg, 0.1, 1.2, MAT.chip);
    const [dx, dy] = place(fp, [-0.45, -1.05]);
    flat(circle(dx, dy, 0.16, 10), 1.203, MAT.mark, LAYER.parts);
    for (const pad of all(fp, 'pad')) {
      const [px, py] = nums(pad, 'at');
      const side = Math.sign(px);
      const foot = place(fp, [side * 1.2, py]);
      const knee = place(fp, [side * 0.9, py]);
      box(foot[0], foot[1], 0.6, 0.4, deg, 0.035, 0.17, MAT.tin, false, 1);
      box(knee[0], knee[1], 0.2, 0.4, deg, 0.035, 0.62, MAT.tin, false, 0.8);
    }
  },
};
function header(fp) {
  const [, , deg = 0] = nums(fp, 'at');
  for (const pad of all(fp, 'pad')) {
    const [x, y] = place(fp, nums(pad, 'at'));
    box(x, y, 2.5, 2.5, deg, 0.05, 2.54, MAT.plastic);
    // the pin runs through the board; its chamfered tip is a second, narrower block
    prism(rect(x, y, 0.64, 0.64, deg), -T - 3, 8.3, MAT.gold, MAT.gold, LAYER.parts);
    prism(rect(x, y, 0.4, 0.4, deg), 8.3, 8.6, MAT.gold, MAT.gold, LAYER.parts);
    occluders.push({ cx: x, cy: y, w: 0.64, h: 0.64, deg, z0: 2.54, z1: 8.6 });
  }
}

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
      flat(roundRect(cx, cy, w, h, Math.min(w, h) * ratio, pdeg), Z.pad, MAT.gold, LAYER.front);
    } else {
      const [drill] = nums(pad, 'drill');
      const n = 24;
      const hole = circle(cx, cy, drill / 2, n);
      // a square pad meets its round hole point for point along rays from the centre
      const outer = shape === 'rect'
        ? hole.map(([hx, hy]) => { const [ux, uy] = rot([hx - cx, hy - cy], -pdeg); const k = (w / 2) / Math.max(Math.abs(ux), Math.abs(uy)); const [qx, qy] = rot([ux * k, uy * k], pdeg); return [cx + qx, cy + qy]; })
        : circle(cx, cy, w / 2, n);
      band(outer, hole, Z.pad, MAT.gold, LAYER.front);
      band(outer, hole, -T - 0.04, MAT.gold, LAYER.back);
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
  if (bodies[pkg]) bodies[pkg](fp);
  else if (pkg.startsWith('PinHeader_')) header(fp);
  else throw new Error(`No body for package ${pkg}`);
}

// ---------- shadow map: where the parts shade the board, baked once ----------
const KEY = normalize([-0.42, 0.52, 0.74]); // the key light, in the board frame
const PX = 7; // texels per mm
const mapW = Math.round(W * PX);
const mapH = Math.round(H * PX);
function normalize([x, y, z]) { const n = Math.hypot(x, y, z); return [x / n, y / n, z / n]; }
function blocked(o, [dx, dy, dz], reach) {
  for (const b of occluders) {
    // move the ray into the box's own frame and clip against its three slabs
    const a = (-b.deg * Math.PI) / 180;
    const c = Math.cos(a), s = Math.sin(a);
    const ox = (o[0] - b.cx) * c - (o[1] - b.cy) * s, oy = (o[0] - b.cx) * s + (o[1] - b.cy) * c;
    const rx = dx * c - dy * s, ry = dx * s + dy * c;
    let t0 = 1e-4, t1 = reach;
    for (const [p, d, lo, hi] of [[ox, rx, -b.w / 2, b.w / 2], [oy, ry, -b.h / 2, b.h / 2], [o[2], dz, b.z0, b.z1]]) {
      if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) { t0 = 1; t1 = 0; } continue; }
      const ta = (lo - p) / d, tb = (hi - p) / d;
      t0 = Math.max(t0, Math.min(ta, tb)); t1 = Math.min(t1, Math.max(ta, tb));
    }
    if (t0 < t1) return true;
  }
  return false;
}
// a fixed low-discrepancy sequence keeps the bake identical from run to run
const halton = (i, b) => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / b)) { f /= b; r += f * (i % b); } return r; };
const map = new Uint8Array(mapW * mapH * 2);
const SAMPLES = 48;
for (let j = 0; j < mapH; j++) {
  for (let i = 0; i < mapW; i++) {
    const o = [((i + 0.5) / mapW - 0.5) * W, ((j + 0.5) / mapH - 0.5) * H, 0.001];
    let key = 0, sky = 0;
    for (let k = 1; k <= SAMPLES; k++) {
      const u = halton(k, 2), v = halton(k, 3);
      // a soft key: jitter the direction inside a small disc
      const jr = 0.11 * Math.sqrt(u), ja = 2 * Math.PI * v;
      const d = normalize([KEY[0] + jr * Math.cos(ja), KEY[1] + jr * Math.sin(ja), KEY[2]]);
      if (!blocked(o, d, 60)) key++;
      // cosine-weighted sky, for the contact shading close to each part
      const r = Math.sqrt(u), th = 2 * Math.PI * v;
      if (!blocked(o, [r * Math.cos(th), r * Math.sin(th), Math.sqrt(1 - u)], 5)) sky++;
    }
    map[(j * mapW + i) * 2] = Math.round((255 * key) / SAMPLES);
    map[(j * mapW + i) * 2 + 1] = Math.round((255 * sky) / SAMPLES);
  }
}

// ---------- write ----------
if (verts.length > 65535) throw new Error(`${verts.length} vertices do not fit 16-bit indices`);
const head = Buffer.alloc(32);
head.write('PCB1', 0, 'latin1');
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
const ib = Buffer.from(new Uint16Array(indices).buffer);
const raw = Buffer.concat([head, vb, ib, Buffer.from(map)]);
const out = join(ROOT, 'public', 'assets', 'showcase', `${name}.mesh`);
const packed = gzipSync(raw, { level: 9 });
writeFileSync(out, packed);
console.log(`${name}: ${W} x ${H} mm, ${verts.length} vertices, ${indices.length / 3} triangles, map ${mapW} x ${mapH}, ${raw.length} bytes, ${packed.length} gzipped -> ${out}`);
