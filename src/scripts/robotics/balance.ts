/**
 * The live balancing robot: runs the push test from src/lib/robotics/balance.ts,
 * replays it from the side, and plots tilt, position, and torque.
 */
import {
  BOT, DEFAULT_PUSH, DEFAULT_WEIGHTS, DURATION, PID, PUSH, REQUIREMENTS, advise, lqrGains, pushTest,
  type Mode, type Run, type Weights,
} from '../../lib/robotics/balance';
import { View3D, el, onThemeChange, fill, need, screenColors, setCell, strip, type P3 } from './view3d';
import { Rx, Ry, S, Scene, T, box, cylinder, hex, mul, sphere, torus, type Mesh } from './scene3d';

const NB = ' ';
const degs = (r: number) => `${((r * 180) / Math.PI).toFixed(1)}°`;
const cm = (m: number) => `${(m * 100).toFixed(1)}${NB}cm`;
const pow = (x: number) => (10 ** x >= 100 ? (10 ** x).toFixed(0) : (10 ** x).toPrecision(2));

export function mountBalance(): void {
  const fig = document.getElementById('balance');
  if (!fig) return;
  const canvas = need<HTMLCanvasElement>(fig, '#bl-view');
  const svg = need<SVGSVGElement>(fig, '#bl-strip');
  const mode = need<HTMLSelectElement>(fig, '#bl-mode');
  const qx = need<HTMLInputElement>(fig, '#bl-qx');
  const qt = need<HTMLInputElement>(fig, '#bl-qt');
  const r = need<HTMLInputElement>(fig, '#bl-r');
  const push = need<HTMLInputElement>(fig, '#bl-push');
  const advice = need<HTMLElement>(fig, '#bl-advice');
  const status = need<HTMLElement>(fig, '#bl-status');
  const cells = { tilt: need<HTMLElement>(fig, '#bl-tilt'), travel: need<HTMLElement>(fig, '#bl-travel'), settle: need<HTMLElement>(fig, '#bl-settle') };
  const C = screenColors(fig);
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const scene = Scene.create(need<HTMLCanvasElement>(fig, 'canvas.gl'));
  const view = new View3D(canvas, { yaw: -1.3, pitch: 0.3, dist: 1.25, target: [0, 0, 0.09] }, () => draw());
  let parts: { box: Mesh; cyl: Mesh; tire: Mesh; ball: Mesh } | null = null;
  if (scene) {
    scene.palette(C.bg, C.grid, C.grid2);
    parts = { box: scene.mesh(box()), cyl: scene.mesh(cylinder()), tire: scene.mesh(torus(0.22)), ball: scene.mesh(sphere(10)) };
  }
  const colors = { frame: hex('#3a4046'), battery: hex('#7d868d'), tire: hex('#1d1f21'), hub: hex('#c4cacf'), board: hex('#1f5c45') };
  const TRACK = 0.062;

  /** The robot as solids: two wheels that turn as it rolls, an axle, and the body tilting above it. */
  function solids(st: Run['samples'][0]): void {
    if (!scene || !parts) return;
    const [x, , th] = st.s;
    const r = BOT.r;
    const spin = x / r;
    for (const side of [-1, 1]) {
      const at = T(x, side * TRACK, r);
      scene.draw(parts.tire, mul(at, Rx(Math.PI / 2), S(r * 0.82, r * 0.82, r * 0.82)), { color: colors.tire });
      scene.draw(parts.cyl, mul(at, Rx(Math.PI / 2), S(r * 0.72, r * 0.72, 0.008)), { color: colors.hub, metal: 0.8 });
      for (const k of [0, Math.PI / 2]) {
        scene.draw(parts.box, mul(at, Ry(spin + k), S(0.004, 0.012, r * 1.4)), { color: colors.frame, shadow: false });
      }
    }
    scene.draw(parts.cyl, mul(T(x, 0, r), Rx(Math.PI / 2), S(0.004, 0.004, TRACK * 2)), { color: colors.hub, metal: 0.9 });
    // the body pivots about the axle
    const body = mul(T(x, 0, r), Ry(th));
    scene.draw(parts.box, mul(body, T(0, 0, 0.11), S(0.05, 0.095, 0.19)), { color: colors.frame });
    scene.draw(parts.box, mul(body, T(0.03, 0, 0.075), S(0.012, 0.075, 0.07)), { color: colors.battery });
    scene.draw(parts.box, mul(body, T(-0.0265, 0, 0.14), S(0.003, 0.07, 0.06)), { color: colors.board });
    scene.draw(parts.ball, mul(body, T(0.026, 0.03, 0.19), S(0.004)), { color: hex(C.green), glow: 2, shadow: false });
  }

  let run: Run = pushTest('lqr', DEFAULT_WEIGHTS, DEFAULT_PUSH);
  let frame = 0;
  let raf = 0;
  const weights = (): Weights => ({ logQx: Number(qx.value), logQth: Number(qt.value), logR: Number(r.value) });

  function recompute(): void {
    const m = mode.value as Mode;
    const w = weights();
    run = pushTest(m, w, Number(push.value));
    const settleText = Number.isFinite(run.settle) ? `${run.settle.toFixed(2)}${NB}s` : run.fell ? 'fell' : 'not settled';
    setCell(cells.tilt, run.fell ? 'fell' : degs(run.peakTilt), !run.fell && run.peakTilt < REQUIREMENTS.tilt);
    setCell(cells.travel, cm(run.travel), !run.fell && run.travel < REQUIREMENTS.travel);
    setCell(cells.settle, settleText, run.settle < REQUIREMENTS.settle);
    const hint = advise(run, m, w);
    advice.textContent = hint;
    advice.classList.toggle('ok', hint.startsWith('All'));
    status.textContent = `Peak tilt ${degs(run.peakTilt)}, farthest ${cm(run.travel)}, settling ${settleText}. ${hint}`;
    // the weights only matter to LQR
    for (const input of [qx, qt, r]) input.disabled = m === 'pid';
    if (m === 'lqr') {
      need(fig!, '#bl-c-note').textContent = '// u = -K x, from lqr::design() at 200 Hz';
      need(fig!, '#bl-c-k').textContent = lqrGains(w).map((k) => k.toFixed(4)).join(', ');
    } else {
      need(fig!, '#bl-c-note').textContent = '// hand-tuned: lean = -(kx x + kxd x\'), then PID on tilt';
      need(fig!, '#bl-c-k').textContent = `kp ${PID.kp}, ki ${PID.ki}, kd ${PID.kd}, kx ${PID.kx}, kxd ${PID.kxd}`;
    }
    drawStrip();
    replay();
  }

  // Desktops play each run as it is computed. Phones show the finished run until the
  // visitor asks for a replay or changes something, which saves their battery.
  const autoplay = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  let asked = false;

  function replay(): void {
    cancelAnimationFrame(raf);
    if (still.matches || (!autoplay && !asked)) {
      frame = run.samples.length - 1;
      draw();
      return;
    }
    const t0 = performance.now();
    const tick = (now: number) => {
      frame = Math.max(0, Math.min(run.samples.length - 1, Math.floor((now - t0) / 5)));
      draw();
      if (frame < run.samples.length - 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  function draw(): void {
    if (scene) return draw3d();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    const c = ctx!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = C.bg;
    c.fillRect(0, 0, w, h);
    const s = run.samples[frame]!;
    // ±0.37 m of floor across the view
    const scale = w / 0.74;
    const groundY = h * 0.8;
    const X = (x: number) => w / 2 + x * scale;
    // floor, with a tick every 10 cm and the start marked
    c.strokeStyle = C.grid2;
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(0, groundY);
    c.lineTo(w, groundY);
    for (let x = -0.3; x <= 0.301; x += 0.1) { c.moveTo(X(x), groundY); c.lineTo(X(x), groundY + 6); }
    c.stroke();
    c.font = '500 11px Archivo, system-ui, sans-serif';
    c.fillStyle = C.dim;
    for (const x of [-0.3, 0.3]) c.fillText(`${x > 0 ? '+' : ''}${x * 100} cm`, X(x) - 16, groundY + 20);
    c.setLineDash([5, 4]);
    c.strokeStyle = C.magenta;
    c.beginPath();
    c.moveTo(X(0), groundY);
    c.lineTo(X(0), groundY - 0.32 * scale);
    c.stroke();
    c.setLineDash([]);
    // the travel limit
    c.strokeStyle = C.dim;
    c.setLineDash([2, 3]);
    for (const x of [-REQUIREMENTS.travel, REQUIREMENTS.travel]) { c.beginPath(); c.moveTo(X(x), groundY); c.lineTo(X(x), groundY - 0.08 * scale); c.stroke(); }
    c.setLineDash([]);
    // the robot: a wheel that turns as it rolls, and the body above its axle
    const [x, , th] = s.s;
    const ax = X(Math.max(-0.36, Math.min(0.36, x)));
    const ay = groundY - BOT.r * scale;
    const rr = BOT.r * scale;
    c.strokeStyle = C.fg;
    c.lineWidth = 2;
    c.beginPath();
    c.arc(ax, ay, rr, 0, Math.PI * 2);
    c.stroke();
    const spin = x / BOT.r;
    c.beginPath();
    c.moveTo(ax, ay);
    c.lineTo(ax + rr * Math.sin(spin), ay - rr * Math.cos(spin));
    c.stroke();
    const top = 0.2 * scale;
    const half = 0.03 * scale;
    c.save();
    c.translate(ax, ay);
    c.rotate(th);
    c.strokeStyle = run.fell ? C.amber : C.green;
    c.lineWidth = 2;
    c.strokeRect(-half, -top, half * 2, top - rr * 0.4);
    // center of mass
    c.fillStyle = C.green;
    c.beginPath();
    c.arc(0, -BOT.l * scale, 3, 0, Math.PI * 2);
    c.fill();
    c.restore();
    // the push: an arrow at the center of mass while it lasts, and a little after
    if (s.t >= PUSH.t && s.t < PUSH.t + 0.35) {
      const py = ay - BOT.l * scale * Math.cos(th);
      const px = ax + BOT.l * scale * Math.sin(th);
      c.strokeStyle = C.amber;
      c.fillStyle = C.amber;
      c.lineWidth = 2.5;
      c.beginPath();
      c.moveTo(px - 70, py);
      c.lineTo(px - 14, py);
      c.stroke();
      c.beginPath();
      c.moveTo(px - 8, py);
      c.lineTo(px - 18, py - 6);
      c.lineTo(px - 18, py + 6);
      c.fill();
    }
    c.fillStyle = C.dim;
    c.fillText(`t = ${s.t.toFixed(2)} s    tilt ${degs(th)}    torque ${s.tau.toFixed(2)} N·m`, 10, 18);
  }

  function draw3d(): void {
    const st = run.samples[frame]!;
    scene!.begin(view, [-0.9, -0.9, 1.8, 1.8], [0.05, 0.1], 0.62);
    solids(st);
    scene!.end();
    const c = view.begin(null);
    // the start, and the travel limit on each side
    view.line([[0, -0.15, 0], [0, 0.15, 0]], C.magenta, 1.5, [5, 4]);
    view.line([[0, 0, 0], [0, 0, 0.32]], C.magenta, 1, [5, 4]);
    for (const lim of [-REQUIREMENTS.travel, REQUIREMENTS.travel]) view.line([[lim, -0.15, 0], [lim, 0.15, 0]], C.dim, 1, [2, 3]);
    view.label([-REQUIREMENTS.travel, -0.15, 0], '−30 cm', C.dim, -18, 16);
    view.label([REQUIREMENTS.travel, -0.15, 0], '+30 cm', C.dim, -18, 16);
    const [x, , th] = st.s;
    const com: P3 = [x + BOT.l * Math.sin(th), 0, BOT.r + BOT.l * Math.cos(th)];
    // the path of the center of mass so far
    view.line(run.samples.slice(0, frame + 1).map((p) => [p.s[0] + BOT.l * Math.sin(p.s[2]), 0, BOT.r + BOT.l * Math.cos(p.s[2])] as P3), C.green, 1.2);
    // the push, as an arrow into the center of mass while it lasts and a little after
    if (st.t >= PUSH.t && st.t < PUSH.t + 0.35) {
      view.line([[com[0] - 0.12, com[1], com[2]], [com[0] - 0.015, com[1], com[2]]], C.amber, 3);
      const [hx, hy] = view.project([com[0] - 0.012, com[1], com[2]]);
      c.fillStyle = C.amber;
      c.beginPath();
      c.moveTo(hx, hy);
      c.lineTo(hx - 11, hy - 6);
      c.lineTo(hx - 11, hy + 6);
      c.fill();
    }
    c.font = '500 11px Archivo, system-ui, sans-serif';
    c.fillStyle = C.dim;
    c.fillText(`t = ${st.t.toFixed(2)} s    tilt ${degs(th)}    torque ${(Math.abs(st.tau) < 0.005 ? 0 : st.tau).toFixed(2)} N·m`, 10, 18);
  }

  function drawStrip(): void {
    svg.replaceChildren();
    const rows = [
      { name: 'tilt', y: 8, lim: REQUIREMENTS.tilt, lo: -0.6, hi: 0.6, get: (s: Run['samples'][0]) => s.s[2], label: '20°' },
      { name: 'position', y: 70, lim: REQUIREMENTS.travel, lo: -0.45, hi: 0.45, get: (s: Run['samples'][0]) => s.s[0], label: '30 cm' },
      { name: 'motor torque', y: 132, lim: BOT.tauMax, lo: -0.75, hi: 0.75, get: (s: Run['samples'][0]) => s.tau, label: '0.6 N·m' },
    ];
    for (const row of rows) {
      const st = strip(svg, { x: 52, y: row.y, w: 578, h: 50 }, DURATION, row.lo, row.hi);
      svg.append(el('rect', { class: 'pframe', x: st.X(0), y: row.y, width: 578, height: 50 }));
      for (const v of [row.lim, -row.lim]) svg.append(el('line', { class: 'lim-line', x1: st.X(0), x2: st.X(DURATION), y1: st.Y(v), y2: st.Y(v) }));
      svg.append(el('line', { class: 'g1', x1: st.X(0), x2: st.X(DURATION), y1: st.Y(0), y2: st.Y(0) }));
      svg.append(el('text', { class: 'ax', x: 46, y: st.Y(row.lim) + 4, 'text-anchor': 'end' }, row.label));
      svg.append(el('text', { class: 'ax ax-name', x: 58, y: row.y + 13 }, row.name));
      svg.append(el('path', { class: row.name === 'motor torque' ? 'tr-cmd' : 'tr-pos', d: st.path(run.samples.map((s) => [s.t, row.get(s)])) }));
      svg.append(el('line', { class: 'stop-line', x1: st.X(PUSH.t), x2: st.X(PUSH.t), y1: row.y, y2: row.y + 50 }));
    }
    svg.append(el('text', { class: 'ax', x: 52, y: 194 }, '0 s'));
    svg.append(el('text', { class: 'ax', x: 630, y: 194, 'text-anchor': 'end' }, `${DURATION} s`));
  }

  const sliders = [qx, qt, r, push];
  let pending = 0;
  const schedule = () => {
    asked = true;
    for (const s of [qx, qt, r]) {
      need(fig, `#${s.id}-out`).textContent = pow(Number(s.value));
      s.setAttribute('aria-valuetext', `${pow(Number(s.value))}`);
    }
    need(fig, '#bl-push-out').textContent = Number(push.value).toFixed(2);
    sliders.forEach(fill);
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(recompute);
  };
  sliders.forEach((s) => s.addEventListener('input', schedule));
  mode.addEventListener('change', schedule);
  need<HTMLButtonElement>(fig, '#bl-replay').addEventListener('click', () => { asked = true; replay(); });
  need<HTMLButtonElement>(fig, '#bl-reset').addEventListener('click', () => {
    qx.value = String(DEFAULT_WEIGHTS.logQx);
    qt.value = String(DEFAULT_WEIGHTS.logQth);
    r.value = String(DEFAULT_WEIGHTS.logR);
    push.value = String(DEFAULT_PUSH);
    mode.value = 'lqr';
    schedule();
  });
  new ResizeObserver(() => draw()).observe(canvas);
  if (scene) scene.onrestore = draw;
  onThemeChange(() => {
    Object.assign(C, screenColors(fig));
    scene?.palette(C.bg, C.grid, C.grid2);
    draw();
  });
  sliders.forEach(fill);
  recompute();
}
