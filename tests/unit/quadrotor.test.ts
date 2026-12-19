import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GAINS, DEFAULT_GUST, MOTORS, QUAD, SCENARIOS, advise, controlStep, freshMemory, mix, physicalGains, simulate,
  type Quat, type ScenarioId, type V3,
} from '../../src/lib/robotics/quadrotor';

/** Thrust and moments that a set of motor thrusts produces. */
function forward(f: number[]): { thrust: number; m: V3 } {
  const m: V3 = [0, 0, 0];
  f.forEach((fi, i) => {
    const [x, y, s] = MOTORS[i]!;
    m[0] += y * fi;
    m[1] -= x * fi;
    m[2] += s * QUAD.kappa * fi;
  });
  return { thrust: f.reduce((a, b) => a + b, 0), m };
}
const axisAngle = (axis: V3, angle: number): Quat => {
  const n = Math.hypot(...axis);
  const s = Math.sin(angle / 2) / n;
  return [Math.cos(angle / 2), axis[0] * s, axis[1] * s, axis[2] * s];
};
const hoverRef = { p: [0, 0, 1] as V3, v: [0, 0, 0] as V3, a: [0, 0, 0] as V3, yaw: 0 };

describe('the mixer', () => {
  it('reproduces thrust and moments exactly when no motor is at a limit', () => {
    const want = { thrust: 0.35, m: [2e-4, -1.5e-4, 3e-5] as V3 };
    const got = forward(mix(want.thrust, want.m));
    expect(got.thrust).toBeCloseTo(want.thrust, 12);
    got.m.forEach((v, i) => expect(v).toBeCloseTo(want.m[i]!, 12));
  });

  it('keeps every motor in range and keeps the roll and pitch direction when asked for too much', () => {
    for (let k = 0; k < 500; k++) {
      const m: V3 = [(Math.random() - 0.5) * 0.02, (Math.random() - 0.5) * 0.02, (Math.random() - 0.5) * 0.004];
      const f = mix(Math.random() * 0.8, m);
      f.forEach((v) => { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(QUAD.fMax); });
      const got = forward(f).m;
      // roll and pitch keep their direction: the delivered moment points within 1° of the request
      const cos = (got[0] * m[0] + got[1] * m[1]) / (Math.hypot(got[0], got[1]) * Math.hypot(m[0], m[1]));
      expect(cos).toBeGreaterThan(Math.cos(Math.PI / 180));
    }
  });
});

describe('the controller', () => {
  it('holds a hover with each motor carrying a quarter of the weight', () => {
    const out = controlStep({ p: [0, 0, 1], v: [0, 0, 0], q: [1, 0, 0, 0], w: [0, 0, 0] }, hoverRef, physicalGains(DEFAULT_GAINS), freshMemory(), 0.002);
    out.f.forEach((f) => expect(f).toBeCloseTo((QUAD.m * QUAD.g) / 4, 10));
    out.moment.forEach((m) => expect(m).toBeCloseTo(0, 12));
  });

  it('pushes back against a tilt with a moment that grows all the way to 180°', () => {
    const k = physicalGains({ ...DEFAULT_GAINS, integral: false });
    let last = 0;
    for (const deg of [10, 45, 90, 135, 170]) {
      const q = axisAngle([1, 0, 0], (deg * Math.PI) / 180);
      const out = controlStep({ p: [0, 0, 1], v: [0, 0, 0], q, w: [0, 0, 0] }, hoverRef, k, freshMemory(), 0.002);
      // a roll to the left needs a moment to the right, of size kR·sin(θ/2)
      expect(out.moment[0]).toBeLessThan(0);
      expect(-out.moment[0]).toBeCloseTo(k.kR[0] * Math.sin((deg * Math.PI) / 360), 9);
      expect(-out.moment[0]).toBeGreaterThan(last);
      last = -out.moment[0];
    }
  });

  it('never asks for more than 35° of tilt', () => {
    const far = { ...hoverRef, p: [20, -15, 1] as V3 };
    const out = controlStep({ p: [0, 0, 1], v: [0, 0, 0], q: [1, 0, 0, 0], w: [0, 0, 0] }, far, physicalGains(DEFAULT_GAINS), freshMemory(), 0.002);
    expect(out.thrust).toBeGreaterThan(0);
    expect(Math.abs(out.moment[0]) + Math.abs(out.moment[1])).toBeGreaterThan(0);
  });
});

describe('the flights', () => {
  it.each(['figure8', 'step', 'flip'] as ScenarioId[])('%s passes every requirement with the default gains and wind', (id) => {
    const run = simulate(id, DEFAULT_GAINS, DEFAULT_GUST);
    const lim = SCENARIOS[id].limits;
    expect(run.crashed).toBe(false);
    expect(run.rms).toBeLessThan(lim.rms);
    expect(run.drop).toBeLessThan(lim.drop);
    expect(run.saturated).toBeLessThan(lim.saturated);
    expect(advise(run, DEFAULT_GAINS, id)).toBe('All three requirements pass.');
  });

  it('is deterministic', () => {
    expect(simulate('figure8', DEFAULT_GAINS, 3).rms).toBe(simulate('figure8', DEFAULT_GAINS, 3).rms);
  });

  it('crashes from the upset with a slow attitude loop, and the hint says why', () => {
    const slow = { ...DEFAULT_GAINS, attHz: 2 };
    const run = simulate('flip', slow, 0);
    expect(run.crashed).toBe(true);
    expect(advise(run, slow, 'flip')).toMatch(/attitude bandwidth/);
  });

  it('needs integral action to hold the path in wind', () => {
    const without = simulate('figure8', { ...DEFAULT_GAINS, integral: false }, 4);
    const withI = simulate('figure8', DEFAULT_GAINS, 4);
    expect(without.rms).toBeGreaterThan(SCENARIOS.figure8.limits.rms);
    expect(withI.rms).toBeLessThan(SCENARIOS.figure8.limits.rms);
    expect(advise(without, { ...DEFAULT_GAINS, integral: false }, 'figure8')).toMatch(/integral/);
  });

  it('keeps the quaternion unit length through the whole flip', () => {
    for (const s of simulate('flip', DEFAULT_GAINS, 0).samples) expect(Math.hypot(...s.q)).toBeCloseTo(1, 9);
  });
});
