import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_GAINS, controlStep, freshMemory, physicalGains, type Quat, type V3 } from '../../src/lib/robotics/quadrotor';

// The quadrotor sheet shows firmware/se3_control.hpp and flies src/lib/robotics/quadrotor.ts.
// Compile the header with embedded-style warnings and compare the two on
// random states, including upside-down ones that saturate the motors.
const cxx = process.env['CXX'] ?? 'g++';
const flags = ['-std=c++17', '-O2', '-Wall', '-Wextra', '-Wpedantic', '-Wconversion', '-Wdouble-promotion', '-Werror'];

// a fixed generator, so a failure always reproduces
let seed = 7;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const r = (lo: number, hi: number) => lo + (hi - lo) * rand();
const f32 = (v: number) => Math.fround(v);

describe('firmware/se3_control.hpp', () => {
  let bin = '';
  beforeAll(() => {
    bin = join(mkdtempSync(join(tmpdir(), 'se3-')), 'se3_sim');
    execFileSync(cxx, [...flags, '-I', 'firmware', 'tests/cpp/se3_sim.cpp', '-o', bin]);
  });

  it('computes the same motor thrusts and moments as the browser model on 400 random cases', () => {
    const lines: string[] = [];
    const want: number[][] = [];
    for (let n = 0; n < 400; n++) {
      // inputs rounded to float first, so both sides start from the same numbers
      // odd cases are small disturbances around a hover, where no motor saturates;
      // even cases are large ones, upside-down included, where the mixer has to give way
      const big = n % 2 === 0 ? 1 : 0.03;
      const axis: V3 = [r(-1, 1), r(-1, 1), r(-1, 1)];
      const ang = r(0, n % 4 === 0 ? 3 : 0.8 * big);
      const an = Math.hypot(...axis);
      const q = [Math.cos(ang / 2), ...axis.map((a) => (a / an) * Math.sin(ang / 2))].map(f32) as Quat;
      const ref = { p: [r(-1, 1), r(-1, 1), r(0, 2)].map(f32) as V3, v: [r(-1, 1), r(-1, 1), 0].map((v) => f32(v * big)) as V3, a: [r(-1, 1), r(-1, 1), 0].map((v) => f32(v * big)) as V3, yaw: f32(r(-3, 3) * big) };
      const state = {
        p: ref.p.map((v) => f32(v + r(-1, 1) * big)) as V3,
        v: [r(-2, 2), r(-2, 2), r(-1, 1)].map((v) => f32(v * big)) as V3,
        q,
        w: [r(-8, 8), r(-8, 8), r(-3, 3)].map((v) => f32(v * big)) as V3,
      };
      const gains = { posHz: r(0.2, 1.5), attHz: r(1, 15), integral: n % 3 === 0 };
      const k = physicalGains(gains);
      const kf = { kx: f32(k.kx), kv: f32(k.kv), ki: f32(k.ki), kR: k.kR.map(f32) as V3, kW: k.kW.map(f32) as V3 };
      const mem = freshMemory();
      controlStep(state, ref, kf, mem, 0.002);
      const out = controlStep(state, ref, kf, mem, 0.002);
      want.push([...out.f, out.thrust, ...out.moment]);
      lines.push([...state.p, ...state.v, ...state.q, ...state.w, ...ref.p, ...ref.v, ...ref.a, ref.yaw, kf.kx, kf.kv, kf.ki, ...kf.kR, ...kf.kW, 0.002].map((v) => v.toPrecision(9)).join(' '));
    }
    const got = execFileSync(bin, { input: lines.join('\n') + '\n', encoding: 'utf8' }).trim().split('\n').map((l) => l.split(' ').map(Number));
    expect(got).toHaveLength(want.length);
    // both branches of the mixer are exercised
    const saturated = want.filter((w) => w.slice(0, 4).some((f) => f <= 1e-9 || f >= 0.148 - 1e-9)).length;
    expect(saturated).toBeGreaterThan(100);
    expect(want.length - saturated).toBeGreaterThan(100);
    let worstF = 0;
    let worstM = 0;
    got.forEach((row, n) => {
      const w = want[n]!;
      for (let i = 0; i < 5; i++) worstF = Math.max(worstF, Math.abs(row[i]! - w[i]!));
      for (let i = 5; i < 8; i++) worstM = Math.max(worstM, Math.abs(row[i]! - w[i]!) / Math.max(1e-4, Math.abs(w[i]!)));
    });
    // float against double: thrusts within a micronewton, moments within 0.01%
    expect(worstF).toBeLessThan(2e-6);
    expect(worstM).toBeLessThan(1e-4);
  });

  it('holds a hover with a quarter of the weight on each motor', () => {
    const k = physicalGains(DEFAULT_GAINS);
    const line = [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, k.kx, k.kv, k.ki, ...k.kR, ...k.kW, 0.002].join(' ');
    const [f1, f2, f3, f4] = execFileSync(bin, { input: line + '\n', encoding: 'utf8' }).trim().split(' ').map(Number);
    for (const f of [f1, f2, f3, f4]) expect(f).toBeCloseTo((0.033 * 9.81) / 4, 6);
  });
});
