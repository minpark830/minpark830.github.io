import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TASK, HOME, LIMITS, LINKS, REQUIREMENTS, advise, analytic, forward, jacobian, manipulability, runTask, skeleton, solve,
  type Joints, type Pose,
} from '../../src/lib/robotics/arm';

let seed = 11;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const deg = Math.PI / 180;
const inLimits = (q: number[]) => q.every((v, i) => v >= LIMITS[i]![0] - 1e-9 && v <= LIMITS[i]![1] + 1e-9);

/** Targets in front of and beside the arm, at pitches a gripper would use, that the closed form can reach within the limits. */
function workspace(n: number): { p: Pose; q: Joints }[] {
  const out: { p: Pose; q: Joints }[] = [];
  while (out.length < n) {
    const r = 0.06 + 0.22 * rand();
    const th = (rand() * 2 - 1) * 150 * deg;
    const p = { x: r * Math.cos(th), y: r * Math.sin(th), z: 0.25 * rand(), pitch: (-120 + 120 * rand()) * deg };
    const q = analytic(p);
    if (q && inLimits(q)) out.push({ p, q });
  }
  return out;
}

describe('the kinematics', () => {
  it('puts the tip where the link lengths say, at the home pose and straight up', () => {
    const up = forward([0, Math.PI / 2, 0, 0]);
    expect(up.z).toBeCloseTo(LINKS.d1 + LINKS.a2 + LINKS.a3 + LINKS.a4, 12);
    expect(Math.hypot(up.x, up.y)).toBeCloseTo(0, 12);
    const tip = skeleton(HOME).at(-1)!;
    const f = forward(HOME);
    expect(tip[0]).toBeCloseTo(f.x, 12);
    expect(tip[2]).toBeCloseTo(f.z, 12);
  });

  it('has a Jacobian that matches finite differences', () => {
    for (const { q } of workspace(50)) {
      const J = jacobian(q);
      for (let k = 0; k < 4; k++) {
        const h = 1e-7;
        const a = forward(q.map((v, i) => (i === k ? v + h : v)) as Joints);
        const b = forward(q.map((v, i) => (i === k ? v - h : v)) as Joints);
        const d = [(a.x - b.x) / (2 * h), (a.y - b.y) / (2 * h), (a.z - b.z) / (2 * h), (a.pitch - b.pitch) / (2 * h)];
        d.forEach((v, row) => expect(J[row]![k]).toBeCloseTo(v, 6));
      }
    }
  });

  it('round-trips the closed form', () => {
    for (const { p, q } of workspace(200)) {
      const f = forward(q);
      expect(Math.hypot(f.x - p.x, f.y - p.y, f.z - p.z)).toBeLessThan(1e-12);
    }
  });

  it('loses manipulability as the elbow straightens', () => {
    const bent = manipulability(jacobian([0, 0.6, -1.4, -0.8]));
    const straight = manipulability(jacobian([0, 0.6, -0.001, -0.8]));
    expect(straight).toBeLessThan(bent / 100);
  });
});

describe('the damped least-squares solver', () => {
  const targets = workspace(1000);
  const runs = targets.map(({ p, q }) => ({ p, q, s: solve(p, HOME) }));

  it('reaches at least 99% of the workspace to a micrometer, and all of it to 0.1 mm', () => {
    const exact = runs.filter(({ s }) => s.error < 1e-6 && s.pitchError < 1e-6).length;
    expect(exact / runs.length).toBeGreaterThan(0.99);
    for (const { s } of runs) expect(s.error).toBeLessThan(1e-4);
  });

  it('agrees with the closed-form solution wherever it converges', () => {
    for (const { q, s } of runs) {
      if (s.error > 1e-6 || s.pitchError > 1e-6) continue;
      s.q.forEach((v, i) => expect(Math.abs(v - q[i]!)).toBeLessThan(1e-4));
    }
  });

  it('never leaves the joint limits for a target out of reach, and ends closer than it started', () => {
    for (const far of [{ x: 0.6, y: 0.1, z: 0.2, pitch: 0 }, { x: 0.3, y: 0, z: 0.0725, pitch: -Math.PI / 2 }]) {
      const s = solve(far, HOME, 300);
      const start = forward(HOME);
      expect(inLimits(s.q)).toBe(true);
      expect(s.error).toBeGreaterThan(0.01);
      expect(s.error).toBeLessThan(Math.hypot(start.x - far.x, start.y - far.y, start.z - far.z));
    }
  });

  it('turns the base for a target behind it instead of reaching backward over the top', () => {
    // 152° around from straight ahead, inside the base's ±160° range
    const behind = { x: -0.15, y: 0.08, z: 0.03, pitch: -Math.PI / 2 };
    const s = solve(behind, HOME);
    expect(s.error).toBeLessThan(1e-6);
    expect(s.q[1]).toBeLessThan(150 * deg);
  });
});

describe('pick and place', () => {
  it('passes both requirements with the default task', () => {
    const run = runTask(DEFAULT_TASK);
    expect(run.unreachable).toBeNull();
    expect(run.deviation).toBeLessThan(REQUIREMENTS.deviation);
    expect(run.peakSpeed).toBeLessThan(REQUIREMENTS.peakSpeed);
    expect(advise(run, DEFAULT_TASK)).toBe('Both requirements pass.');
  });

  it('lowers the block straight down and leaves it where it was asked', () => {
    const run = runTask(DEFAULT_TASK);
    const last = run.frames.at(-1)!;
    expect(last.block[0]).toBeCloseTo(DEFAULT_TASK.place[0], 9);
    expect(last.block[1]).toBeCloseTo(DEFAULT_TASK.place[1], 9);
    expect(run.deviation).toBeLessThan(1e-6);
  });

  it('swings sideways near the blocks with joint-space moves, and the hint says so', () => {
    const task = { ...DEFAULT_TASK, cartesian: false };
    const run = runTask(task);
    expect(run.deviation).toBeGreaterThan(REQUIREMENTS.deviation);
    expect(advise(run, task)).toMatch(/straight-line/);
  });

  it('turns a joint too fast when the moves are rushed', () => {
    const task = { ...DEFAULT_TASK, moveTime: 0.4 };
    const run = runTask(task);
    expect(run.peakSpeed).toBeGreaterThan(REQUIREMENTS.peakSpeed);
    expect(advise(run, task)).toMatch(/more time/);
  });

  it('reports a point out of reach', () => {
    const task = { ...DEFAULT_TASK, pick: [0.3, 0] as [number, number] };
    expect(runTask(task).unreachable).toBe('Move above the block');
  });
});
