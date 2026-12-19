/**
 * A small WebGL 2 renderer for the robotics instruments: lit solid
 * primitives, shadows cast straight onto the floor, an anti-aliased floor
 * grid that fades into the display, and a pass for see-through parts. It
 * draws with the same camera as View3D, so 2D overlays (paths, labels,
 * ellipses) drawn by View3D line up with the solids underneath.
 */
import type { P3, View3D } from './view3d';

export type Mat4 = Float32Array;
export type RGB = [number, number, number];

// ---------- matrices (column-major, as WebGL expects) ----------
export function mat(): Mat4 {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}
export function mul(...ms: Mat4[]): Mat4 {
  return ms.reduce((a, b) => {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r]! * b[c * 4 + k]!;
      o[c * 4 + r] = s;
    }
    return o;
  });
}
export const T = (x: number, y: number, z: number): Mat4 => { const m = mat(); m[12] = x; m[13] = y; m[14] = z; return m; };
export const S = (x: number, y = x, z = x): Mat4 => { const m = mat(); m[0] = x; m[5] = y; m[10] = z; return m; };
const rot = (a: number, i: number, j: number): Mat4 => {
  const m = mat();
  const c = Math.cos(a);
  const s = Math.sin(a);
  m[i * 4 + i] = c; m[j * 4 + j] = c; m[i * 4 + j] = s; m[j * 4 + i] = -s;
  return m;
};
/** rotations about x, y, z, right-handed */
export const Rx = (a: number) => rot(a, 1, 2);
export const Ry = (a: number) => rot(a, 2, 0);
export const Rz = (a: number) => rot(a, 0, 1);
/** a rotation from a row-major 3×3, as the quadrotor model gives it */
export function R3(R: number[]): Mat4 {
  const m = mat();
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) m[c * 4 + r] = R[r * 3 + c]!;
  return m;
}

// ---------- geometry ----------
interface Geo { pos: number[]; nrm: number[]; idx: number[] }

/** A box centred on the origin. */
export function box(): Geo {
  const g: Geo = { pos: [], nrm: [], idx: [] };
  const faces: [P3, P3, P3][] = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
  ];
  for (const [n, u, v] of faces) {
    const b = g.pos.length / 3;
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      g.pos.push(...[0, 1, 2].map((k) => 0.5 * (n[k]! + su! * u[k]! + sv! * v[k]!)));
      g.nrm.push(...n);
    }
    g.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  return g;
}

/** A cylinder of radius 1 along z from −0.5 to 0.5, with caps. */
export function cylinder(seg = 28): Geo {
  const g: Geo = { pos: [], nrm: [], idx: [] };
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    g.pos.push(c, s, -0.5, c, s, 0.5);
    g.nrm.push(c, s, 0, c, s, 0);
    if (i < seg) { const b = i * 2; g.idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
  }
  for (const z of [-0.5, 0.5]) {
    const centre = g.pos.length / 3;
    g.pos.push(0, 0, z);
    g.nrm.push(0, 0, Math.sign(z));
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      g.pos.push(Math.cos(a), Math.sin(a), z);
      g.nrm.push(0, 0, Math.sign(z));
      if (i < seg) g.idx.push(centre, centre + 1 + i, centre + 2 + i);
    }
  }
  return g;
}

/** A sphere of radius 1. */
export function sphere(seg = 18): Geo {
  const g: Geo = { pos: [], nrm: [], idx: [] };
  for (let i = 0; i <= seg; i++) {
    const th = (i / seg) * Math.PI;
    for (let j = 0; j <= seg * 2; j++) {
      const ph = (j / (seg * 2)) * Math.PI * 2;
      const p = [Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), Math.cos(th)];
      g.pos.push(...p);
      g.nrm.push(...p);
      if (i < seg && j < seg * 2) {
        const a = i * (seg * 2 + 1) + j;
        const b = a + seg * 2 + 1;
        g.idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  return g;
}

/** A torus around z: ring radius 1, tube radius `tube`. */
export function torus(tube: number, seg = 32, side = 12): Geo {
  const g: Geo = { pos: [], nrm: [], idx: [] };
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    for (let j = 0; j <= side; j++) {
      const b = (j / side) * Math.PI * 2;
      const n = [Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b)];
      g.pos.push(Math.cos(a) * (1 + tube * Math.cos(b)), Math.sin(a) * (1 + tube * Math.cos(b)), tube * Math.sin(b));
      g.nrm.push(...n);
      if (i < seg && j < side) {
        const p = i * (side + 1) + j;
        const q = p + side + 1;
        g.idx.push(p, q, p + 1, p + 1, q, q + 1);
      }
    }
  }
  return g;
}

// ---------- the renderer ----------
export interface Mesh { vao: WebGLVertexArrayObject; count: number; readonly geo: Geo }
interface Material {
  color: RGB;
  /** 0 for paint and plastic, 1 for bare metal */
  metal?: number;
  /** 0 opaque … 1 invisible */
  alpha?: number;
  /** glows with its own color */
  glow?: number;
  /** casts a shadow on the floor (default true) */
  shadow?: boolean;
}

const VS = `#version 300 es
in vec3 aPos; in vec3 aNrm;
uniform mat4 uVP; uniform mat4 uM; uniform mat4 uShadow;
out vec3 vPos; out vec3 vNrm;
void main() {
  vec4 w = uShadow * uM * vec4(aPos, 1.0);
  vPos = w.xyz;
  vNrm = mat3(uM) * aNrm;
  gl_Position = uVP * w;
}`;
const FS = `#version 300 es
precision highp float;
in vec3 vPos; in vec3 vNrm;
uniform vec3 uColor; uniform float uMetal; uniform float uAlpha; uniform float uGlow; uniform float uFlat;
uniform vec3 uEye; uniform vec3 uKey;
out vec4 frag;
void main() {
  if (uFlat > 0.5) { frag = vec4(0.0, 0.0, 0.0, uAlpha); return; }
  // normals can lose their length through non-uniform scaling: renormalize, and fall back to the face
  vec3 n = length(vNrm) > 1e-4 ? normalize(vNrm) : normalize(cross(dFdx(vPos), dFdy(vPos)));
  vec3 v = normalize(uEye - vPos);
  if (dot(n, v) < 0.0) n = -n;
  vec3 h = normalize(uKey + v);
  float diff = max(dot(n, uKey), 0.0);
  float fill = max(dot(n, normalize(vec3(-uKey.x, -uKey.y, 0.4))), 0.0) * 0.25;
  float sky = 0.5 + 0.5 * n.z;
  float fres = pow(1.0 - max(dot(n, v), 0.0), 4.0);
  float shine = mix(24.0, 90.0, uMetal);
  float spec = pow(max(dot(n, h), 0.0), shine) * (shine + 8.0) / 30.0;
  vec3 base = uColor;
  vec3 col = base * (mix(vec3(0.10, 0.11, 0.11), vec3(0.34, 0.37, 0.38), sky) * (1.0 - 0.7 * uMetal) + diff * (1.0 - 0.6 * uMetal) * 1.15 + fill)
    + mix(vec3(0.06), base * 1.4, uMetal) * spec
    + mix(vec3(0.05), base, uMetal) * fres * 0.6
    + base * uGlow;
  col = col * (2.51 * col + 0.03) / (col * (2.43 * col + 0.59) + 0.14);
  col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
  frag = vec4(col, 1.0 - uAlpha);
}`;
const GROUND_VS = `#version 300 es
in vec3 aPos; uniform mat4 uVP; uniform vec4 uRect; out vec2 vXY;
void main() { vXY = uRect.xy + aPos.xy * uRect.zw; gl_Position = uVP * vec4(vXY, 0.0, 1.0); }`;
const GROUND_FS = `#version 300 es
precision highp float;
in vec2 vXY; uniform vec3 uBg; uniform vec3 uLine; uniform vec3 uLine2; uniform vec2 uStep; uniform vec2 uCentre; uniform float uFade;
out vec4 frag;
float grid(vec2 p, float step) {
  vec2 g = abs(fract(p / step - 0.5) - 0.5) / fwidth(p / step);
  return 1.0 - min(min(g.x, g.y), 1.0);
}
void main() {
  float minor = grid(vXY, uStep.x);
  float major = grid(vXY, uStep.y);
  vec3 floorCol = uBg * 1.6 + vec3(0.03, 0.036, 0.034);
  vec3 col = mix(floorCol, uLine, minor * 0.8);
  col = mix(col, uLine2, major);
  float d = length(vXY - uCentre) / uFade;
  frag = vec4(mix(col, uBg, smoothstep(0.55, 1.0, d)), 1.0);
}`;

function parseColor(css: string): RGB {
  const s = css.trim();
  if (s.startsWith('#')) {
    const h = s.length === 4 ? s.slice(1).split('').map((c) => c + c).join('') : s.slice(1, 7);
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as RGB;
  }
  const m = s.match(/[\d.]+/g) ?? ['0', '0', '0'];
  return [Number(m[0]) / 255, Number(m[1]) / 255, Number(m[2]) / 255];
}
/** sRGB to linear, for colors fed to the shader */
export const lin = (c: RGB): RGB => c.map((v) => v ** 2.2) as RGB;
export const hex = (h: string): RGB => lin(parseColor(h));

interface Queued { mesh: Mesh; m: Mat4; mat: Material }

export class Scene {
  readonly gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private ground: WebGLProgram;
  private quad: Mesh;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private g: Record<string, WebGLUniformLocation | null> = {};
  private queue: Queued[] = [];
  private eye: P3 = [0, 0, 1];
  private vp: Mat4 = mat();
  /** the key light, pointing toward it from the scene */
  key: P3 = norm3([-0.45, -0.55, 0.7]);
  bg: RGB = [0.05, 0.07, 0.065];
  bgSrgb: RGB = [0.05, 0.07, 0.065];
  line: RGB = [0.09, 0.13, 0.11];
  line2: RGB = [0.14, 0.19, 0.16];

  /** Returns null when WebGL 2 is unavailable; the caller keeps its line drawing. */
  static create(canvas: HTMLCanvasElement): Scene | null {
    try {
      const gl = canvas.getContext('webgl2', { antialias: true, stencil: true, alpha: false });
      return gl ? new Scene(gl) : null;
    } catch {
      return null;
    }
  }

  private meshes: Mesh[] = [];
  private lost = false;
  /** Called after the browser gives back a lost GPU context, so the caller can redraw. */
  onrestore: (() => void) | null = null;

  private constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.prog = program(gl, VS, FS);
    this.ground = program(gl, GROUND_VS, GROUND_FS);
    this.quad = this.mesh({ pos: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], nrm: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], idx: [0, 1, 2, 0, 2, 3] });
    this.locate();
    // Phones drop GPU contexts when a tab sits in the background. Ask for the
    // context back, then rebuild the programs and buffers from the kept geometry.
    const canvas = gl.canvas as HTMLCanvasElement;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; this.queue = []; });
    canvas.addEventListener('webglcontextrestored', () => {
      this.prog = program(gl, VS, FS);
      this.ground = program(gl, GROUND_VS, GROUND_FS);
      this.locate();
      for (const m of this.meshes) Object.assign(m, this.upload(m.geo));
      this.lost = false;
      this.onrestore?.();
    });
  }

  private locate(): void {
    const gl = this.gl;
    for (const n of ['uVP', 'uM', 'uShadow', 'uColor', 'uMetal', 'uAlpha', 'uGlow', 'uFlat', 'uEye', 'uKey']) this.u[n] = gl.getUniformLocation(this.prog, n);
    for (const n of ['uVP', 'uRect', 'uBg', 'uLine', 'uLine2', 'uStep', 'uCentre', 'uFade']) this.g[n] = gl.getUniformLocation(this.ground, n);
  }

  /** Colors from the display: background and the two grid shades, as CSS colors. */
  palette(bg: string, grid: string, grid2: string): void {
    this.bgSrgb = parseColor(bg);
    this.bg = lin(this.bgSrgb);
    this.line = parseColor(grid);
    this.line2 = parseColor(grid2);
  }

  mesh(geo: Geo): Mesh {
    const m = { ...this.upload(geo), geo };
    this.meshes.push(m);
    return m;
  }

  private upload(geo: Geo): { vao: WebGLVertexArrayObject; count: number } {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    for (const [name, data] of [['aPos', geo.pos], ['aNrm', geo.nrm]] as const) {
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      for (const p of [this.prog, this.ground]) {
        const loc = gl.getAttribLocation(p, name);
        if (loc >= 0) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0); }
      }
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(geo.idx), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: geo.idx.length };
  }

  /**
   * Start a frame with the view's camera. The floor covers `rect` (x, y, w, h,
   * in meters), with grid lines every `steps` meters, and fades out beyond `fade`
   * meters from its centre.
   */
  begin(view: View3D, rect: [number, number, number, number], steps: [number, number], fade: number): void {
    if (this.lost) return;
    const gl = this.gl;
    const canvas = gl.canvas as HTMLCanvasElement;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    const cam = view.camera(canvas.clientWidth, canvas.clientHeight);
    this.vp = cam.vp;
    this.eye = cam.eye;
    gl.clearColor(this.bgSrgb[0], this.bgSrgb[1], this.bgSrgb[2], 1);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.ground);
    gl.uniformMatrix4fv(this.g['uVP']!, false, this.vp);
    gl.uniform4f(this.g['uRect']!, ...rect);
    gl.uniform3fv(this.g['uBg']!, this.bgSrgb);
    gl.uniform3fv(this.g['uLine']!, this.line);
    gl.uniform3fv(this.g['uLine2']!, this.line2);
    gl.uniform2f(this.g['uStep']!, ...steps);
    gl.uniform2f(this.g['uCentre']!, rect[0] + rect[2] / 2, rect[1] + rect[3] / 2);
    gl.uniform1f(this.g['uFade']!, fade);
    gl.bindVertexArray(this.quad.vao);
    gl.drawElements(gl.TRIANGLES, this.quad.count, gl.UNSIGNED_SHORT, 0);
    this.queue = [];
  }

  draw(mesh: Mesh, m: Mat4, material: Material): void {
    if (this.lost) return;
    this.queue.push({ mesh, m, mat: material });
  }

  /** Draw what was queued: shadows on the floor, then solids, then see-through parts. */
  end(): void {
    if (this.lost) return;
    const gl = this.gl;
    const u = this.u;
    gl.useProgram(this.prog);
    gl.uniformMatrix4fv(u['uVP']!, false, this.vp);
    gl.uniform3fv(u['uEye']!, this.eye);
    gl.uniform3fv(u['uKey']!, this.key);
    // shadows: everything squashed onto the floor along the light, each pixel darkened once
    const k = this.key;
    const flatten = mat();
    flatten[8] = -k[0] / k[2];
    flatten[9] = -k[1] / k[2];
    flatten[10] = 0;
    flatten[14] = 0.0005;
    gl.uniformMatrix4fv(u['uShadow']!, false, flatten);
    gl.uniform1f(u['uFlat']!, 1);
    gl.uniform1f(u['uAlpha']!, 0.45);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.STENCIL_TEST);
    gl.stencilFunc(gl.EQUAL, 0, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
    gl.depthMask(false);
    for (const q of this.queue) {
      if (q.mat.shadow === false || (q.mat.alpha ?? 0) > 0.5) continue;
      this.one(q);
    }
    gl.disable(gl.STENCIL_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.uniformMatrix4fv(u['uShadow']!, false, mat());
    gl.uniform1f(u['uFlat']!, 0);
    const solid = this.queue.filter((q) => !q.mat.alpha);
    const glass = this.queue.filter((q) => q.mat.alpha);
    for (const q of solid) this.material(q), this.one(q);
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    for (const q of glass) this.material(q), this.one(q);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  private material(q: Queued): void {
    const gl = this.gl;
    gl.uniform3fv(this.u['uColor']!, q.mat.color);
    gl.uniform1f(this.u['uMetal']!, q.mat.metal ?? 0);
    gl.uniform1f(this.u['uAlpha']!, q.mat.alpha ?? 0);
    gl.uniform1f(this.u['uGlow']!, q.mat.glow ?? 0);
  }

  private one(q: Queued): void {
    const gl = this.gl;
    gl.uniformMatrix4fv(this.u['uM']!, false, q.m);
    gl.bindVertexArray(q.mesh.vao);
    gl.drawElements(gl.TRIANGLES, q.mesh.count, gl.UNSIGNED_SHORT, 0);
  }
}

function norm3(a: P3): P3 { const n = Math.hypot(...a); return [a[0] / n, a[1] / n, a[2] / n]; }

function program(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type);
    if (!s) throw new Error('shader');
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
  return p;
}
