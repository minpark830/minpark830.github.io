/**
 * The live arm: runs the pick-and-place task from src/lib/robotics/arm.ts,
 * replays it in 3D, and plots the joint speeds against their limit.
 */
import { BLOCK, DEFAULT_TASK, MAX_JOINT_SPEED, REQUIREMENTS, advise, runTask, skeleton, type Task, type TaskRun } from '../../lib/robotics/arm';
import { View3D, el, onThemeChange, fill, need, screenColors, setCell, strip, type P3 } from './view3d';
import { Rx, Ry, Rz, S, Scene, T, box, cylinder, hex, mul, type Mesh } from './scene3d';

const NB = ' ';
const mm = (m: number) => `${(m * 1000).toFixed(2)}${NB}mm`;

export function mountArm(): void {
  const fig = document.getElementById('arm');
  if (!fig) return;
  const canvas = need<HTMLCanvasElement>(fig, '#arm-view');
  // Points stay on the drawn table, whether placed by click or by keyboard.
  const TABLE = [-0.28, -0.32, 0.64, 0.64] as const;
  const onTable = ([x, y]: [number, number]): [number, number] => [
    Math.min(Math.max(x, TABLE[0]), TABLE[0] + TABLE[2]),
    Math.min(Math.max(y, TABLE[1]), TABLE[1] + TABLE[3]),
  ];

  const svg = need<SVGSVGElement>(fig, '#arm-strip');
  const time = need<HTMLInputElement>(fig, '#arm-time-in');
  const cart = need<HTMLInputElement>(fig, '#arm-cart');
  const advice = need<HTMLElement>(fig, '#arm-advice');
  const status = need<HTMLElement>(fig, '#arm-status');
  const cells = { dev: need<HTMLElement>(fig, '#arm-dev'), speed: need<HTMLElement>(fig, '#arm-speed'), time: need<HTMLElement>(fig, '#arm-time') };
  const C = screenColors(fig);
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const view = new View3D(canvas, { yaw: -0.75, pitch: 0.4, dist: 0.8, target: [0.08, 0.04, 0.09] }, () => draw());

  const scene = Scene.create(need<HTMLCanvasElement>(fig, 'canvas.gl'));
  let parts: { box: Mesh; cyl: Mesh } | null = null;
  if (scene) {
    scene.palette(C.bg, C.grid, C.grid2);
    parts = { box: scene.mesh(box()), cyl: scene.mesh(cylinder()) };
  }
  const colors = { servo: hex('#2f3438'), metal: hex('#c4cacf'), base: hex('#3b4146'), block: hex(C.amber) };

  /** The arm as solids: a base, a servo at each joint, aluminium links, and a two-finger gripper. */
  function solids(f: TaskRun['frames'][0]): void {
    if (!scene || !parts) return;
    const pts = skeleton(f.q);
    const yaw = f.q[0];
    const turn = Rz(yaw);
    scene.draw(parts.cyl, mul(T(0, 0, 0.012), S(0.045, 0.045, 0.024)), { color: colors.base });
    scene.draw(parts.cyl, mul(T(0, 0, 0.05), S(0.026, 0.026, 0.055)), { color: colors.servo });
    // each link: a flat aluminium bar in the arm's plane, from one joint to the next
    let angle = 0;
    for (let k = 1; k < 4; k++) {
      const a = pts[k]!;
      const b = pts[k + 1]!;
      angle += f.q[k]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const last = k === 3;
      // the last link stops short of the tip, where the gripper takes over
      const bar = last ? len - 0.045 : len;
      const mid: P3 = [a[0] + ((b[0] - a[0]) * bar) / (2 * len), a[1] + ((b[1] - a[1]) * bar) / (2 * len), a[2] + ((b[2] - a[2]) * bar) / (2 * len)];
      scene.draw(parts.box, mul(T(...mid), turn, Ry(-angle), S(bar, 0.026, 0.012)), { color: colors.metal, metal: 0.7 });
      // the servo that drives this link, its axis across the arm
      scene.draw(parts.box, mul(T(...a), turn, Ry(-angle), S(0.036, 0.034, 0.03)), { color: colors.servo });
      scene.draw(parts.cyl, mul(T(...a), turn, Rx(Math.PI / 2), S(0.012, 0.012, 0.046)), { color: colors.metal, metal: 0.9 });
    }
    // gripper: a palm across the wrist and two fingers that open and close across the arm
    const tip = pts[4]!;
    const dir: P3 = [Math.cos(angle) * Math.cos(yaw), Math.cos(angle) * Math.sin(yaw), Math.sin(angle)];
    const palm: P3 = [tip[0] - dir[0] * 0.04, tip[1] - dir[1] * 0.04, tip[2] - dir[2] * 0.04];
    scene.draw(parts.box, mul(T(...palm), turn, Ry(-angle), S(0.016, 0.05, 0.024)), { color: colors.servo });
    const gap = 0.006 + 0.016 * f.open;
    for (const side of [-1, 1]) {
      const along: P3 = [tip[0] - dir[0] * 0.018, tip[1] - dir[1] * 0.018, tip[2] - dir[2] * 0.018];
      const off: P3 = [-Math.sin(yaw) * gap * side, Math.cos(yaw) * gap * side, 0];
      scene.draw(parts.box, mul(T(along[0] + off[0], along[1] + off[1], along[2] + off[2]), turn, Ry(-angle), S(0.04, 0.005, 0.02)), { color: colors.metal, metal: 0.6 });
    }
    scene.draw(parts.box, mul(T(...f.block), S(BLOCK)), { color: colors.block });
  }

  let task: Task = { ...DEFAULT_TASK, pick: [...DEFAULT_TASK.pick], place: [...DEFAULT_TASK.place] };
  let run: TaskRun = runTask(task);
  let frame = 0;
  let raf = 0;

  view.onClick = (x, y) => {
    const hit = view.unproject(x, y, 0);
    if (!hit) return;
    const which = fig.querySelector<HTMLInputElement>('input[name="arm-click"]:checked')?.value ?? 'pick';
    const point = onTable([Math.round(hit[0] * 1000) / 1000, Math.round(hit[1] * 1000) / 1000]);
    if (which === 'pick') task.pick = point;
    else task.place = point;
    asked = true;
    recompute();
  };

  // The same move from the keyboard: arrows nudge the chosen point across the table.
  canvas.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 0.002 : 0.01;
    const d: Record<string, [number, number]> = { ArrowRight: [step, 0], ArrowLeft: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    const move = d[e.key];
    if (!move || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const which = fig.querySelector<HTMLInputElement>('input[name="arm-click"]:checked')?.value ?? 'pick';
    const p = which === 'pick' ? task.pick : task.place;
    const next = onTable([Math.round((p[0] + move[0]) * 1000) / 1000, Math.round((p[1] + move[1]) * 1000) / 1000]);
    if (which === 'pick') task.pick = next;
    else task.place = next;
    asked = true;
    schedule();
  });

  function recompute(): void {
    task = { ...task, moveTime: Number(time.value), cartesian: cart.checked };
    run = runTask(task);
    const reach = run.unreachable === null;
    setCell(cells.dev, reach ? mm(run.deviation) : 'out of reach', reach && run.deviation < REQUIREMENTS.deviation);
    setCell(cells.speed, `${run.peakSpeed.toFixed(2)}${NB}rad/s`, reach && run.peakSpeed < REQUIREMENTS.peakSpeed);
    setCell(cells.time, `${run.cycleTime.toFixed(1)}${NB}s`, null);
    const hint = advise(run, task);
    advice.textContent = hint;
    advice.classList.toggle('ok', hint.startsWith('Both'));
    status.textContent = `Drift ${mm(run.deviation)}, fastest joint ${run.peakSpeed.toFixed(2)} radians per second, cycle ${run.cycleTime.toFixed(1)} seconds. ${hint}`;
    const pt = ([x, y]: [number, number]) => `${Math.round(x * 1000)}, ${Math.round(y * 1000)}`;
    need(fig!, '#arm-c-pick').textContent = pt(task.pick);
    need(fig!, '#arm-c-place').textContent = pt(task.place);
    need(fig!, '#arm-c-time').textContent = `${task.moveTime.toFixed(1)}f`;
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
      frame = run.frames.length - 1;
      draw();
      return;
    }
    const t0 = performance.now();
    const tick = (now: number) => {
      frame = Math.max(0, Math.min(run.frames.length - 1, Math.floor((now - t0) / 10)));
      draw();
      if (frame < run.frames.length - 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  function cube(c: P3, s: number, color: string): void {
    const h = s / 2;
    const v = (dx: number, dy: number, dz: number): P3 => [c[0] + dx * h, c[1] + dy * h, c[2] + dz * h];
    for (const z of [-1, 1]) view.line([v(-1, -1, z), v(1, -1, z), v(1, 1, z), v(-1, 1, z), v(-1, -1, z)], color, 1.5);
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) view.line([v(x, y, -1), v(x, y, 1)], color, 1.5);
  }

  function ring(c: P3, r: number, color: string, dash: number[] = []): void {
    const pts: P3[] = [];
    for (let a = 0; a <= 32; a++) pts.push([c[0] + r * Math.cos((a / 32) * Math.PI * 2), c[1] + r * Math.sin((a / 32) * Math.PI * 2), c[2]]);
    view.line(pts, color, 1.4, dash);
  }

  function draw(): void {
    const fr = run.frames[frame]!;
    if (scene) {
      scene.begin(view, [...TABLE], [0.05, 0.25], 0.34);
      solids(fr);
      scene.end();
    }
    const c = view.begin(scene ? null : C.bg);
    if (!scene) view.floor(0.3, 0.05, C.grid2, [0.05, 0]);
    // how far the gripper can reach straight down, on the table
    const f = run.frames[frame]!;
    // the two points: where the block starts, and where it goes
    ring([task.pick[0], task.pick[1], 0], 0.02, C.green, [3, 3]);
    ring([task.place[0], task.place[1], 0], 0.02, C.magenta, [3, 3]);
    view.label([task.pick[0], task.pick[1], 0], 'block', C.dim, 10, 14);
    view.label([task.place[0], task.place[1], 0], 'drop', C.dim, 10, 14);
    for (const [x, y] of [task.pick, task.place]) view.line([[x, y, 0], [x, y, 0.1]], C.magenta, 1.2, [5, 4]);
    view.line(run.frames.slice(0, frame + 1).map((fr) => [fr.tip.x, fr.tip.y, fr.tip.z]), C.green, 1.6);
    if (scene) {
      c.font = '500 11px Archivo, system-ui, sans-serif';
      c.fillStyle = C.dim;
      c.fillText(`t = ${fr.t.toFixed(1)} s    ${fr.segment}`, 10, 18);
      return;
    }
    // without WebGL: the base, then the links and joints as lines
    ring([0, 0, 0], 0.03, C.dim);
    ring([0, 0, 0.077], 0.02, C.dim);
    const pts = skeleton(f.q);
    view.line(pts, C.fg, 5);
    pts.slice(1, 4).forEach((p) => view.dot(p, 4.5, C.cmd));
    // the gripper: two fingers either side of the tip, across the arm
    const tip = pts[4]!;
    const yaw = f.q[0];
    const side: P3 = [-Math.sin(yaw), Math.cos(yaw), 0];
    const gap = 0.006 + 0.016 * f.open;
    for (const k of [-1, 1]) {
      const base: P3 = [tip[0] + side[0] * gap * k, tip[1] + side[1] * gap * k, tip[2] + 0.02];
      view.line([base, [base[0], base[1], tip[2] - 0.004]], C.fg, 3);
    }
    cube(f.block, BLOCK, C.amber);
    c.font = '500 11px Archivo, system-ui, sans-serif';
    c.fillStyle = C.dim;
    c.fillText(`t = ${f.t.toFixed(1)} s    ${f.segment}`, 10, 18);
  }

  function drawStrip(): void {
    svg.replaceChildren();
    const T = run.cycleTime;
    const top = MAX_JOINT_SPEED * 1.4;
    const s = strip(svg, { x: 46, y: 8, w: 584, h: 96 }, T, 0, top);
    svg.append(el('rect', { class: 'pframe', x: s.X(0), y: 8, width: 584, height: 96 }));
    svg.append(el('line', { class: 'lim-line', x1: s.X(0), x2: s.X(T), y1: s.Y(MAX_JOINT_SPEED), y2: s.Y(MAX_JOINT_SPEED) }));
    svg.append(el('text', { class: 'ax', x: 40, y: s.Y(MAX_JOINT_SPEED) + 4, 'text-anchor': 'end' }, `${MAX_JOINT_SPEED} rad/s`));
    svg.append(el('text', { class: 'ax', x: 40, y: s.Y(0) + 4, 'text-anchor': 'end' }, '0'));
    svg.append(el('text', { class: 'ax ax-name', x: 52, y: 22 }, 'joint speeds'));
    for (let k = 0; k < 4; k++) {
      const pts: [number, number][] = [];
      for (let i = 1; i < run.frames.length; i++) {
        const a = run.frames[i - 1]!;
        const b = run.frames[i]!;
        pts.push([b.t, Math.abs(b.q[k]! - a.q[k]!) / (b.t - a.t)]);
      }
      svg.append(el('path', { class: 'tr-cmd', d: s.path(pts) }));
    }
    svg.append(el('text', { class: 'ax', x: s.X(0), y: 124 }, '0 s'));
    svg.append(el('text', { class: 'ax', x: s.X(T), y: 124, 'text-anchor': 'end' }, `${T.toFixed(1)} s`));
  }

  let pending = 0;
  const schedule = () => {
    asked = true;
    need(fig, '#arm-time-out').textContent = Number(time.value).toFixed(1);
    fill(time);
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(recompute);
  };
  time.addEventListener('input', schedule);
  cart.addEventListener('change', schedule);
  need<HTMLButtonElement>(fig, '#arm-replay').addEventListener('click', () => { asked = true; replay(); });
  need<HTMLButtonElement>(fig, '#arm-reset').addEventListener('click', () => {
    task = { ...DEFAULT_TASK, pick: [...DEFAULT_TASK.pick], place: [...DEFAULT_TASK.place] };
    time.value = String(DEFAULT_TASK.moveTime);
    cart.checked = DEFAULT_TASK.cartesian;
    schedule();
  });
  new ResizeObserver(() => draw()).observe(canvas);
  if (scene) scene.onrestore = draw;
  onThemeChange(() => {
    Object.assign(C, screenColors(fig));
    scene?.palette(C.bg, C.grid, C.grid2);
    draw();
  });
  fill(time);
  recompute();
}
