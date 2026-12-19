/**
 * The live quadrotor: flies the chosen scenario with src/lib/robotics/quadrotor.ts,
 * replays it in a 3D view, and draws the error and motor thrusts underneath.
 */
import {
  DEFAULT_GAINS, DEFAULT_GUST, QUAD, SCENARIOS, MOTORS, advise, physicalGains, rotation, simulate, wind,
  type Gains, type Run, type ScenarioId,
} from '../../lib/robotics/quadrotor';
import { View3D, el, onThemeChange, fill, need, screenColors, setCell, strip, type P3 } from './view3d';
import { R3, Rz, S, Scene, T, box, cylinder, hex, mul, sphere, type Mesh } from './scene3d';

const NB = ' ';
const cm = (m: number) => `${(m * 100).toFixed(1)}${NB}cm`;
const pct = (x: number) => `${Math.round(x * 100)}%`;
/** the drone is tiny next to its flight path, so draw it larger */
const DRAW_SCALE = 5;

export function mountQuadrotor(): void {
  const fig = document.getElementById('quad');
  if (!fig) return;
  const canvas = need<HTMLCanvasElement>(fig, '#qd-view');
  const svg = need<SVGSVGElement>(fig, '#qd-strip');
  const sel = need<HTMLSelectElement>(fig, '#qd-scenario');
  const pos = need<HTMLInputElement>(fig, '#qd-pos');
  const att = need<HTMLInputElement>(fig, '#qd-att');
  const gust = need<HTMLInputElement>(fig, '#qd-wind');
  const integ = need<HTMLInputElement>(fig, '#qd-int');
  const advice = need<HTMLElement>(fig, '#qd-advice');
  const status = need<HTMLElement>(fig, '#qd-status');
  const cells = { rms: need<HTMLElement>(fig, '#qd-rms'), drop: need<HTMLElement>(fig, '#qd-drop'), sat: need<HTMLElement>(fig, '#qd-sat') };
  const C = screenColors(fig);
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');

  const view = new View3D(canvas, { yaw: -2.25, pitch: 0.48, dist: 2.7, target: [0, 0, 0.75] }, () => draw());
  const scene = Scene.create(need<HTMLCanvasElement>(fig, 'canvas.gl'));
  let parts: { box: Mesh; cyl: Mesh; ball: Mesh } | null = null;
  if (scene) {
    scene.palette(C.bg, C.grid, C.grid2);
    parts = { box: scene.mesh(box()), cyl: scene.mesh(cylinder()), ball: scene.mesh(sphere(10)) };
  }
  const colors = { frame: hex('#59626a'), battery: hex('#8a939a'), motor: hex('#d2d7db'), blade: hex('#eef1f3') };
  let run: Run = simulate('figure8', DEFAULT_GAINS, DEFAULT_GUST);
  let id: ScenarioId = 'figure8';
  let refPath: P3[] = [];
  let frame = 0; // index into run.samples being shown
  let raf = 0;
  let t0 = 0;

  const gains = (): Gains => ({ posHz: Number(pos.value), attHz: Number(att.value), integral: integ.checked });

  function recompute(): void {
    id = sel.value as ScenarioId;
    const g = gains();
    run = simulate(id, g, Number(gust.value));
    const sc = SCENARIOS[id];
    refPath = [];
    for (let t = 0; t <= sc.duration; t += 0.05) refPath.push(sc.reference(t).p);
    const lim = sc.limits;
    setCell(cells.rms, cm(run.rms), run.rms < lim.rms);
    setCell(cells.drop, cm(run.drop), run.drop < lim.drop);
    setCell(cells.sat, pct(run.saturated), run.saturated < lim.saturated);
    cells.rms.querySelector('.lim')!.textContent = `after the first ${sc.scoreFrom}${NB}s, limit ${cm(lim.rms)}`;
    cells.drop.querySelector('.lim')!.textContent = `below the start, limit ${cm(lim.drop)}`;
    cells.sat.querySelector('.lim')!.textContent = `of control steps, limit ${pct(lim.saturated)}`;
    const hint = advise(run, g, id);
    advice.textContent = hint;
    advice.classList.toggle('ok', hint.startsWith('All'));
    status.textContent = `${sc.label}: path error ${cm(run.rms)}, height lost ${cm(run.drop)}, motors at a limit ${pct(run.saturated)}. ${hint}`;
    // the C++ gains block follows the sliders
    const k = physicalGains(g);
    const e = (v: number) => `${v.toExponential(2)}f`;
    need(fig!, '#qd-c-kx').textContent = e(k.kx);
    need(fig!, '#qd-c-kv').textContent = e(k.kv);
    need(fig!, '#qd-c-ki').textContent = e(k.ki);
    need(fig!, '#qd-c-kr').textContent = `${e(k.kR[0])}, ...`;
    need(fig!, '#qd-c-kw').textContent = `${e(k.kW[0])}, ...`;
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
    frame = 0;
    t0 = performance.now();
    const tick = (now: number) => {
      // real time, sped up 1.5 times so a run does not drag
      const t = ((now - t0) / 1000) * 1.5;
      frame = Math.max(0, Math.min(run.samples.length - 1, Math.floor(t / 0.01)));
      draw();
      if (frame < run.samples.length - 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  /** The drone as solids: frame, battery, arms, motors, spinning blades, and a blur disc per rotor tinted by its thrust. */
  function solids(s: Run['samples'][0]): void {
    if (!scene || !parts) return;
    const body = mul(T(s.p[0], s.p[1], s.p[2]), R3(rotation(s.q)), S(DRAW_SCALE));
    const put = (m: Float32Array) => mul(body, m);
    scene.draw(parts.box, put(mul(T(0, 0, 0.003), S(0.034, 0.034, 0.003))), { color: colors.frame });
    scene.draw(parts.box, put(mul(T(0, 0, 0.0085), S(0.026, 0.015, 0.008))), { color: colors.battery });
    scene.draw(parts.ball, put(mul(T(0.019, 0, 0.004), S(0.0022))), { color: hex(C.magenta), glow: 1.5, shadow: false });
    MOTORS.forEach(([mx, my, spin], i) => {
      const f = s.f[i]!;
      const atLimit = f <= 0.002 || f >= QUAD.fMax - 0.002;
      scene.draw(parts.box, put(mul(T(mx / 2, my / 2, 0.003), Rz(Math.atan2(my, mx)), S(Math.hypot(mx, my), 0.0045, 0.003))), { color: colors.frame });
      scene.draw(parts.cyl, put(mul(T(mx, my, 0.007), S(0.0042, 0.0042, 0.012))), { color: colors.motor, metal: 0.85 });
      // blades turn with the rotor's speed, which goes as the square root of thrust
      const angle = spin * s.t * (30 + 260 * Math.sqrt(Math.max(0, f) / QUAD.fMax));
      scene.draw(parts.box, put(mul(T(mx, my, 0.0135), Rz(angle), S(0.044, 0.0045, 0.0008))), { color: colors.blade });
      scene.draw(parts.cyl, put(mul(T(mx, my, 0.0138), S(0.0231, 0.0231, 0.0004))), {
        color: hex(atLimit ? C.amber : C.green), alpha: 0.86 - 0.16 * (f / QUAD.fMax), glow: 0.35, shadow: false,
      });
    });
  }

  function draw(): void {
    const s = run.samples[frame]!;
    if (scene) {
      scene.begin(view, [-1.6, -1.6, 3.2, 3.2], [0.25, 1], 1.7);
      solids(s);
      scene.end();
    }
    const c = view.begin(scene ? null : C.bg);
    if (!scene) {
      view.floor(1.5, 0.25, C.grid);
      view.line([[-1.5, -1.5, 0], [1.5, -1.5, 0], [1.5, 1.5, 0], [-1.5, 1.5, 0], [-1.5, -1.5, 0]], C.grid2, 1);
    }
    view.line(refPath, C.magenta, 1.4, [6, 4]);
    const shown = run.samples.slice(0, frame + 1);
    // the flown path, brighter toward the present
    const tail = shown.slice(-120);
    view.line(shown.map((p) => p.p), C.green, 1.6);
    c.globalAlpha = 0.35;
    view.line(tail.map((p) => p.p), C.green, 5);
    c.globalAlpha = 1;
    // height marker: a line down to the floor
    view.line([s.p, [s.p[0], s.p[1], 0]], C.dim, 1, [2, 3]);
    windStreaks(s.t);
    if (scene) {
      c.font = '500 11px Archivo, system-ui, sans-serif';
      c.fillStyle = C.dim;
      const wv = wind(s.t, Number(gust.value));
      c.fillText(`t = ${s.t.toFixed(1)} s    wind ${Math.hypot(wv[0], wv[1]).toFixed(1)} m/s`, 10, 18);
      return;
    }
    view.dot([s.p[0], s.p[1], 0], 2.5, C.dim);
    // without WebGL: the drone as lines, its arms and rotors rotated into the world
    const R = rotation(s.q);
    const toWorld = (b: P3): P3 => [
      s.p[0] + DRAW_SCALE * (R[0]! * b[0] + R[1]! * b[1] + R[2]! * b[2]),
      s.p[1] + DRAW_SCALE * (R[3]! * b[0] + R[4]! * b[1] + R[5]! * b[2]),
      s.p[2] + DRAW_SCALE * (R[6]! * b[0] + R[7]! * b[1] + R[8]! * b[2]),
    ];
    MOTORS.forEach(([mx, my], i) => {
      view.line([toWorld([0, 0, 0]), toWorld([mx, my, 0])], C.fg, 2);
      const ring: P3[] = [];
      for (let a = 0; a <= 24; a++) {
        const th = (a / 24) * Math.PI * 2;
        ring.push(toWorld([mx + 0.0231 * Math.cos(th), my + 0.0231 * Math.sin(th), 0.006]));
      }
      // rotors glow with their thrust, amber when at a limit
      const f = s.f[i]!;
      const atLimit = f <= 0.002 || f >= QUAD.fMax - 0.002;
      view.line(ring, atLimit ? C.amber : C.green, 1 + 2 * (f / QUAD.fMax));
    });
    // the nose, so its heading reads
    view.line([toWorld([0, 0, 0]), toWorld([0.03, 0, 0])], C.magenta, 2);
    // wind arrow in the corner
    const wv = wind(s.t, Number(gust.value));
    const speed = Math.hypot(wv[0], wv[1]);
    c.font = '500 11px Archivo, system-ui, sans-serif';
    c.fillStyle = C.dim;
    c.fillText(`t = ${s.t.toFixed(1)} s    wind ${speed.toFixed(1)} m/s`, 10, 18);
  }

  /** Faint streaks drifting with the wind, so its strength and direction can be seen. */
  function windStreaks(t: number): void {
    const w = wind(t, Number(gust.value));
    const speed = Math.hypot(w[0], w[1]);
    if (speed < 0.05) return;
    const ux = w[0] / speed;
    const uy = w[1] / speed;
    const c = view.ctx;
    c.globalAlpha = Math.min(0.5, 0.1 + speed / 8);
    for (let i = 0; i < 26; i++) {
      // fixed seeds per streak, carried along by the wind and wrapped inside the box
      const sx = ((i * 0.618) % 1) * 3 - 1.5;
      const sy = ((i * 0.377 + 0.2) % 1) * 3 - 1.5;
      const z = 0.3 + ((i * 0.271) % 1) * 1.2;
      const along = (((sx * ux + sy * uy + t * speed * 0.6) % 3) + 3) % 3 - 1.5;
      const across = -sx * uy + sy * ux;
      const p: P3 = [along * ux - across * uy, along * uy + across * ux, z];
      const len = 0.08 + speed * 0.04;
      view.line([p, [p[0] + ux * len, p[1] + uy * len, z]], C.cmd, 1);
    }
    c.globalAlpha = 1;
  }

  function drawStrip(): void {
    svg.replaceChildren();
    const sc = SCENARIOS[id];
    const T = sc.duration;
    const top = strip(svg, { x: 46, y: 8, w: 584, h: 66 }, T, 0, sc.limits.rms * 2.5);
    const bot = strip(svg, { x: 46, y: 92, w: 584, h: 62 }, T, 0, QUAD.fMax);
    for (const s of [top, bot]) {
      svg.append(el('rect', { class: 'pframe', x: s.X(0), y: s === top ? 8 : 92, width: 584, height: s === top ? 66 : 62 }));
    }
    svg.append(el('line', { class: 'lim-line', x1: top.X(0), x2: top.X(T), y1: top.Y(sc.limits.rms), y2: top.Y(sc.limits.rms) }));
    svg.append(el('text', { class: 'ax', x: 40, y: top.Y(sc.limits.rms) + 4, 'text-anchor': 'end' }, `${Math.round(sc.limits.rms * 100)} cm`));
    svg.append(el('text', { class: 'ax', x: 40, y: top.Y(0) + 4, 'text-anchor': 'end' }, '0'));
    svg.append(el('text', { class: 'ax ax-name', x: 52, y: 22 }, 'position error'));
    svg.append(el('path', { class: 'tr-pos', d: top.path(run.samples.map((s) => [s.t, s.err])) }));
    svg.append(el('line', { class: 'lim-line', x1: bot.X(0), x2: bot.X(T), y1: bot.Y(QUAD.fMax), y2: bot.Y(QUAD.fMax) }));
    svg.append(el('text', { class: 'ax', x: 40, y: bot.Y(QUAD.fMax) + 4, 'text-anchor': 'end' }, `${QUAD.fMax} N`));
    svg.append(el('text', { class: 'ax', x: 40, y: bot.Y(0) + 4, 'text-anchor': 'end' }, '0'));
    svg.append(el('text', { class: 'ax ax-name', x: 52, y: 106 }, 'motor thrusts'));
    for (let i = 0; i < 4; i++) svg.append(el('path', { class: 'tr-cmd', d: bot.path(run.samples.map((s) => [s.t, s.f[i]!])) }));
    svg.append(el('text', { class: 'ax', x: bot.X(T), y: 168, 'text-anchor': 'end' }, `${T} s`));
    svg.append(el('text', { class: 'ax', x: bot.X(0), y: 168 }, '0 s'));
    if (sc.upset) {
      svg.append(el('line', { class: 'stop-line', x1: top.X(sc.upset.t), x2: top.X(sc.upset.t), y1: 8, y2: 154 }));
      svg.append(el('text', { class: 'ax', x: top.X(sc.upset.t) + 5, y: 150 }, 'upset'));
    }
  }

  const sliders = [pos, att, gust];
  const outs: [HTMLInputElement, string, number][] = [[pos, '#qd-pos-out', 2], [att, '#qd-att-out', 1], [gust, '#qd-wind-out', 1]];
  let pending = 0;
  const schedule = () => {
    asked = true;
    for (const [input, out, digits] of outs) need(fig, out).textContent = Number(input.value).toFixed(digits);
    sliders.forEach(fill);
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(recompute);
  };
  sliders.forEach((s) => s.addEventListener('input', schedule));
  integ.addEventListener('change', schedule);
  sel.addEventListener('change', schedule);
  need<HTMLButtonElement>(fig, '#qd-replay').addEventListener('click', () => { asked = true; replay(); });
  need<HTMLButtonElement>(fig, '#qd-reset').addEventListener('click', () => {
    pos.value = String(DEFAULT_GAINS.posHz);
    att.value = String(DEFAULT_GAINS.attHz);
    gust.value = String(DEFAULT_GUST);
    integ.checked = DEFAULT_GAINS.integral;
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
