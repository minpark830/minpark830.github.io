/**
 * The live EKF-SLAM rover: runs src/lib/robotics/slam.ts, replays it from
 * above with the map as it grows, and plots the position error.
 */
import { DEFAULT_SETTINGS, LANDMARKS, NOISE, REQUIREMENTS, ROOM, SENSOR, advise, runSlam, type Settings, type SlamRun } from '../../lib/robotics/slam';
import { View3D, el, onThemeChange, fill, need, screenColors, setCell, strip, type P3 } from './view3d';
import { Rx, Rz, S, Scene, T, box, cylinder, hex, mul, type Mesh } from './scene3d';

const NB = ' ';
const cm = (m: number) => `${(m * 100).toFixed(1)}${NB}cm`;
/** χ² for 2 degrees of freedom at 95%: the ellipses drawn */
const K95 = Math.sqrt(5.991);

export function mountSlam(): void {
  const fig = document.getElementById('slam');
  if (!fig) return;
  const canvas = need<HTMLCanvasElement>(fig, '#sl-view');
  const svg = need<SVGSVGElement>(fig, '#sl-strip');
  const slip = need<HTMLInputElement>(fig, '#sl-slip');
  const sensor = need<HTMLInputElement>(fig, '#sl-sensor');
  const assumed = need<HTMLInputElement>(fig, '#sl-assumed');
  const advice = need<HTMLElement>(fig, '#sl-advice');
  const status = need<HTMLElement>(fig, '#sl-status');
  const seedLabel = need<HTMLElement>(fig, '#sl-seed');
  const cells = { final: need<HTMLElement>(fig, '#sl-final'), map: need<HTMLElement>(fig, '#sl-map'), mistakes: need<HTMLElement>(fig, '#sl-mistakes') };
  const C = screenColors(fig);
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const scene = Scene.create(need<HTMLCanvasElement>(fig, 'canvas.gl'));
  const view = new View3D(canvas, { yaw: -1.62, pitch: 1.02, dist: 13.6, target: [5, 3.9, 0] }, () => draw());
  let parts: { box: Mesh; cyl: Mesh } | null = null;
  if (scene) {
    scene.palette(C.bg, C.grid, C.grid2);
    parts = { box: scene.mesh(box()), cyl: scene.mesh(cylinder()) };
  }
  const colors = { post: hex('#7f898e'), wall: hex('#2a3034'), body: hex('#d9dde0'), dark: hex('#25292c'), tire: hex('#1c1e20') };

  /** The room as solids: low walls, the real posts, and the rover where it really is. */
  function solids(st: SlamRun['steps'][0]): void {
    if (!scene || !parts) return;
    const wall = { color: colors.wall };
    scene.draw(parts.box, mul(T(ROOM.w / 2, 0, 0.12), S(ROOM.w, 0.06, 0.24)), wall);
    scene.draw(parts.box, mul(T(ROOM.w / 2, ROOM.h, 0.12), S(ROOM.w, 0.06, 0.24)), wall);
    scene.draw(parts.box, mul(T(0, ROOM.h / 2, 0.12), S(0.06, ROOM.h, 0.24)), wall);
    scene.draw(parts.box, mul(T(ROOM.w, ROOM.h / 2, 0.12), S(0.06, ROOM.h, 0.24)), wall);
    for (const [lx, ly] of LANDMARKS) scene.draw(parts.cyl, mul(T(lx, ly, 0.3), S(0.07, 0.07, 0.6)), { color: colors.post });
    const [x, y, th] = st.truth;
    const rover = mul(T(x, y, 0), Rz(th));
    scene.draw(parts.box, mul(rover, T(0, 0, 0.1), S(0.36, 0.24, 0.09)), { color: colors.body });
    scene.draw(parts.box, mul(rover, T(0.05, 0, 0.155), S(0.2, 0.18, 0.02)), { color: colors.dark });
    for (const [wx, wy] of [[0.12, 0.14], [-0.12, 0.14], [0.12, -0.14], [-0.12, -0.14]]) {
      scene.draw(parts.cyl, mul(rover, T(wx!, wy!, 0.06), Rx(Math.PI / 2), S(0.06, 0.06, 0.04)), { color: colors.tire });
    }
    // the range sensor on top, glowing
    scene.draw(parts.cyl, mul(rover, T(0.1, 0, 0.2), S(0.05, 0.05, 0.06)), { color: colors.dark });
    scene.draw(parts.cyl, mul(rover, T(0.1, 0, 0.215), S(0.052, 0.052, 0.012)), { color: hex(C.green), glow: 1.2, shadow: false });
  }

  /** A covariance ellipse (95%) drawn flat on the floor. */
  function floorEllipse(cx: number, cy: number, cov: [number, number, number], color: string, width = 1.2): void {
    const [a, b, d] = cov;
    const tr = (a + d) / 2;
    const disc = Math.sqrt(Math.max(0, ((a - d) / 2) ** 2 + b * b));
    const r1 = K95 * Math.sqrt(Math.max(0, tr + disc));
    const r2 = K95 * Math.sqrt(Math.max(0, tr - disc));
    const ang = 0.5 * Math.atan2(2 * b, a - d);
    // never smaller than a few centimeters, so it stays visible
    const e1 = Math.max(r1, 0.05);
    const e2 = Math.max(r2, 0.05);
    const pts: P3[] = [];
    for (let k = 0; k <= 36; k++) {
      const t = (k / 36) * Math.PI * 2;
      const u = e1 * Math.cos(t);
      const v = e2 * Math.sin(t);
      pts.push([cx + u * Math.cos(ang) - v * Math.sin(ang), cy + u * Math.sin(ang) + v * Math.cos(ang), 0.01]);
    }
    view.line(pts, color, width);
  }

  let seed = DEFAULT_SETTINGS.seed;
  let settings: Settings = { ...DEFAULT_SETTINGS };
  let run: SlamRun = runSlam(settings);
  let frame = 0;
  let raf = 0;

  function recompute(): void {
    settings = { slip: Number(slip.value), sensor: Number(sensor.value), assumed: Number(assumed.value), seed };
    run = runSlam(settings);
    const mistakes = run.wrong + run.duplicates;
    setCell(cells.final, cm(run.finalError), run.finalError < REQUIREMENTS.finalError);
    cells.final.querySelector('.lim')!.textContent = `odometry alone: ${cm(run.odomError)}; limit ${cm(REQUIREMENTS.finalError)}`;
    setCell(cells.map, cm(run.mapRms), run.mapRms < REQUIREMENTS.mapRms);
    cells.map.querySelector('.lim')!.textContent = `over ${run.landmarks.length} posts, limit ${cm(REQUIREMENTS.mapRms)}`;
    setCell(cells.mistakes, String(mistakes), mistakes === 0);
    const hint = advise(run, settings);
    advice.textContent = hint;
    advice.classList.toggle('ok', hint.startsWith('All'));
    seedLabel.textContent = `Run ${seed}`;
    status.textContent = `Run ${seed}: final error ${cm(run.finalError)} against ${cm(run.odomError)} for odometry alone, map error ${cm(run.mapRms)}, ${mistakes} map mistakes. ${hint}`;
    const f = (v: number) => v.toFixed(3);
    need(fig!, '#sl-c-odo').textContent = `${f(NOISE.speed * settings.slip)}, ${f(NOISE.turn * settings.slip)}, ${f(NOISE.turnPerSpeed * settings.slip)}`;
    need(fig!, '#sl-c-sen').textContent = `${f(NOISE.range * settings.sensor * settings.assumed)}, ${f(NOISE.bearing * settings.sensor * settings.assumed)}`;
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
      frame = run.steps.length - 1;
      draw();
      return;
    }
    const t0 = performance.now();
    const tick = (now: number) => {
      // four times real time
      frame = Math.max(0, Math.min(run.steps.length - 1, Math.floor((now - t0) / 25)));
      draw();
      if (frame < run.steps.length - 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  function ellipse(cx: number, cy: number, cov: [number, number, number], X: (x: number) => number, Y: (y: number) => number, s: number, color: string): void {
    const [a, b, d] = cov;
    const tr = (a + d) / 2;
    const disc = Math.sqrt(Math.max(0, ((a - d) / 2) ** 2 + b * b));
    const l1 = Math.max(0, tr + disc);
    const l2 = Math.max(0, tr - disc);
    const ang = 0.5 * Math.atan2(2 * b, a - d);
    const c = ctx!;
    c.beginPath();
    c.ellipse(X(cx), Y(cy), Math.max(1, K95 * Math.sqrt(l1) * s), Math.max(1, K95 * Math.sqrt(l2) * s), -ang, 0, Math.PI * 2);
    c.strokeStyle = color;
    c.lineWidth = 1;
    c.stroke();
  }

  function path(points: [number, number][], X: (x: number) => number, Y: (y: number) => number, color: string, width: number, dash: number[] = []): void {
    const c = ctx!;
    c.beginPath();
    points.forEach(([x, y], i) => (i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y))));
    c.setLineDash(dash);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
    c.setLineDash([]);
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
    const pad = 22;
    const s = Math.min((w - 2 * pad) / ROOM.w, (h - 2 * pad - 14) / ROOM.h);
    const ox = (w - ROOM.w * s) / 2;
    const oy = (h - ROOM.h * s) / 2 + 7;
    const X = (x: number) => ox + x * s;
    const Y = (y: number) => oy + (ROOM.h - y) * s;
    // room and a 1 m grid
    c.strokeStyle = C.grid;
    c.lineWidth = 1;
    c.beginPath();
    for (let x = 1; x < ROOM.w; x++) { c.moveTo(X(x), Y(0)); c.lineTo(X(x), Y(ROOM.h)); }
    for (let y = 1; y < ROOM.h; y++) { c.moveTo(X(0), Y(y)); c.lineTo(X(ROOM.w), Y(y)); }
    c.stroke();
    c.strokeStyle = C.grid2;
    c.strokeRect(X(0), Y(ROOM.h), ROOM.w * s, ROOM.h * s);
    const step = run.steps[frame]!;
    const upto = run.steps.slice(0, frame + 1);
    // the real posts, as small crosses
    c.strokeStyle = C.dim;
    for (const [lx, ly] of LANDMARKS) {
      c.beginPath();
      c.moveTo(X(lx) - 4, Y(ly) - 4); c.lineTo(X(lx) + 4, Y(ly) + 4);
      c.moveTo(X(lx) - 4, Y(ly) + 4); c.lineTo(X(lx) + 4, Y(ly) - 4);
      c.stroke();
    }
    path(upto.map((st) => [st.truth[0], st.truth[1]]), X, Y, C.magenta, 1.4, [6, 4]);
    path(upto.map((st) => [st.odom[0], st.odom[1]]), X, Y, C.amber, 1.4);
    path(upto.map((st) => [st.est[0], st.est[1]]), X, Y, C.green, 2);
    // what the rover sees right now
    c.strokeStyle = C.cmd;
    c.globalAlpha = 0.5;
    for (const [lx, ly] of LANDMARKS) {
      const dx = lx - step.truth[0];
      const dy = ly - step.truth[1];
      const b = Math.atan2(Math.sin(Math.atan2(dy, dx) - step.truth[2]), Math.cos(Math.atan2(dy, dx) - step.truth[2]));
      if (Math.hypot(dx, dy) > SENSOR.range || Math.abs(b) > SENSOR.fov) continue;
      c.beginPath();
      c.moveTo(X(step.truth[0]), Y(step.truth[1]));
      c.lineTo(X(lx), Y(ly));
      c.stroke();
    }
    c.globalAlpha = 1;
    // the map as the filter holds it at this moment; a duplicate of a post already mapped is amber
    const mapped = step.map.length / 5;
    for (let k = 0; k < mapped; k++) {
      const m = step.map;
      const origin = run.landmarks[k]!.origin;
      const dup = run.landmarks.findIndex((l) => l.origin === origin) !== k;
      c.fillStyle = dup ? C.amber : C.green;
      c.beginPath();
      c.arc(X(m[k * 5]!), Y(m[k * 5 + 1]!), 3, 0, Math.PI * 2);
      c.fill();
      ellipse(m[k * 5]!, m[k * 5 + 1]!, [m[k * 5 + 2]!, m[k * 5 + 3]!, m[k * 5 + 4]!], X, Y, s, dup ? C.amber : C.green);
    }
    // the rover: a triangle at its estimated pose, with its 95% ellipse
    ellipse(step.est[0], step.est[1], step.cov, X, Y, s, C.green);
    const [ex, ey, eth] = step.est;
    c.fillStyle = C.green;
    c.beginPath();
    c.moveTo(X(ex + 0.25 * Math.cos(eth)), Y(ey + 0.25 * Math.sin(eth)));
    c.lineTo(X(ex + 0.12 * Math.cos(eth + 2.5)), Y(ey + 0.12 * Math.sin(eth + 2.5)));
    c.lineTo(X(ex + 0.12 * Math.cos(eth - 2.5)), Y(ey + 0.12 * Math.sin(eth - 2.5)));
    c.fill();
    c.font = '500 11px Archivo, system-ui, sans-serif';
    c.fillStyle = C.dim;
    const loop = run.closure !== null && step.t >= run.closure ? '    loop closed' : '';
    c.fillText(`t = ${step.t.toFixed(1)} s    ${mapped} posts mapped${loop}`, pad, 16);
  }

  function draw3d(): void {
    const st = run.steps[frame]!;
    scene!.begin(view, [-0.5, -0.5, ROOM.w + 1, ROOM.h + 1], [0.5, 1], 7.5);
    solids(st);
    scene!.end();
    const c = view.begin(null);
    const upto = run.steps.slice(0, frame + 1);
    const lift = (p: [number, number]): P3 => [p[0], p[1], 0.02];
    // what the sensor can see: a wedge on the floor ahead of the real rover
    const [tx, ty, tth] = st.truth;
    const wedge: P3[] = [[tx, ty, 0.015]];
    for (let k = 0; k <= 24; k++) {
      const a = tth - SENSOR.fov + (k / 24) * 2 * SENSOR.fov;
      wedge.push([tx + SENSOR.range * Math.cos(a), ty + SENSOR.range * Math.sin(a), 0.015]);
    }
    c.beginPath();
    wedge.forEach((p, i) => { const [sx, sy] = view.project(p); if (i) c.lineTo(sx, sy); else c.moveTo(sx, sy); });
    c.closePath();
    c.fillStyle = C.green;
    c.globalAlpha = 0.07;
    c.fill();
    c.globalAlpha = 1;
    view.line(upto.map((p) => lift([p.truth[0], p.truth[1]])), C.magenta, 1.4, [6, 4]);
    view.line(upto.map((p) => lift([p.odom[0], p.odom[1]])), C.amber, 1.4);
    view.line(upto.map((p) => lift([p.est[0], p.est[1]])), C.green, 2);
    // sight lines from the sensor to each post it sees
    c.globalAlpha = 0.55;
    for (const [lx, ly] of LANDMARKS) {
      const dx = lx - tx;
      const dy = ly - ty;
      const b = Math.atan2(Math.sin(Math.atan2(dy, dx) - tth), Math.cos(Math.atan2(dy, dx) - tth));
      if (Math.hypot(dx, dy) > SENSOR.range || Math.abs(b) > SENSOR.fov) continue;
      view.line([[tx + 0.1 * Math.cos(tth), ty + 0.1 * Math.sin(tth), 0.22], [lx, ly, 0.45]], C.cmd, 1);
    }
    c.globalAlpha = 1;
    // the map as the filter holds it now: each post's estimate and its 95% ellipse; a duplicate is amber
    const mapped = st.map.length / 5;
    for (let k = 0; k < mapped; k++) {
      const m = st.map;
      const origin = run.landmarks[k]!.origin;
      const dup = run.landmarks.findIndex((l) => l.origin === origin) !== k;
      const col = dup ? C.amber : C.green;
      floorEllipse(m[k * 5]!, m[k * 5 + 1]!, [m[k * 5 + 2]!, m[k * 5 + 3]!, m[k * 5 + 4]!], col);
      view.dot([m[k * 5]!, m[k * 5 + 1]!, 0.01], 2.5, col);
    }
    // where the filter thinks the rover is
    const [ex, ey, eth] = st.est;
    floorEllipse(ex, ey, st.cov, C.green, 1.6);
    view.line([[ex, ey, 0.02], [ex + 0.45 * Math.cos(eth), ey + 0.45 * Math.sin(eth), 0.02]], C.green, 2.5);
    c.font = '500 11px Archivo, system-ui, sans-serif';
    c.fillStyle = C.dim;
    const loop = run.closure !== null && st.t >= run.closure ? '    loop closed' : '';
    c.fillText(`t = ${st.t.toFixed(1)} s    ${mapped} posts mapped${loop}`, 10, 18);
  }

  function drawStrip(): void {
    svg.replaceChildren();
    const T = run.steps.at(-1)!.t;
    const top = Math.max(0.3, ...run.steps.map((s) => Math.hypot(s.truth[0] - s.odom[0], s.truth[1] - s.odom[1]))) * 1.05;
    const st = strip(svg, { x: 52, y: 8, w: 578, h: 96 }, T, 0, top);
    svg.append(el('rect', { class: 'pframe', x: st.X(0), y: 8, width: 578, height: 96 }));
    svg.append(el('line', { class: 'lim-line', x1: st.X(0), x2: st.X(T), y1: st.Y(REQUIREMENTS.finalError), y2: st.Y(REQUIREMENTS.finalError) }));
    svg.append(el('text', { class: 'ax', x: 46, y: st.Y(REQUIREMENTS.finalError) + 4, 'text-anchor': 'end' }, `${REQUIREMENTS.finalError * 100} cm`));
    svg.append(el('text', { class: 'ax', x: 46, y: st.Y(0) + 4, 'text-anchor': 'end' }, '0'));
    svg.append(el('text', { class: 'ax ax-name', x: 58, y: 22 }, 'position error'));
    // the filter's own 95% bound on its error, as a faint band edge
    svg.append(el('path', { class: 'tr-ghost', d: st.path(run.steps.map((s) => [s.t, K95 * Math.sqrt(Math.max(0, s.cov[0] + s.cov[2]) / 2)])) }));
    svg.append(el('path', { class: 'tr-cmd', style: `stroke:${C.amber}`, d: st.path(run.steps.map((s) => [s.t, Math.hypot(s.truth[0] - s.odom[0], s.truth[1] - s.odom[1])])) }));
    svg.append(el('path', { class: 'tr-pos', d: st.path(run.steps.map((s) => [s.t, Math.hypot(s.truth[0] - s.est[0], s.truth[1] - s.est[1])])) }));
    if (run.closure !== null) {
      svg.append(el('line', { class: 'stop-line', x1: st.X(run.closure), x2: st.X(run.closure), y1: 8, y2: 104 }));
      svg.append(el('text', { class: 'ax', x: st.X(run.closure) + 5, y: 100 }, 'loop closed'));
    }
    svg.append(el('text', { class: 'ax', x: 52, y: 124 }, '0 s'));
    svg.append(el('text', { class: 'ax', x: 630, y: 124, 'text-anchor': 'end' }, `${T.toFixed(0)} s`));
  }

  const inputs = [slip, sensor, assumed];
  let pending = 0;
  const schedule = () => {
    asked = true;
    for (const i of inputs) need(fig, `#${i.id}-out`).textContent = `${Number(i.value).toFixed(2)}×`;
    inputs.forEach(fill);
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(recompute);
  };
  inputs.forEach((i) => i.addEventListener('input', schedule));
  need<HTMLButtonElement>(fig, '#sl-new').addEventListener('click', () => { seed += 1; schedule(); });
  need<HTMLButtonElement>(fig, '#sl-replay').addEventListener('click', () => { asked = true; replay(); });
  need<HTMLButtonElement>(fig, '#sl-reset').addEventListener('click', () => {
    slip.value = String(DEFAULT_SETTINGS.slip);
    sensor.value = String(DEFAULT_SETTINGS.sensor);
    assumed.value = String(DEFAULT_SETTINGS.assumed);
    seed = DEFAULT_SETTINGS.seed;
    schedule();
  });
  new ResizeObserver(() => draw()).observe(canvas);
  if (scene) scene.onrestore = draw;
  onThemeChange(() => {
    Object.assign(C, screenColors(fig));
    scene?.palette(C.bg, C.grid, C.grid2);
    draw();
  });
  inputs.forEach(fill);
  recompute();
}
