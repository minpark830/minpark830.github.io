import { describe, expect, it } from 'vitest';
import {
  BOT, DEFAULT_PUSH, DEFAULT_WEIGHTS, REQUIREMENTS, RATE, accel, advise, discretize, dlqr, linearize, lqrGains, pushTest, qOf,
  type Vec4,
} from '../../src/lib/robotics/balance';

/** Largest eigenvalue magnitude, by power iteration: enough for a stability check. */
function spectralRadius(M: number[][]): number {
  // power iteration on M^k for a growth rate
  let v = [1, 0.3, -0.2, 0.5];
  let r = 0;
  for (let k = 0; k < 3000; k++) {
    const w = M.map((row) => row.reduce((s, x, j) => s + x * v[j]!, 0));
    const n = Math.hypot(...w);
    r = n / Math.hypot(...v);
    v = w.map((x) => x / n);
  }
  return r;
}

describe('the model', () => {
  it('stays upright at rest and falls forward when leaning forward with no torque', () => {
    expect(accel([0, 0, 0, 0], 0)).toEqual([0, 0]);
    expect(accel([0, 0, 0.05, 0], 0)[1]).toBeGreaterThan(0);
  });

  it('linearizes to a pendulum that falls at the rate its inertia predicts', () => {
    const { A } = linearize();
    // with the wheels free to roll, the upright falls with rate sqrt(A[3][2]) at small angles
    const { M, l, I, m, r, Iw, g } = BOT;
    const a11 = M + m + Iw / (r * r);
    const expected = (M * g * l * a11) / (a11 * (I + M * l * l) - (M * l) ** 2);
    expect(A[3]![2]).toBeCloseTo(expected, 4);
  });

  it('discretizes like integrating the continuous model over one step', () => {
    const { A, B } = linearize();
    const T = 1 / RATE.control;
    const { Ad, Bd } = discretize(A, B, T);
    // integrate x' = A x + B u with u = 1 from rest, finely
    let x = [0, 0, 0, 0];
    const h = T / 2000;
    for (let i = 0; i < 2000; i++) {
      const f = (s: number[]) => A.map((row, k) => row.reduce((a, v, j) => a + v * s[j]!, 0) + B[k]!);
      const k1 = f(x);
      const k2 = f(x.map((v, j) => v + (h / 2) * k1[j]!));
      const k3 = f(x.map((v, j) => v + (h / 2) * k2[j]!));
      const k4 = f(x.map((v, j) => v + h * k3[j]!));
      x = x.map((v, j) => v + (h / 6) * (k1[j]! + 2 * k2[j]! + 2 * k3[j]! + k4[j]!));
    }
    x.forEach((v, j) => expect(v).toBeCloseTo(Bd[j]!, 10));
    expect(Ad[0]![0]).toBeCloseTo(1, 12);
  });
});

describe('the LQR design', () => {
  const { A, B } = linearize();
  const { Ad, Bd } = discretize(A, B, 1 / RATE.control);

  it('converges, and the closed loop is stable while the open loop is not', () => {
    const { K, iterations } = dlqr(Ad, Bd, qOf(DEFAULT_WEIGHTS), 10 ** DEFAULT_WEIGHTS.logR);
    expect(iterations).toBeLessThan(20000);
    expect(spectralRadius(Ad)).toBeGreaterThan(1);
    const closed = Ad.map((row, i) => row.map((v, j) => v - Bd[i]! * K[j]!));
    expect(spectralRadius(closed)).toBeLessThan(1);
  });

  it('satisfies the discrete Riccati equation it solves', () => {
    const Q = qOf(DEFAULT_WEIGHTS);
    const R = 10 ** DEFAULT_WEIGHTS.logR;
    const { P, K } = dlqr(Ad, Bd, Q, R);
    const mm = (X: number[][], Y: number[][]) => X.map((r) => Y[0]!.map((_, j) => r.reduce((s, v, k) => s + v * Y[k]![j]!, 0)));
    const At = Ad[0]!.map((_, j) => Ad.map((r) => r[j]!));
    const AtPA = mm(mm(At, P), Ad);
    const PB = P.map((r) => r.reduce((s, v, k) => s + v * Bd[k]!, 0));
    const AtPB = At.map((r) => r.reduce((s, v, k) => s + v * PB[k]!, 0));
    const BtPB = Bd.reduce((s, v, k) => s + v * PB[k]!, 0);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const rhs = AtPA[i]![j]! - (AtPB[i]! * AtPB[j]!) / (R + BtPB) + (i === j ? Q[i]! : 0);
      expect(Math.abs(P[i]![j]! - rhs) / Math.max(1, Math.abs(rhs))).toBeLessThan(1e-9);
    }
    expect(K.every(Number.isFinite)).toBe(true);
  });

  it('gives the gains SciPy gives for the default weights', () => {
    // scipy.linalg.solve_discrete_are on the same discretized model, Q = diag(100, 1, 100, 0.1), R = 10
    const K = lqrGains(DEFAULT_WEIGHTS);
    const scipy = [-2.43110392, -1.57926585, -3.52763757, -0.30451476];
    K.forEach((k, i) => expect(k).toBeCloseTo(scipy[i]!, 6));
  });
});

describe('the push test', () => {
  it('LQR passes every requirement with the default weights and push', () => {
    const run = pushTest('lqr', DEFAULT_WEIGHTS, DEFAULT_PUSH);
    expect(run.fell).toBe(false);
    expect(run.peakTilt).toBeLessThan(REQUIREMENTS.tilt);
    expect(run.travel).toBeLessThan(REQUIREMENTS.travel);
    expect(run.settle).toBeLessThan(REQUIREMENTS.settle);
    expect(advise(run, 'lqr', DEFAULT_WEIGHTS)).toBe('All three requirements pass.');
  });

  it('the hand-tuned PID keeps it up but settles too slowly, and the hint says so', () => {
    const run = pushTest('pid', DEFAULT_WEIGHTS, DEFAULT_PUSH);
    expect(run.fell).toBe(false);
    expect(run.settle).toBeGreaterThan(REQUIREMENTS.settle);
    expect(advise(run, 'pid', DEFAULT_WEIGHTS)).toMatch(/LQR/);
  });

  it('settles back to the start: within 1 cm and 1° at the end', () => {
    const last = pushTest('lqr', DEFAULT_WEIGHTS, DEFAULT_PUSH).samples.at(-1)!;
    expect(Math.abs(last.s[0])).toBeLessThan(0.01);
    expect(Math.abs(last.s[2])).toBeLessThan(Math.PI / 180);
  });

  it('never commands more torque than the motors have', () => {
    for (const r of [pushTest('lqr', { logQx: 4, logQth: 2, logR: -1 }, 1.5), pushTest('pid', DEFAULT_WEIGHTS, 1.5)]) {
      for (const s of r.samples) expect(Math.abs(s.tau)).toBeLessThanOrEqual(BOT.tauMax + 1e-12);
    }
  });

  it('trades lean for travel: a heavier position weight rolls less and leans more', () => {
    const light = pushTest('lqr', { ...DEFAULT_WEIGHTS, logQx: 1 }, DEFAULT_PUSH);
    const heavy = pushTest('lqr', { ...DEFAULT_WEIGHTS, logQx: 3 }, DEFAULT_PUSH);
    expect(heavy.travel).toBeLessThan(light.travel);
    expect(heavy.peakTilt).toBeGreaterThan(light.peakTilt);
  });

  it('is deterministic', () => {
    const a = pushTest('lqr', DEFAULT_WEIGHTS, 0.7).samples.at(-1)!.s as Vec4;
    const b = pushTest('lqr', DEFAULT_WEIGHTS, 0.7).samples.at(-1)!.s as Vec4;
    expect(a).toEqual(b);
  });
});
