import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { HOME, LIMITS, analytic, solve } from '../../src/lib/robotics/arm';

// The arm sheet shows firmware/arm_ik.hpp and runs src/lib/robotics/arm.ts.
const cxx = process.env['CXX'] ?? 'g++';
const flags = ['-std=c++17', '-O2', '-Wall', '-Wextra', '-Wpedantic', '-Wconversion', '-Wdouble-promotion', '-Werror'];
let seed = 23;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const deg = Math.PI / 180;

describe('firmware/arm_ik.hpp', () => {
  let bin = '';
  beforeAll(() => {
    bin = join(mkdtempSync(join(tmpdir(), 'arm-')), 'arm_sim');
    execFileSync(cxx, [...flags, '-I', 'firmware', 'tests/cpp/arm_sim.cpp', '-o', bin]);
  });

  it('finds the same joints as the browser solver on 300 targets', () => {
    const cases: { p: { x: number; y: number; z: number; pitch: number } }[] = [];
    while (cases.length < 300) {
      const r = 0.06 + 0.22 * rand();
      const th = (rand() * 2 - 1) * 150 * deg;
      const p = { x: Math.fround(r * Math.cos(th)), y: Math.fround(r * Math.sin(th)), z: Math.fround(0.25 * rand()), pitch: Math.fround((-120 + 120 * rand()) * deg) };
      const q = analytic(p);
      if (q && q.every((v, i) => v >= LIMITS[i]![0] && v <= LIMITS[i]![1])) cases.push({ p });
    }
    const input = cases.map(({ p }) => [p.x, p.y, p.z, p.pitch, ...HOME.map(Math.fround)].map((v) => v.toPrecision(9)).join(' ')).join('\n') + '\n';
    const rows = execFileSync(bin, { input, encoding: 'utf8' }).trim().split('\n').map((l) => l.split(' ').map(Number));
    expect(rows).toHaveLength(cases.length);
    let worstQ = 0;
    let worstE = 0;
    rows.forEach((row, n) => {
      const ts = solve(cases[n]!.p, HOME);
      if (ts.error > 1e-6 || ts.pitchError > 1e-6) return; // the few near a straight elbow converge slowly in both
      for (let i = 0; i < 4; i++) worstQ = Math.max(worstQ, Math.abs(row[i]! - ts.q[i]!));
      worstE = Math.max(worstE, row[4]!);
    });
    // float against double: joints within 0.01°, the tip within 10 micrometers
    expect(worstQ).toBeLessThan(2e-4);
    expect(worstE).toBeLessThan(1e-5);
  });
});
