import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { BOT, RATE, lqrGains, linearize, qOf, type Weights } from '../../src/lib/robotics/balance';

// The balancing robot's sheet shows firmware/lqr.hpp and runs src/lib/robotics/balance.ts.
const cxx = process.env['CXX'] ?? 'g++';
const flags = ['-std=c++17', '-O2', '-Wall', '-Wextra', '-Wpedantic', '-Wconversion', '-Wdouble-promotion', '-Werror'];

describe('firmware/lqr.hpp', () => {
  let bin = '';
  beforeAll(() => {
    bin = join(mkdtempSync(join(tmpdir(), 'lqr-')), 'lqr_sim');
    execFileSync(cxx, [...flags, '-I', 'firmware', 'tests/cpp/lqr_sim.cpp', '-o', bin]);
  });
  const { A, B } = linearize();

  it.each([
    ['the default weights', { logQx: 2, logQth: 2, logR: 1 }],
    ['a heavy position weight', { logQx: 4, logQth: 2, logR: -1 }],
    ['a heavy tilt weight', { logQx: 0, logQth: 4, logR: 2 }],
    ['cheap torque', { logQx: 1, logQth: 1, logR: -1 }],
  ] as [string, Weights][])('designs the same gains as the browser for %s', (_name, w) => {
    const input = [...A.flat(), ...B, 1 / RATE.control, ...qOf(w), 10 ** w.logR].map((v) => v.toPrecision(17)).join(' ');
    const [k1, k2, k3, k4, , converged] = execFileSync(bin, { input, encoding: 'utf8' }).trim().split(' ').map(Number);
    expect(converged).toBe(1);
    lqrGains(w).forEach((k, i) => expect(Math.abs([k1, k2, k3, k4][i]! - k) / Math.max(1, Math.abs(k))).toBeLessThan(1e-9));
  });

  it('applies the gains in float and respects the torque limit', () => {
    const w = { logQx: 2, logQth: 2, logR: 1 };
    const K = lqrGains(w);
    const states = [[0, 0, 0.05, 0], [0.1, -0.2, 0, 0.5], [0, 0, 1, 5], [0, 0, -1, -5]];
    const input = [...A.flat(), ...B, 1 / RATE.control, ...qOf(w), 10 ** w.logR].map((v) => v.toPrecision(17)).join(' ') + '\n' + states.map((s) => s.join(' ')).join('\n') + '\n';
    const lines = execFileSync(bin, { input, encoding: 'utf8' }).trim().split('\n').slice(1).map(Number);
    states.forEach((s, n) => {
      const u = Math.max(-BOT.tauMax, Math.min(BOT.tauMax, -K.reduce((a, k, i) => a + k * s[i]!, 0)));
      expect(lines[n]).toBeCloseTo(u, 5);
    });
    // a hard forward lean drives the wheels forward under it, at the limit
    expect(lines[2]).toBeCloseTo(BOT.tauMax, 6);
  });
});
