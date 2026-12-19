import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS, EkfSlam, GATE, LANDMARKS, NOISE, REQUIREMENTS, START, advise, route, runSlam,
} from '../../src/lib/robotics/slam';

const runs = Array.from({ length: 100 }, (_, i) => runSlam({ ...DEFAULT_SETTINGS, seed: i + 1 }));
const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b);

describe('the route', () => {
  it('drives one full lap and back past the first posts', () => {
    const cmds = route();
    let [x, y, th] = START;
    for (const [v, w] of cmds) {
      x += v * 0.1 * Math.cos(th);
      y += v * 0.1 * Math.sin(th);
      th += w * 0.1;
    }
    // ends partway into the second lap, on the far side of the room, heading west
    // within 10 cm: whole steps of 5 cm round each straight
    expect(Math.abs(x - 7.5)).toBeLessThan(0.1);
    expect(Math.abs(y - 7)).toBeLessThan(0.1);
    expect(Math.cos(th)).toBeCloseTo(-1, 3);
  });
});

describe('the filter', () => {
  it('maps every post exactly once on the default run, and ends close to the truth', () => {
    const r = runSlam(DEFAULT_SETTINGS);
    expect(r.landmarks).toHaveLength(LANDMARKS.length);
    expect(r.duplicates).toBe(0);
    expect(r.wrong).toBe(0);
    expect(r.finalError).toBeLessThan(REQUIREMENTS.finalError);
    expect(r.mapRms).toBeLessThan(REQUIREMENTS.mapRms);
    expect(advise(r, DEFAULT_SETTINGS)).toBe('All three requirements pass.');
  });

  it('beats dead reckoning in at least 95 of 100 runs, and by a wide margin at the median', () => {
    const better = runs.filter((r) => r.finalError < r.odomError).length;
    expect(better).toBeGreaterThanOrEqual(95);
    const med = (xs: number[]) => sorted(xs)[xs.length >> 1]!;
    expect(med(runs.map((r) => r.finalError))).toBeLessThan(med(runs.map((r) => r.odomError)) / 3);
  });

  it('passes every requirement in at least 95 of 100 runs', () => {
    const pass = runs.filter((r) => r.finalError < REQUIREMENTS.finalError && r.mapRms < REQUIREMENTS.mapRms && r.wrong + r.duplicates === 0).length;
    expect(pass).toBeGreaterThanOrEqual(95);
  });

  it('is consistent: its pose error matches its own covariance on average over 100 runs', () => {
    // mean NEES of a 3-dof pose should be 3; across 100 runs the average must sit near it
    const mean = runs.reduce((a, r) => a + r.nees, 0) / runs.length;
    expect(mean).toBeGreaterThan(2.5);
    expect(mean).toBeLessThan(3.6);
  });

  it('becomes overconfident and duplicates posts when it trusts the sensor too much', () => {
    const s = { ...DEFAULT_SETTINGS, assumed: 0.4 };
    const r = runSlam(s);
    expect(r.duplicates).toBeGreaterThan(0);
    expect(r.nees).toBeGreaterThan(10);
    expect(advise(r, s)).toMatch(/Raise the noise it assumes/);
  });

  it('closes the loop: re-seeing the first posts shrinks the rover’s uncertainty', () => {
    const r = runSlam(DEFAULT_SETTINGS);
    expect(r.closure).not.toBeNull();
    const at = (t: number) => r.steps.find((s) => s.t >= t)!;
    const sigma = (t: number) => Math.sqrt(at(t).cov[0] + at(t).cov[2]);
    expect(sigma(r.closure! + 2)).toBeLessThan(sigma(r.closure! - 2));
  });

  it('keeps the covariance symmetric and its diagonal positive', () => {
    const f = new EkfSlam(START, NOISE);
    for (let i = 0; i < 50; i++) {
      f.predict(0.5, 0.1, 0.1);
      f.update(2 + 0.01 * i, 0.3);
      f.update(3, -0.4);
    }
    const n = f.size;
    for (let i = 0; i < n; i++) {
      expect(f.P[i * f.dim + i]).toBeGreaterThan(0);
      for (let j = 0; j < n; j++) expect(f.P[i * f.dim + j]).toBe(f.P[j * f.dim + i]);
    }
  });

  it('drops a measurement between the gates instead of guessing', () => {
    const f = new EkfSlam(START, NOISE);
    expect(f.update(2, 0)).toBe(0);
    // the same post 4.5 standard deviations away in range: outside the accept gate, inside the new-post gate
    expect(GATE.accept).toBeLessThan(4.5 ** 2);
    expect(f.update(2 + 4.5 * Math.sqrt(2) * NOISE.range, 0)).toBe(-1);
    expect(f.n).toBe(1);
  });

  it('is deterministic for a seed', () => {
    expect(runSlam({ ...DEFAULT_SETTINGS, seed: 42 }).finalError).toBe(runSlam({ ...DEFAULT_SETTINGS, seed: 42 }).finalError);
  });
});
