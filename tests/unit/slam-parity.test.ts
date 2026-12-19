import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, DT, EkfSlam, NOISE, START, runSlam, type Settings } from '../../src/lib/robotics/slam';

// The SLAM sheet shows firmware/ekf_slam.hpp and runs src/lib/robotics/slam.ts.
// Replay the same recorded odometry and measurements through both.
const cxx = process.env['CXX'] ?? 'g++';
const flags = ['-std=c++17', '-O2', '-Wall', '-Wextra', '-Wpedantic', '-Wconversion', '-Wdouble-promotion', '-Werror'];

describe('firmware/ekf_slam.hpp', () => {
  let bin = '';
  beforeAll(() => {
    bin = join(mkdtempSync(join(tmpdir(), 'slam-')), 'slam_sim');
    execFileSync(cxx, [...flags, '-I', 'firmware', 'tests/cpp/slam_sim.cpp', '-o', bin]);
  });

  it.each([
    ['the default run', DEFAULT_SETTINGS],
    ['another seed', { ...DEFAULT_SETTINGS, seed: 17 }],
    ['heavy wheel slip', { ...DEFAULT_SETTINGS, slip: 3, seed: 5 }],
    ['an overconfident filter that duplicates posts', { ...DEFAULT_SETTINGS, assumed: 0.4, seed: 3 }],
  ] as [string, Settings][])('makes the same associations and ends in the same state for %s', (_name, s) => {
    const run = runSlam(s);
    const q = {
      speed: NOISE.speed * s.slip, turn: NOISE.turn * s.slip, turnPerSpeed: NOISE.turnPerSpeed * s.slip,
      range: NOISE.range * s.sensor * s.assumed, bearing: NOISE.bearing * s.sensor * s.assumed,
    };
    // the browser filter replayed on the log, for its associations
    const ts = new EkfSlam(START, q);
    const tsAssoc: number[] = [];
    const lines = [[...START, q.speed, q.turn, q.turnPerSpeed, q.range, q.bearing].map((v) => v.toPrecision(17)).join(' ')];
    for (const step of run.log) {
      ts.predict(step.v, step.w, DT);
      lines.push(`p ${step.v.toPrecision(17)} ${step.w.toPrecision(17)} ${DT}`);
      for (const z of step.z) {
        tsAssoc.push(ts.update(z.range, z.bearing));
        lines.push(`z ${z.range.toPrecision(17)} ${z.bearing.toPrecision(17)}`);
      }
    }
    const [assocLine, stateLine] = execFileSync(bin, { input: lines.join('\n') + '\n', encoding: 'utf8' }).trim().split('\n');
    expect(assocLine!.trim().split(' ').map(Number)).toEqual(tsAssoc);
    const [n, ...state] = stateLine!.split(' ').map(Number);
    expect(n).toBe(ts.n);
    expect(n).toBe(run.landmarks.length);
    state.forEach((v, i) => expect(Math.abs(v - ts.mu[i]!)).toBeLessThan(1e-9));
  });
});
