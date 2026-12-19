/**
 * A Crazyflie-sized quadrotor and the geometric tracking controller of
 * Lee, Leok, and McClamroch (2010), shared by the live demo and the tests.
 * firmware/se3_control.hpp is the same controller in C++ and is checked
 * against controlStep() here.
 *
 * World frame: x east, y north, z up. Body frame: x forward, y left, z up.
 */

export type V3 = [number, number, number];
/** unit quaternion, w first */
export type Quat = [number, number, number, number];

/** Physical parameters. Mass and inertia from Förster (2015), measured on a Crazyflie 2.0. */
export const QUAD = {
  m: 0.033,
  g: 9.81,
  J: [1.395e-5, 1.436e-5, 2.173e-5] as V3,
  /** centre to each motor, m (92 mm motor to motor) */
  arm: 0.046,
  /** yaw moment per newton of thrust, m: Förster's C_D / C_T */
  kappa: 0.0251,
  /** most one motor can push, N (its full-throttle speed in Förster's fit) */
  fMax: 0.148,
  /** motor time constant, s (an assumption; small motors run 15 to 40 ms) */
  tauMotor: 0.02,
  /** rotor drag against the air, N per m/s */
  drag: 0.009,
} as const;

/** Controller rate and the plant's integration step. */
export const RATE = { control: 500, physics: 1000 } as const;

export interface Gains {
  /** position loop natural frequency, Hz */
  posHz: number;
  /** attitude loop natural frequency, Hz */
  attHz: number;
  /** integral action on position, to remove a steady push such as wind */
  integral: boolean;
}
export const DEFAULT_GAINS: Gains = { posHz: 0.6, attHz: 4, integral: true };
export const GAIN_RANGE = { posHz: { min: 0.2, max: 1.5, step: 0.05 }, attHz: { min: 1, max: 15, step: 0.5 }, gust: { min: 0, max: 5, step: 0.5 } } as const;
export const DEFAULT_GUST = 2;
/** the controller never asks for more tilt than this, rad */
const MAX_TILT = (35 * Math.PI) / 180;
const DAMPING = 0.8;
const INT_LIMIT = 0.5;

/** Gains in SI units, as the C++ takes them. */
interface PhysicalGains {
  kx: number;
  kv: number;
  ki: number;
  kR: V3;
  kW: V3;
}
export function physicalGains(g: Gains): PhysicalGains {
  const wp = 2 * Math.PI * g.posHz;
  const wa = 2 * Math.PI * g.attHz;
  const kx = QUAD.m * wp * wp;
  return {
    kx,
    kv: 2 * DAMPING * QUAD.m * wp,
    ki: g.integral ? (kx * wp) / 5 : 0,
    kR: QUAD.J.map((j) => j * wa * wa) as V3,
    kW: QUAD.J.map((j) => 2 * DAMPING * j * wa) as V3,
  };
}

// ---------- small vector helpers ----------
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => scale(a, 1 / norm(a));

/** Rotation matrix, row-major, taking body vectors to the world frame. */
export function rotation([w, x, y, z]: Quat): number[] {
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
  ];
}
const col = (R: number[], c: number): V3 => [R[c]!, R[3 + c]!, R[6 + c]!];
/** angle between the body z axis and straight up, rad */
const tiltOf = (q: Quat) => Math.acos(Math.max(-1, Math.min(1, rotation(q)[8]!)));

// ---------- the controller ----------
export interface State {
  p: V3;
  v: V3;
  q: Quat;
  /** body angular velocity, rad/s */
  w: V3;
}
export interface Reference {
  p: V3;
  v: V3;
  a: V3;
  yaw: number;
}
interface ControlOut {
  /** motor thrusts, N, front-right then clockwise seen from above */
  f: [number, number, number, number];
  /** collective thrust and body moments before mixing */
  thrust: number;
  moment: V3;
}

/** Motor positions (x, y) and spin signs: front-right, back-right, back-left, front-left. */
const A = QUAD.arm / Math.SQRT2;
export const MOTORS: [number, number, number][] = [
  [A, -A, -1],
  [-A, -A, 1],
  [-A, A, -1],
  [A, A, 1],
];

/**
 * Thrust and moments to motor thrusts. When a motor would leave [0, fMax],
 * yaw goes first, then the collective shifts, then roll and pitch scale
 * down: staying level matters more than holding altitude or heading.
 */
export function mix(thrust: number, m: V3): [number, number, number, number] {
  const base = thrust / 4;
  const rp = MOTORS.map(([x, y]) => (y * m[0]) / (4 * A * A) - (x * m[1]) / (4 * A * A));
  const yaw = MOTORS.map(([, , s]) => (s * m[2]) / (4 * QUAD.kappa));
  const fits = (f: number[]) => f.every((v) => v >= -1e-6 && v <= QUAD.fMax + 1e-6);
  let f = rp.map((r, i) => base + r + yaw[i]!);
  if (!fits(f)) {
    // drop yaw, then fit the roll and pitch spread inside the motor range
    let spread = rp;
    const lo = Math.min(...spread);
    const hi = Math.max(...spread);
    if (hi - lo > QUAD.fMax) spread = spread.map((r) => (r * QUAD.fMax) / (hi - lo));
    const sLo = Math.min(...spread);
    const sHi = Math.max(...spread);
    const shifted = Math.min(Math.max(base, -sLo), QUAD.fMax - sHi);
    f = spread.map((r) => shifted + r);
    // add back whatever yaw still fits
    const room = Math.min(...f.map((v, i) => {
      const y = yaw[i]!;
      return y > 0 ? (QUAD.fMax - v) / y : y < 0 ? v / -y : Infinity;
    }));
    const k = Math.max(0, Math.min(1, room));
    f = f.map((v, i) => v + k * yaw[i]!);
  }
  return f.map((v) => Math.min(QUAD.fMax, Math.max(0, v))) as [number, number, number, number];
}

/** The integral state the controller carries between steps. */
interface ControllerMemory {
  integral: V3;
}
export const freshMemory = (): ControllerMemory => ({ integral: [0, 0, 0] });

/**
 * One controller step: position and velocity errors give a desired force,
 * its direction gives the desired attitude, and the attitude error on SO(3)
 * gives the moments. The desired angular velocity is taken as zero, which
 * the slow references here allow.
 */
export function controlStep(s: State, r: Reference, k: PhysicalGains, mem: ControllerMemory, dt: number): ControlOut {
  const ex = sub(s.p, r.p);
  const ev = sub(s.v, r.v);
  if (k.ki > 0) {
    mem.integral = mem.integral.map((v, i) => Math.max(-INT_LIMIT, Math.min(INT_LIMIT, v + ex[i]! * dt))) as V3;
  }
  // desired force: feedback, gravity, and the reference's own acceleration
  let F: V3 = add(add(scale(ex, -k.kx), scale(ev, -k.kv)), add(scale(mem.integral, -k.ki), scale(add(r.a, [0, 0, QUAD.g]), QUAD.m)));
  // never ask for more tilt than MAX_TILT, nor for a push downward
  F[2] = Math.max(F[2], 0.2 * QUAD.m * QUAD.g);
  const h = Math.hypot(F[0], F[1]);
  const hMax = F[2] * Math.tan(MAX_TILT);
  if (h > hMax) F = [(F[0] * hMax) / h, (F[1] * hMax) / h, F[2]];

  const R = rotation(s.q);
  const thrust = Math.max(0, dot(F, col(R, 2)));
  const b3 = unit(F);
  const b2 = unit(cross(b3, [Math.cos(r.yaw), Math.sin(r.yaw), 0]));
  const b1 = cross(b2, b3);
  const Rd = [b1[0], b2[0], b3[0], b1[1], b2[1], b3[1], b1[2], b2[2], b3[2]];

  // eR = vee(Rdᵀ R − Rᵀ Rd) / 2
  const E = new Array<number>(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    let a = 0;
    let b = 0;
    for (let n = 0; n < 3; n++) { a += Rd[n * 3 + i]! * R[n * 3 + j]!; b += R[n * 3 + i]! * Rd[n * 3 + j]!; }
    E[i * 3 + j] = a - b;
  }
  // Lee (2012): divide by sqrt(1 + tr(Rdᵀ R)) so the error keeps
  // growing all the way to 180°, where the plain error would fade to zero.
  const tr = Rd[0]! * R[0]! + Rd[3]! * R[3]! + Rd[6]! * R[6]! + Rd[1]! * R[1]! + Rd[4]! * R[4]! + Rd[7]! * R[7]! + Rd[2]! * R[2]! + Rd[5]! * R[5]! + Rd[8]! * R[8]!;
  const d = 2 * Math.sqrt(Math.max(1 + tr, 0.01));
  const eR: V3 = [E[7]! / d, E[2]! / d, E[3]! / d];
  const Jw: V3 = [QUAD.J[0] * s.w[0], QUAD.J[1] * s.w[1], QUAD.J[2] * s.w[2]];
  const gyro = cross(s.w, Jw);
  const moment: V3 = [0, 1, 2].map((i) => -k.kR[i]! * eR[i]! - k.kW[i]! * s.w[i]! + gyro[i]!) as V3;
  return { f: mix(thrust, moment), thrust, moment };
}

// ---------- the plant ----------
interface Plant extends State {
  /** actual motor thrusts, lagging the commands */
  f: number[];
}

/** Wind velocity at time t for a gust strength of W m/s: a steady part and two slower gusts. */
export function wind(t: number, W: number): V3 {
  const s = W * (0.6 + 0.25 * Math.sin(0.9 * t) + 0.15 * Math.sin(2.3 * t + 1));
  return [0.93 * s, 0.37 * s, 0.1 * W * Math.sin(1.7 * t)];
}

function derivative(x: Plant, cmd: number[], windV: V3, push: V3): Plant {
  const R = rotation(x.q);
  const F = x.f.reduce((a, b) => a + b, 0);
  const thrustW = scale(col(R, 2), F);
  const dragF = scale(sub(windV, x.v), QUAD.drag);
  const acc = add(scale(add(add(thrustW, dragF), push), 1 / QUAD.m), [0, 0, -QUAD.g]);
  const tau: V3 = [0, 0, 0];
  x.f.forEach((fi, i) => {
    const [mx, my, sp] = MOTORS[i]!;
    tau[0] += my * fi;
    tau[1] -= mx * fi;
    tau[2] += sp * QUAD.kappa * fi;
  });
  const Jw: V3 = [QUAD.J[0] * x.w[0], QUAD.J[1] * x.w[1], QUAD.J[2] * x.w[2]];
  const g = cross(x.w, Jw);
  const dw: V3 = [0, 1, 2].map((i) => (tau[i]! - g[i]!) / QUAD.J[i]!) as V3;
  const [qw, qx, qy, qz] = x.q;
  const [wx, wy, wz] = x.w;
  const dq: Quat = [
    0.5 * (-qx * wx - qy * wy - qz * wz),
    0.5 * (qw * wx + qy * wz - qz * wy),
    0.5 * (qw * wy - qx * wz + qz * wx),
    0.5 * (qw * wz + qx * wy - qy * wx),
  ];
  return { p: x.v, v: acc, q: dq, w: dw, f: x.f.map((fi, i) => (cmd[i]! - fi) / QUAD.tauMotor) };
}
function axpy(x: Plant, d: Plant, h: number): Plant {
  return {
    p: add(x.p, scale(d.p, h)),
    v: add(x.v, scale(d.v, h)),
    q: x.q.map((v, i) => v + h * d.q[i]!) as Quat,
    w: add(x.w, scale(d.w, h)),
    f: x.f.map((v, i) => v + h * d.f[i]!),
  };
}

// ---------- scenarios ----------
export type ScenarioId = 'figure8' | 'step' | 'flip';
interface Scenario {
  id: ScenarioId;
  label: string;
  duration: number;
  /** errors before this time are not scored: the drone is still getting going */
  scoreFrom: number;
  reference: (t: number) => Reference;
  start: State;
  /** a sudden upset applied once: the attitude it forces, at this time */
  upset?: { t: number; q: Quat; w: V3 };
  /** pass limits: RMS position error (m), height lost below the start (m), share of steps with a motor at a limit */
  limits: { rms: number; drop: number; saturated: number };
}
const HOVER: V3 = [0, 0, 1];
const still = (p: V3): Reference => ({ p, v: [0, 0, 0], a: [0, 0, 0], yaw: 0 });
const level: Quat = [1, 0, 0, 0];

export const SCENARIOS: Record<ScenarioId, Scenario> = {
  figure8: {
    id: 'figure8',
    label: 'Figure eight',
    duration: 12,
    scoreFrom: 2,
    limits: { rms: 0.03, drop: 0.1, saturated: 0.1 },
    start: { p: [0, 0, 1], v: [0, 0, 0], q: level, w: [0, 0, 0] },
    // a lemniscate 1.6 m wide, once every 8 s, at 1 m; starts at rest at the crossing
    reference: (t) => {
      const w = (2 * Math.PI) / 8;
      // ease in over the first two seconds (a smoothstep) so the reference starts at rest
      const u = Math.min(t / 2, 1);
      const e = u * u * (3 - 2 * u);
      const de = t >= 2 ? 0 : 3 * u * (1 - u);
      const dde = t >= 2 ? 0 : 1.5 * (1 - 2 * u);
      const A = 0.8;
      const x = A * Math.sin(w * t), dx = A * w * Math.cos(w * t), ddx = -A * w * w * Math.sin(w * t);
      const y = (A / 2) * Math.sin(2 * w * t), dy = A * w * Math.cos(2 * w * t), ddy = -2 * A * w * w * Math.sin(2 * w * t);
      return {
        p: [e * x, e * y, 1],
        v: [de * x + e * dx, de * y + e * dy, 0],
        a: [dde * x + 2 * de * dx + e * ddx, dde * y + 2 * de * dy + e * ddy, 0],
        yaw: 0,
      };
    },
  },
  step: {
    id: 'step',
    label: 'Step to a waypoint',
    duration: 6,
    scoreFrom: 4,
    limits: { rms: 0.03, drop: 0.1, saturated: 0.1 },
    start: { p: HOVER, v: [0, 0, 0], q: level, w: [0, 0, 0] },
    reference: (t) => still(t < 0.5 ? HOVER : [1, 0.5, 1.4]),
  },
  flip: {
    id: 'flip',
    label: 'Recover from a 150° upset',
    duration: 5,
    scoreFrom: 3.5,
    limits: { rms: 0.05, drop: 0.6, saturated: 0.3 },
    start: { p: HOVER, v: [0, 0, 0], q: level, w: [0, 0, 0] },
    reference: () => still(HOVER),
    // knocked 150° about the forward axis, still turning at 1 rev/s
    upset: { t: 0.5, q: [Math.cos((75 * Math.PI) / 180), Math.sin((75 * Math.PI) / 180), 0, 0], w: [6.3, 0, 0] },
  },
};

export interface Sample {
  t: number;
  p: V3;
  q: Quat;
  ref: V3;
  f: number[];
  err: number;
}
export interface Run {
  samples: Sample[];
  /** RMS position error over the scored part, m */
  rms: number;
  /** most height lost below where it started, m */
  drop: number;
  /** fraction of control steps with a motor at 0 or fMax */
  saturated: number;
  /** largest tilt, rad */
  maxTilt: number;
  /** the drone hit the ground (z < 0) */
  crashed: boolean;
}


/** Fly one scenario. Samples every 10 ms for drawing. */
export function simulate(id: ScenarioId, gains: Gains, gust: number): Run {
  const sc = SCENARIOS[id];
  const k = physicalGains(gains);
  const mem = freshMemory();
  const hover = (QUAD.m * QUAD.g) / 4;
  let x: Plant = { ...sc.start, p: [...sc.start.p], v: [...sc.start.v], q: [...sc.start.q], w: [...sc.start.w], f: [hover, hover, hover, hover] };
  const h = 1 / RATE.physics;
  const every = RATE.physics / RATE.control;
  const n = Math.round(sc.duration * RATE.physics);
  let cmd = [hover, hover, hover, hover];
  const samples: Sample[] = [];
  let se = 0;
  let scored = 0;
  let drop = 0;
  let sat = 0;
  let steps = 0;
  let maxTilt = 0;
  let crashed = false;
  let upset = false;
  for (let i = 0; i <= n; i++) {
    const t = i * h;
    if (sc.upset && !upset && t >= sc.upset.t) {
      upset = true;
      x = { ...x, q: [...sc.upset.q], w: [...sc.upset.w] };
    }
    const ref = sc.reference(t);
    if (i % every === 0) {
      cmd = controlStep(x, ref, k, mem, 1 / RATE.control).f;
      steps++;
      if (cmd.some((f) => f <= 1e-9 || f >= QUAD.fMax - 1e-9)) sat++;
    }
    const err = norm(sub(x.p, ref.p));
    if (t >= sc.scoreFrom) { se += err * err; scored++; }
    drop = Math.max(drop, sc.start.p[2] - x.p[2]);
    maxTilt = Math.max(maxTilt, tiltOf(x.q));
    if (x.p[2] < 0) crashed = true;
    if (i % 10 === 0) samples.push({ t, p: [...x.p], q: [...x.q], ref: [...ref.p], f: [...x.f], err });
    if (i === n) break;
    // RK4 over one physics step, with the command and wind held
    const wv = wind(t, gust);
    const none: V3 = [0, 0, 0];
    const k1 = derivative(x, cmd, wv, none);
    const k2 = derivative(axpy(x, k1, h / 2), cmd, wv, none);
    const k3 = derivative(axpy(x, k2, h / 2), cmd, wv, none);
    const k4 = derivative(axpy(x, k3, h), cmd, wv, none);
    x = {
      p: add(x.p, scale(add(add(k1.p, scale(k2.p, 2)), add(scale(k3.p, 2), k4.p)), h / 6)),
      v: add(x.v, scale(add(add(k1.v, scale(k2.v, 2)), add(scale(k3.v, 2), k4.v)), h / 6)),
      q: x.q.map((v, j) => v + (h / 6) * (k1.q[j]! + 2 * k2.q[j]! + 2 * k3.q[j]! + k4.q[j]!)) as Quat,
      w: add(x.w, scale(add(add(k1.w, scale(k2.w, 2)), add(scale(k3.w, 2), k4.w)), h / 6)),
      f: x.f.map((v, j) => v + (h / 6) * (k1.f[j]! + 2 * k2.f[j]! + 2 * k3.f[j]! + k4.f[j]!)),
    };
    const qn = Math.hypot(...x.q);
    x.q = x.q.map((v) => v / qn) as Quat;
  }
  return { samples, rms: Math.sqrt(se / Math.max(1, scored)), drop, saturated: sat / Math.max(1, steps), maxTilt, crashed };
}

/** One hint at a time, like the planner: what to change first. */
export function advise(run: Run, gains: Gains, id: ScenarioId): string {
  const lim = SCENARIOS[id].limits;
  if (run.crashed) return 'It hit the ground. Raise the attitude bandwidth so it rights itself sooner.';
  if (gains.attHz < 3 * gains.posHz) return 'Keep the attitude loop at least three times faster than the position loop.';
  if (run.saturated > lim.saturated) return 'The motors spend too long at their limits. Lower the attitude bandwidth.';
  if (run.drop > lim.drop) return 'Too much height lost. Raise the attitude bandwidth.';
  if (run.rms > lim.rms) return gains.integral ? 'Tracking error is high. Raise the position bandwidth.' : 'Wind pushes it off the path. Turn on integral action.';
  return 'All three requirements pass.';
}
