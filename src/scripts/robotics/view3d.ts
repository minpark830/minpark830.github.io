/**
 * A small 3D view for the robotics instruments: projects world points (z up)
 * onto a 2D canvas, draws lines in the instrument's screen colors, and turns
 * when dragged. Lines, not shaded surfaces: it reads like the other scopes.
 */

export type P3 = [number, number, number];

/** The instrument palette, read once from the page's CSS variables. */
export function screenColors(el: Element): Record<'bg' | 'grid' | 'grid2' | 'fg' | 'dim' | 'green' | 'magenta' | 'cmd' | 'amber', string> {
  const css = getComputedStyle(el);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    bg: v('--scr-bg', '#0c1311'),
    grid: v('--scr-grid', '#17211d'),
    grid2: v('--scr-grid-2', '#243029'),
    fg: v('--scr-fg', '#d6dfda'),
    dim: v('--scr-dim', '#7f8e87'),
    green: v('--scr-green', '#5ee391'),
    magenta: v('--scr-magenta', '#f06ee0'),
    cmd: v('--scr-cmd', '#9fb4ab'),
    amber: v('--scr-amber', '#ffb24a'),
  };
}

/** Calls `cb` when the site theme changes: the theme button sets html[data-theme], and the OS setting applies when no choice is stored. */
export function onThemeChange(cb: () => void): void {
  let queued = 0;
  const run = () => {
    cancelAnimationFrame(queued);
    queued = requestAnimationFrame(cb);
  };
  new MutationObserver(run).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', run);
}

export class View3D {
  yaw: number;
  pitch: number;
  dist: number;
  target: P3;
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private f = 1;
  private basis = { right: [1, 0, 0] as P3, up: [0, 0, 1] as P3, fwd: [0, 1, 0] as P3, eye: [0, 0, 0] as P3 };

  /** called with canvas coordinates when the canvas is clicked without dragging */
  onClick: ((x: number, y: number) => void) | null = null;

  constructor(canvas: HTMLCanvasElement, opts: { yaw: number; pitch: number; dist: number; target: P3 }, onTurn: () => void) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2D canvas');
    this.ctx = ctx;
    this.yaw = opts.yaw;
    this.pitch = opts.pitch;
    this.dist = opts.dist;
    this.target = opts.target;
    // drag to turn; vertical swipes still scroll the page on touch screens
    let drag: { x: number; y: number; id: number; moved: number } | null = null;
    canvas.addEventListener('pointerdown', (e) => {
      // the main button or a single touch only: a right click opens the menu, not a move
      if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
      drag = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: 0 };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      drag.moved += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y);
      this.yaw -= (e.clientX - drag.x) * 0.008;
      this.pitch = Math.min(1.45, Math.max(0.08, this.pitch + (e.clientY - drag.y) * 0.006));
      drag.x = e.clientX;
      drag.y = e.clientY;
      onTurn();
    });
    canvas.addEventListener('pointerup', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (drag.moved < 4 && this.onClick) {
        const box = canvas.getBoundingClientRect();
        this.onClick(e.clientX - box.left, e.clientY - box.top);
      }
      drag = null;
    });
    canvas.addEventListener('pointercancel', () => { drag = null; });
  }

  /**
   * The same camera as a WebGL view-projection matrix (column-major), for a
   * canvas of w × h CSS pixels, so solids line up with this view's lines.
   */
  camera(w: number, h: number, near = 0.01, far = 100): { vp: Float32Array; eye: P3 } {
    this.setup(w, h);
    const { right, up, fwd, eye } = this.basis;
    const dot3 = (a: P3) => [a[0], a[1], a[2], -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2])];
    const r = dot3(right);
    const u = dot3(up);
    const f = dot3(fwd);
    const sx = (2 * this.f) / w;
    const sy = (2 * this.f) / h;
    const A = (far + near) / (far - near);
    const B = (-2 * far * near) / (far - near);
    const vp = new Float32Array(16);
    // rows: x = sx·(right·d), y = sy·(up·d), z = A·(fwd·d) + B, w = fwd·d
    for (let c = 0; c < 4; c++) {
      vp[c * 4 + 0] = sx * r[c]!;
      vp[c * 4 + 1] = sy * u[c]!;
      vp[c * 4 + 2] = A * f[c]! + (c === 3 ? B : 0);
      vp[c * 4 + 3] = f[c]!;
    }
    return { vp, eye };
  }

  /** Size the canvas to its box and set up the camera; call before drawing a frame. Pass null to clear to transparent. */
  begin(bg: string | null): CanvasRenderingContext2D {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (bg) {
      this.ctx.fillStyle = bg;
      this.ctx.fillRect(0, 0, w, h);
    } else this.ctx.clearRect(0, 0, w, h);
    this.setup(w, h);
    return this.ctx;
  }

  private setup(w: number, h: number): void {
    this.w = w;
    this.h = h;
    const cp = Math.cos(this.pitch);
    const eye: P3 = [
      this.target[0] + this.dist * cp * Math.cos(this.yaw),
      this.target[1] + this.dist * cp * Math.sin(this.yaw),
      this.target[2] + this.dist * Math.sin(this.pitch),
    ];
    const fwd = norm([this.target[0] - eye[0], this.target[1] - eye[1], this.target[2] - eye[2]]);
    const right = norm(cross(fwd, [0, 0, 1]));
    const up = cross(right, fwd);
    this.basis = { right, up, fwd, eye };
    // a 40° vertical field of view, widened on short canvases so nothing is cut off
    this.f = (Math.min(w, h * 1.35) / 2) / Math.tan((20 * Math.PI) / 180);
  }

  /** Screen position and depth of a world point. */
  project(p: P3): [number, number, number] {
    const { right, up, fwd, eye } = this.basis;
    const d: P3 = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]];
    const z = Math.max(1e-3, dot(d, fwd));
    return [this.w / 2 + (this.f * dot(d, right)) / z, this.h / 2 - (this.f * dot(d, up)) / z, z];
  }

  /** Where a point on the canvas (CSS pixels) lands on the plane z = height, or null if it misses. */
  unproject(px: number, py: number, height = 0): P3 | null {
    const { right, up, fwd, eye } = this.basis;
    const a = (px - this.w / 2) / this.f;
    const b = -(py - this.h / 2) / this.f;
    const d: P3 = [fwd[0] + a * right[0] + b * up[0], fwd[1] + a * right[1] + b * up[1], fwd[2] + a * right[2] + b * up[2]];
    if (Math.abs(d[2]) < 1e-9) return null;
    const t = (height - eye[2]) / d[2];
    return t > 0 ? [eye[0] + t * d[0], eye[1] + t * d[1], height] : null;
  }

  line(points: P3[], color: string, width = 1.5, dash: number[] = []): void {
    if (points.length < 2) return;
    const c = this.ctx;
    c.beginPath();
    points.forEach((p, i) => {
      const [x, y] = this.project(p);
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    });
    c.setLineDash(dash);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.stroke();
    c.setLineDash([]);
  }

  dot(p: P3, r: number, color: string): void {
    const [x, y] = this.project(p);
    this.ctx.beginPath();
    this.ctx.arc(x, y, r, 0, Math.PI * 2);
    this.ctx.fillStyle = color;
    this.ctx.fill();
  }

  /** A grid on the floor (z = 0), half-size `half`, every `step`. */
  floor(half: number, step: number, color: string, origin: [number, number] = [0, 0]): void {
    for (let v = -half; v <= half + 1e-9; v += step) {
      this.line([[origin[0] + v, origin[1] - half, 0], [origin[0] + v, origin[1] + half, 0]], color, 1);
      this.line([[origin[0] - half, origin[1] + v, 0], [origin[0] + half, origin[1] + v, 0]], color, 1);
    }
  }

  label(p: P3, text: string, color: string, dx = 6, dy = -6): void {
    const [x, y] = this.project(p);
    this.ctx.font = '500 11px Archivo, system-ui, sans-serif';
    this.ctx.fillStyle = color;
    this.ctx.fillText(text, x + dx, y + dy);
  }
}

function dot(a: P3, b: P3): number { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function cross(a: P3, b: P3): P3 { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function norm(a: P3): P3 { const n = Math.hypot(a[0], a[1], a[2]); return [a[0] / n, a[1] / n, a[2] / n]; }

/** Keep a range input's filled track in step with its value. */
export function fill(input: HTMLInputElement): void {
  const min = Number(input.min);
  const max = Number(input.max);
  input.style.setProperty('--pct', `${((Number(input.value) - min) / (max - min)) * 100}%`);
}

/** A strip chart in an SVG: maps time and value into a box and draws polylines. */
export function strip(svg: SVGSVGElement, box: { x: number; y: number; w: number; h: number }, t1: number, lo: number, hi: number) {
  const X = (t: number) => box.x + (t / t1) * box.w;
  const Y = (v: number) => box.y + box.h - ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * box.h;
  const path = (pts: [number, number][]) => pts.map(([t, v], i) => `${i ? 'L' : 'M'}${X(t).toFixed(1)} ${Y(v).toFixed(1)}`).join('');
  return { X, Y, path, svg };
}

export function el<K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string | number>, text?: string): SVGElementTagNameMap[K] {
  const e = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (text !== undefined) e.textContent = text;
  return e;
}

export function need<T extends Element>(root: ParentNode, selector: string): T {
  const e = root.querySelector<T>(selector);
  if (!e) throw new Error(`missing ${selector}`);
  return e;
}

/** Set a requirement cell's number and its pass or fail state. */
export function setCell(cell: HTMLElement, value: string, pass: boolean | null): void {
  const num = cell.querySelector('.num');
  if (num) num.textContent = value;
  cell.classList.toggle('pass', pass === true);
  cell.classList.toggle('fail', pass === false);
  const word = cell.querySelector('.st-word');
  if (word && pass !== null) word.textContent = pass ? 'Pass' : 'Fail';
}
