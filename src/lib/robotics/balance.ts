/**
 * A two-wheeled self-balancing robot (a wheeled inverted pendulum, in the
 * plane), balanced by LQR or by a hand-tuned cascaded PID. Shared by the
 * live demo and the tests; firmware/lqr.hpp designs the same LQR gains in C++.
 *
 * State: x (axle position, m), ẋ, θ (body tilt from upright, positive
 * leaning forward, rad), θ̇. Input: motor torque between body and wheels, N·m.
 */

export type Vec4 = [number, number, number, number];
export type Mat4 = number[][];

/** A small robot: a 1 kg body on 70 mm wheels. Values chosen for this demo. */
export const BOT = {
  /** body mass, kg, and its center of mass above the axle, m */
  M: 1.0,
  l: 0.1,
  /** body inertia about its center of mass, kg·m² (a 20 cm rod) */
  I: (1.0 * 0.2 * 0.2) / 12,
  /** both wheels together: mass, radius, inertia */
  m: 0.1,
  r: 0.035,
  Iw: 0.5 * 0.1 * 0.035 * 0.035,
  g: 9.81,
  /** viscous friction in the motors, N·m·s */
  b: 0.002,
  /** most torque the two motors give together, N·m */
  tauMax: 0.6,
} as const;

export const RATE = { control: 200, physics: 1000 } as const;

/** Nonlinear dynamics: accelerations of x and θ, with a horizontal push F at the body's center of mass. */
export function accel(s: Vec4, tau: number, F = 0): [number, number] {
  const { M, l, I, m, r, Iw, g, b } = BOT;
  const [, xd, th, thd] = s;
  const c = Math.cos(th);
  const sn = Math.sin(th);
  // wheel turns relative to the body at (ẋ/r − θ̇): friction opposes that
  const fr = b * (xd / r - thd);
  const a11 = M + m + Iw / (r * r);
  const a12 = M * l * c;
  const a22 = I + M * l * l;
  const b1 = (tau - fr) / r + M * l * sn * thd * thd + F;
  const b2 = M * g * l * sn - (tau - fr) + F * l * c;
  const det = a11 * a22 - a12 * a12;
  return [(b1 * a22 - a12 * b2) / det, (a11 * b2 - a12 * b1) / det];
}

const deriv = (s: Vec4, tau: number, F: number): Vec4 => {
  const [xdd, thdd] = accel(s, tau, F);
  return [s[1], xdd, s[3], thdd];
};

/** Continuous-time linearization about upright, by central differences. */
export function linearize(): { A: Mat4; B: number[] } {
  const h = 1e-6;
  const zero: Vec4 = [0, 0, 0, 0];
  const A: Mat4 = [0, 1, 2, 3].map(() => [0, 0, 0, 0]);
  for (let j = 0; j < 4; j++) {
    const p = [...zero] as Vec4;
    const n = [...zero] as Vec4;
    p[j] = h;
    n[j] = -h;
    const dp = deriv(p, 0, 0);
    const dn = deriv(n, 0, 0);
    for (let i = 0; i < 4; i++) A[i]![j] = (dp[i]! - dn[i]!) / (2 * h);
  }
  const up = deriv(zero, h, 0);
  const dn = deriv(zero, -h, 0);
  return { A, B: up.map((v, i) => (v - dn[i]!) / (2 * h)) };
}

// ---------- small dense linear algebra ----------
const matmul = (X: number[][], Y: number[][]) => X.map((row) => Y[0]!.map((_, j) => row.reduce((s, v, k) => s + v * Y[k]![j]!, 0)));
const transpose = (X: number[][]) => X[0]!.map((_, j) => X.map((row) => row[j]!));
const add = (X: number[][], Y: number[][]) => X.map((row, i) => row.map((v, j) => v + Y[i]![j]!));
const eye = (n: number): number[][] => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));

/** Zero-order-hold discretization: exp([[A, B], [0, 0]]·T), by scaling and squaring a Taylor series. */
export function discretize(A: Mat4, B: number[], T: number): { Ad: Mat4; Bd: number[] } {
  const n = 5;
  const Z = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i < 4 ? (j < 4 ? A[i]![j]! : B[i]!) * T : 0)));
  const norm = Math.max(...Z.map((row) => row.reduce((s, v) => s + Math.abs(v), 0)));
  const k = Math.max(0, Math.ceil(Math.log2(norm / 0.5)));
  const S = Z.map((row) => row.map((v) => v / 2 ** k));
  let E = eye(n);
  let term = eye(n);
  for (let i = 1; i <= 12; i++) {
    term = matmul(term, S).map((row) => row.map((v) => v / i));
    E = add(E, term);
  }
  for (let i = 0; i < k; i++) E = matmul(E, E);
  return { Ad: E.slice(0, 4).map((row) => row.slice(0, 4)), Bd: E.slice(0, 4).map((row) => row[4]!) };
}

/** Discrete-time LQR: iterate the Riccati equation to convergence and return K for u = −K x. */
export function dlqr(Ad: Mat4, Bd: number[], Q: Vec4, R: number): { K: Vec4; P: Mat4; iterations: number } {
  let P: Mat4 = eye(4).map((row, i) => row.map((v) => v * Q[i]!));
  const At = transpose(Ad);
  const Bc = Bd.map((v) => [v]);
  let K: Vec4 = [0, 0, 0, 0];
  let it = 0;
  for (; it < 20000; it++) {
    const PB = matmul(P, Bc); // 4×1
    const BtPB = Bd.reduce((s, v, i) => s + v * PB[i]![0]!, 0);
    const BtPA = matmul(transpose(PB), Ad)[0]!; // 1×4
    K = BtPA.map((v) => v / (R + BtPB)) as Vec4;
    const AtPA = matmul(matmul(At, P), Ad);
    const AtPB = matmul(At, PB).map((row) => row[0]!);
    // P stays symmetric only if we keep it so: rounding otherwise grows into an unstable mode
    const raw = AtPA.map((row, i) => row.map((v, j) => v - AtPB[i]! * K[j]! + (i === j ? Q[i]! : 0)));
    const next = raw.map((row, i) => row.map((v, j) => (v + raw[j]![i]!) / 2));
    const change = Math.max(...next.flatMap((row, i) => row.map((v, j) => Math.abs(v - P[i]![j]!) / Math.max(1, Math.abs(v)))));
    P = next;
    if (change < 1e-13) break;
  }
  return { K, P, iterations: it };
}

// ---------- the controllers ----------
export interface Weights {
  /** state weights in Q: position, tilt (both as their own log10) */
  logQx: number;
  logQth: number;
  /** torque weight R, as log10 */
  logR: number;
}
export const DEFAULT_WEIGHTS: Weights = { logQx: 2, logQth: 2, logR: 1 };
export const WEIGHT_RANGE = { min: -1, max: 4, step: 0.1 } as const;
/** Q from the weights: position and tilt as set, their rates lightly weighted. */
export const qOf = (w: Weights): Vec4 => [10 ** w.logQx, 1, 10 ** w.logQth, 0.1];

export function lqrGains(w: Weights): Vec4 {
  const { A, B } = linearize();
  const { Ad, Bd } = discretize(A, B, 1 / RATE.control);
  return dlqr(Ad, Bd, qOf(w), 10 ** w.logR).K;
}

/**
 * The hand-tuned alternative: an outer loop turns position error into a tilt
 * to lean toward, and an inner PID holds that tilt. Tuned by trial in the
 * same simulation until it survived the default push.
 */
export const PID = { kp: 3.2, ki: 2, kd: 0.25, kx: 0.25, kxd: 0.35, maxLean: 0.25 } as const;

export type Mode = 'lqr' | 'pid';

// ---------- a push test ----------
export interface Sample {
  t: number;
  s: Vec4;
  tau: number;
  push: boolean;
}
export interface Run {
  samples: Sample[];
  /** largest tilt, rad */
  peakTilt: number;
  /** farthest the axle rolled from where it started, m */
  travel: number;
  /** time after the push to stay within 1 cm and 1°, s (Infinity if never) */
  settle: number;
  /** share of control steps at the torque limit */
  saturated: number;
  fell: boolean;
}
export const PUSH = { t: 0.5, width: 0.05 } as const;
export const DURATION = 6;
export const DEFAULT_PUSH = 0.5;
export const PUSH_RANGE = { min: 0.1, max: 1.5, step: 0.05 } as const;
export const REQUIREMENTS = { tilt: (20 * Math.PI) / 180, travel: 0.3, settle: 3 } as const;

/** Push the robot with an impulse (N·s) at its center of mass and watch it recover. */
export function pushTest(mode: Mode, w: Weights, impulse: number): Run {
  const K = mode === 'lqr' ? lqrGains(w) : null;
  let s: Vec4 = [0, 0, 0, 0];
  let tau = 0;
  let integ = 0;
  const h = 1 / RATE.physics;
  const every = RATE.physics / RATE.control;
  const n = Math.round(DURATION * RATE.physics);
  const samples: Sample[] = [];
  let peakTilt = 0;
  let travel = 0;
  let sat = 0;
  let steps = 0;
  let fell = false;
  let lastOut: number = PUSH.t;
  for (let i = 0; i <= n; i++) {
    const t = i * h;
    if (i % every === 0) {
      const dt = 1 / RATE.control;
      let u: number;
      if (K) u = -(K[0] * s[0] + K[1] * s[1] + K[2] * s[2] + K[3] * s[3]);
      else {
        // lean toward the start point, then hold that lean
        const lean = Math.max(-PID.maxLean, Math.min(PID.maxLean, -(PID.kx * s[0] + PID.kxd * s[1])));
        const e = s[2] - lean;
        integ = Math.max(-0.5, Math.min(0.5, integ + e * dt));
        u = PID.kp * e + PID.ki * integ + PID.kd * s[3];
      }
      tau = Math.max(-BOT.tauMax, Math.min(BOT.tauMax, u));
      steps++;
      if (Math.abs(u) >= BOT.tauMax) sat++;
    }
    const pushing = t >= PUSH.t && t < PUSH.t + PUSH.width;
    const F = pushing ? impulse / PUSH.width : 0;
    peakTilt = Math.max(peakTilt, Math.abs(s[2]));
    travel = Math.max(travel, Math.abs(s[0]));
    if (Math.abs(s[2]) > Math.PI / 3) fell = true;
    if (Math.abs(s[0]) > 0.01 || Math.abs(s[2]) > Math.PI / 180) lastOut = t;
    if (i % 5 === 0) samples.push({ t, s: [...s], tau, push: pushing });
    if (i === n || fell) break;
    const k1 = deriv(s, tau, F);
    const k2 = deriv(s.map((v, j) => v + (h / 2) * k1[j]!) as Vec4, tau, F);
    const k3 = deriv(s.map((v, j) => v + (h / 2) * k2[j]!) as Vec4, tau, F);
    const k4 = deriv(s.map((v, j) => v + h * k3[j]!) as Vec4, tau, F);
    s = s.map((v, j) => v + (h / 6) * (k1[j]! + 2 * k2[j]! + 2 * k3[j]! + k4[j]!)) as Vec4;
  }
  const settled = !fell && lastOut < DURATION - 0.5;
  return { samples, peakTilt, travel, settle: settled ? lastOut - PUSH.t : Infinity, saturated: sat / Math.max(1, steps), fell };
}

export function advise(run: Run, mode: Mode, w: Weights): string {
  if (run.fell) return mode === 'pid' ? 'It fell. The hand-tuned PID cannot take this push; try LQR.' : 'It fell. Raise the tilt weight or lower the torque weight.';
  if (run.peakTilt > REQUIREMENTS.tilt) return 'It leans too far. Raise the tilt weight.';
  if (run.travel > REQUIREMENTS.travel) return mode === 'pid' ? 'It rolls too far. LQR weighs position and tilt together.' : 'It rolls too far. Raise the position weight.';
  if (run.settle > REQUIREMENTS.settle) return mode === 'pid' ? 'It takes too long to settle. Compare with LQR.' : w.logR > 2 ? 'It takes too long to settle. Lower the torque weight.' : 'It takes too long to settle. Raise the position weight.';
  return 'All three requirements pass.';
}
