/**
 * EKF-SLAM for a rover with wheel odometry and a range-bearing sensor, with
 * unknown data association (nearest neighbor inside a Mahalanobis gate).
 * Shared by the live demo and the tests; firmware/ekf_slam.hpp runs the same
 * filter in C++ on the same recorded inputs.
 *
 * State: rover x, y, heading θ, then each landmark's x, y. Units m and rad.
 */

export const ROOM = { w: 10, h: 8 } as const;
/** Posts around the room, placed by hand so the loop passes each within sensor range. */
export const LANDMARKS: [number, number][] = [
  [1.0, 1.0], [3.2, 0.6], [5.4, 1.1], [7.6, 0.7], [9.1, 1.6], [9.3, 4.0], [9.0, 6.4], [7.2, 7.3],
  [5.0, 6.9], [2.8, 7.4], [0.8, 6.6], [0.7, 4.1], [3.6, 3.0], [6.4, 3.1], [6.3, 5.0], [3.5, 5.1],
];
export const SENSOR = { range: 3.5, fov: (70 * Math.PI) / 180 } as const;
export const DT = 0.1;
const MAX_LANDMARKS = 24;

/** Noise in the world, before any slider scales it. */
export const NOISE = {
  /** odometry: speed error per m/s, turn-rate error per rad/s and per m/s */
  speed: 0.06,
  turn: 0.06,
  turnPerSpeed: 0.03,
  /** sensor: range, m, and bearing, rad */
  range: 0.05,
  bearing: (1.5 * Math.PI) / 180,
} as const;
/** χ² for 2 degrees of freedom: accept inside 99.9%, start a new landmark only beyond 99.9999%. */
export const GATE = { accept: 13.82, fresh: 27.63 } as const;

export interface Settings {
  /** scales the odometry noise */
  slip: number;
  /** scales the sensor noise */
  sensor: number;
  /** the sensor noise the filter believes in, as a multiple of the true noise */
  assumed: number;
  seed: number;
}
export const DEFAULT_SETTINGS: Settings = { slip: 1, sensor: 1, assumed: 1, seed: 1 };
export const RANGES = { slip: { min: 0.5, max: 3, step: 0.1 }, sensor: { min: 0.5, max: 3, step: 0.1 }, assumed: { min: 0.25, max: 4, step: 0.05 } } as const;

// ---------- randomness that repeats ----------
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function gauss(u: () => number): () => number {
  return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

// ---------- the route: a rounded rectangle, driven one and a quarter times ----------
/** Commanded speed and turn rate for every step. The true rover follows these exactly. */
export function route(): [number, number][] {
  const v = 0.5;
  const cmds: [number, number][] = [];
  const straight = (len: number) => { for (let i = 0; i < Math.round(len / (v * DT)); i++) cmds.push([v, 0]); };
  const turn = () => {
    // a quarter circle of radius 1 m
    const n = Math.round((Math.PI / 2) / (v * DT));
    for (let i = 0; i < n; i++) cmds.push([v, Math.PI / 2 / (n * DT)]);
  };
  for (let lap = 0; lap < 2; lap++) {
    straight(5);
    turn();
    straight(3);
    turn();
    if (lap === 1) break; // stop partway into the second lap: past the first posts again
    straight(5);
    turn();
    straight(3);
    turn();
  }
  return cmds;
}
export const START: [number, number, number] = [2.5, 2, 0];

// ---------- the filter ----------
export class EkfSlam {
  n = 0;
  mu: Float64Array;
  P: Float64Array;
  /** for evaluation only: which real post first created each landmark */
  readonly origin: number[] = [];
  readonly dim: number;
  /** the noise the filter assumes */
  readonly q: { speed: number; turn: number; turnPerSpeed: number; range: number; bearing: number };

  constructor(start: [number, number, number], q: { speed: number; turn: number; turnPerSpeed: number; range: number; bearing: number }) {
    this.q = q;
    this.dim = 3 + 2 * MAX_LANDMARKS;
    this.mu = new Float64Array(this.dim);
    this.P = new Float64Array(this.dim * this.dim);
    this.mu.set(start);
    // the rover knows where it starts, to within a millimeter: that anchors the map
    for (let i = 0; i < 3; i++) this.P[i * this.dim + i] = 1e-6;
  }

  get size(): number { return 3 + 2 * this.n; }
  private p(i: number, j: number): number { return this.P[i * this.dim + j]!; }

  /** Move by odometry speed v and turn rate w over dt. */
  predict(v: number, w: number, dt: number): void {
    const th = this.mu[2]!;
    const c = Math.cos(th);
    const s = Math.sin(th);
    this.mu[0]! += v * dt * c;
    this.mu[1]! += v * dt * s;
    this.mu[2] = wrap(th + w * dt);
    // G = I + [[0,0,-v dt s],[0,0,v dt c],[0,0,0]] on the pose block
    const g02 = -v * dt * s;
    const g12 = v * dt * c;
    const n = this.size;
    const D = this.dim;
    const P = this.P;
    // rows of the pose block times everything: P ← G P Gᵀ, touching only pose rows and columns
    for (let j = 0; j < n; j++) {
      P[0 * D + j]! += g02 * P[2 * D + j]!;
      P[1 * D + j]! += g12 * P[2 * D + j]!;
    }
    for (let i = 0; i < n; i++) {
      P[i * D + 0]! += g02 * P[i * D + 2]!;
      P[i * D + 1]! += g12 * P[i * D + 2]!;
    }
    // process noise in control space, mapped through V = ∂(pose)/∂(v, w)
    const sv2 = (this.q.speed * Math.abs(v)) ** 2 + 1e-6;
    const sw2 = (this.q.turn * Math.abs(w)) ** 2 + (this.q.turnPerSpeed * Math.abs(v)) ** 2 + 1e-6;
    const V = [[dt * c, 0], [dt * s, 0], [0, dt]];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      P[i * D + j]! += V[i]![0]! * sv2 * V[j]![0]! + V[i]![1]! * sw2 * V[j]![1]!;
    }
  }

  /** The expected measurement of landmark k, and its Jacobian's nonzero blocks. */
  private expect(k: number) {
    const lx = this.mu[3 + 2 * k]!;
    const ly = this.mu[4 + 2 * k]!;
    const dx = lx - this.mu[0]!;
    const dy = ly - this.mu[1]!;
    const q = dx * dx + dy * dy;
    const r = Math.sqrt(q);
    const z: [number, number] = [r, wrap(Math.atan2(dy, dx) - this.mu[2]!)];
    // H = [Hp (2×3) | 0 ... | Hl (2×2) at landmark k | 0 ...]
    const Hp = [[-dx / r, -dy / r, 0], [dy / q, -dx / q, -1]];
    const Hl = [[dx / r, dy / r], [-dy / q, dx / q]];
    return { z, Hp, Hl };
  }

  /** H P Hᵀ + R, and P Hᵀ (n×2), for landmark k. */
  private innovation(k: number, R: [number, number]) {
    const { z, Hp, Hl } = this.expect(k);
    const n = this.size;
    const D = this.dim;
    const li = 3 + 2 * k;
    const PHt = new Float64Array(n * 2);
    for (let i = 0; i < n; i++) for (let a = 0; a < 2; a++) {
      let s = 0;
      for (let j = 0; j < 3; j++) s += this.P[i * D + j]! * Hp[a]![j]!;
      s += this.P[i * D + li]! * Hl[a]![0]! + this.P[i * D + li + 1]! * Hl[a]![1]!;
      PHt[i * 2 + a] = s;
    }
    const S = [[R[0], 0], [0, R[1]]];
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
      let s = 0;
      for (let j = 0; j < 3; j++) s += Hp[a]![j]! * PHt[j * 2 + b]!;
      s += Hl[a]![0]! * PHt[li * 2 + b]! + Hl[a]![1]! * PHt[(li + 1) * 2 + b]!;
      S[a]![b]! += s;
    }
    return { z, S, PHt };
  }

  /**
   * Fold in one range-bearing measurement. Returns the landmark it was
   * matched to, a new landmark's index, or -1 if it was ambiguous and dropped.
   */
  update(range: number, bearing: number, truth = -1): number {
    const R: [number, number] = [this.q.range ** 2, this.q.bearing ** 2];
    let best = -1;
    let bestD = Infinity;
    for (let k = 0; k < this.n; k++) {
      const { z, S } = this.innovation(k, R);
      const v0 = range - z[0];
      const v1 = wrap(bearing - z[1]);
      const det = S[0]![0]! * S[1]![1]! - S[0]![1]! * S[1]![0]!;
      const d2 = (S[1]![1]! * v0 * v0 - 2 * S[0]![1]! * v0 * v1 + S[0]![0]! * v1 * v1) / det;
      if (d2 < bestD) { bestD = d2; best = k; }
    }
    if (best >= 0 && bestD < GATE.accept) {
      this.correct(best, range, bearing, R);
      return best;
    }
    if (best >= 0 && bestD < GATE.fresh) return -1;
    if (this.n >= MAX_LANDMARKS) return -1;
    this.add(range, bearing, R);
    this.origin.push(truth);
    return this.n - 1;
  }

  private correct(k: number, range: number, bearing: number, R: [number, number]): void {
    const { z, S, PHt } = this.innovation(k, R);
    const n = this.size;
    const D = this.dim;
    const det = S[0]![0]! * S[1]![1]! - S[0]![1]! * S[1]![0]!;
    const Si = [[S[1]![1]! / det, -S[0]![1]! / det], [-S[1]![0]! / det, S[0]![0]! / det]];
    const v = [range - z[0], wrap(bearing - z[1])];
    // K = P Hᵀ S⁻¹ (n×2)
    const K = new Float64Array(n * 2);
    for (let i = 0; i < n; i++) for (let b = 0; b < 2; b++) {
      K[i * 2 + b] = PHt[i * 2]! * Si[0]![b]! + PHt[i * 2 + 1]! * Si[1]![b]!;
    }
    for (let i = 0; i < n; i++) this.mu[i]! += K[i * 2]! * v[0]! + K[i * 2 + 1]! * v[1]!;
    this.mu[2] = wrap(this.mu[2]!);
    // P ← P − K S Kᵀ, kept symmetric
    for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
      let s = 0;
      for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) s += K[i * 2 + a]! * S[a]![b]! * K[j * 2 + b]!;
      const val = this.P[i * D + j]! - s;
      this.P[i * D + j] = val;
      this.P[j * D + i] = val;
    }
  }

  /** Start a landmark where this measurement puts it, with the covariance that follows. */
  private add(range: number, bearing: number, R: [number, number]): void {
    const [x, y, th] = [this.mu[0]!, this.mu[1]!, this.mu[2]!];
    const a = th + bearing;
    const li = this.size;
    const D = this.dim;
    this.mu[li] = x + range * Math.cos(a);
    this.mu[li + 1] = y + range * Math.sin(a);
    // Gp = ∂m/∂pose, Gz = ∂m/∂(range, bearing)
    const Gp = [[1, 0, -range * Math.sin(a)], [0, 1, range * Math.cos(a)]];
    const Gz = [[Math.cos(a), -range * Math.sin(a)], [Math.sin(a), range * Math.cos(a)]];
    const n = this.size;
    // cross terms: P[m, i] = Gp P[pose, i]
    for (let i = 0; i < n; i++) for (let r = 0; r < 2; r++) {
      let s = 0;
      for (let j = 0; j < 3; j++) s += Gp[r]![j]! * this.P[j * D + i]!;
      this.P[(li + r) * D + i] = s;
      this.P[i * D + li + r] = s;
    }
    // the new block: Gp Ppp Gpᵀ + Gz R Gzᵀ
    for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) {
      let s = 0;
      for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) s += Gp[r]![j]! * this.P[j * D + k]! * Gp[c]![k]!;
      s += Gz[r]![0]! * R[0] * Gz[c]![0]! + Gz[r]![1]! * R[1] * Gz[c]![1]!;
      this.P[(li + r) * D + li + c] = s;
    }
    this.n++;
  }

  pose(): [number, number, number] { return [this.mu[0]!, this.mu[1]!, this.mu[2]!]; }
  /** 2×2 covariance of the rover's position, or of landmark k */
  cov2(k = -1): [number, number, number] {
    const i = k < 0 ? 0 : 3 + 2 * k;
    return [this.p(i, i), this.p(i, i + 1), this.p(i + 1, i + 1)];
  }
}

// ---------- a run ----------
export interface Measurement { range: number; bearing: number; truth: number }
export interface Step {
  t: number;
  truth: [number, number, number];
  odom: [number, number, number];
  est: [number, number, number];
  /** rover position covariance xx, xy, yy */
  cov: [number, number, number];
  seen: number[];
  /** the map at this step: x, y, then covariance xx, xy, yy, for each landmark so far */
  map: Float32Array;
}
export interface SlamRun {
  steps: Step[];
  /** odometry and measurements as the filter saw them, for replaying in C++ */
  log: { v: number; w: number; z: Measurement[] }[];
  landmarks: { x: number; y: number; cov: [number, number, number]; origin: number }[];
  finalError: number;
  odomError: number;
  mapRms: number;
  wrong: number;
  duplicates: number;
  /** mean normalized estimation error squared of the pose (3 dof) */
  nees: number;
  /** time at which a post from the first stretch was seen again after the loop */
  closure: number | null;
}
export const REQUIREMENTS = { finalError: 0.15, mapRms: 0.1, wrong: 0 } as const;

export function runSlam(s: Settings): SlamRun {
  const u = rng(s.seed);
  const n = gauss(u);
  const cmds = route();
  const truth: [number, number, number] = [...START];
  const odom: [number, number, number] = [...START];
  const scale = (k: number) => ({
    speed: NOISE.speed * s.slip * k,
    turn: NOISE.turn * s.slip * k,
    turnPerSpeed: NOISE.turnPerSpeed * s.slip * k,
    range: NOISE.range * s.sensor * k,
    bearing: NOISE.bearing * s.sensor * k,
  });
  const real = scale(1);
  // the filter knows the odometry noise, and believes the sensor is `assumed` times as noisy as it is
  const believed = { ...real, range: real.range * s.assumed, bearing: real.bearing * s.assumed };
  const ekf = new EkfSlam(START, believed);
  const steps: Step[] = [];
  const log: SlamRun['log'] = [];
  let wrong = 0;
  let neesSum = 0;
  let firstSeen = new Map<number, number>();
  let closure: number | null = null;
  const lapStart = 20; // seconds before which a post counts as "first stretch"
  cmds.forEach(([v, w], i) => {
    const t = (i + 1) * DT;
    // the true rover moves as commanded; the wheels report it with error
    truth[0] += v * DT * Math.cos(truth[2]);
    truth[1] += v * DT * Math.sin(truth[2]);
    truth[2] = wrap(truth[2] + w * DT);
    const vm = v + n() * real.speed * Math.abs(v);
    const wm = w + n() * Math.sqrt((real.turn * w) ** 2 + (real.turnPerSpeed * v) ** 2);
    odom[0] += vm * DT * Math.cos(odom[2]);
    odom[1] += vm * DT * Math.sin(odom[2]);
    odom[2] = wrap(odom[2] + wm * DT);
    ekf.predict(vm, wm, DT);
    const z: Measurement[] = [];
    const seen: number[] = [];
    LANDMARKS.forEach(([lx, ly], id) => {
      const dx = lx - truth[0];
      const dy = ly - truth[1];
      const r = Math.hypot(dx, dy);
      const b = wrap(Math.atan2(dy, dx) - truth[2]);
      if (r > SENSOR.range || Math.abs(b) > SENSOR.fov) return;
      z.push({ range: r + n() * real.range, bearing: wrap(b + n() * real.bearing), truth: id });
    });
    for (const m of z) {
      const k = ekf.update(m.range, m.bearing, m.truth);
      if (k >= 0) {
        seen.push(k);
        if (ekf.origin[k] !== m.truth) wrong++;
      }
      const first = firstSeen.get(m.truth);
      if (first === undefined) firstSeen.set(m.truth, t);
      else if (closure === null && first < lapStart && t > first + 30) closure = t;
    }
    log.push({ v: vm, w: wm, z });
    const est = ekf.pose();
    const e = [truth[0] - est[0], truth[1] - est[1], wrap(truth[2] - est[2])];
    neesSum += nees3(e, ekf);
    const map = new Float32Array(ekf.n * 5);
    for (let k = 0; k < ekf.n; k++) map.set([ekf.mu[3 + 2 * k]!, ekf.mu[4 + 2 * k]!, ...ekf.cov2(k)], k * 5);
    steps.push({ t, truth: [...truth], odom: [...odom], est, cov: ekf.cov2(), seen, map });
  });
  const landmarks = Array.from({ length: ekf.n }, (_, k) => ({
    x: ekf.mu[3 + 2 * k]!, y: ekf.mu[4 + 2 * k]!, cov: ekf.cov2(k), origin: ekf.origin[k]!,
  }));
  const counts = new Map<number, number>();
  for (const l of landmarks) counts.set(l.origin, (counts.get(l.origin) ?? 0) + 1);
  const duplicates = [...counts.values()].reduce((a, c) => a + c - 1, 0);
  const mapRms = Math.sqrt(landmarks.reduce((a, l) => a + (l.x - LANDMARKS[l.origin]![0]) ** 2 + (l.y - LANDMARKS[l.origin]![1]) ** 2, 0) / Math.max(1, landmarks.length));
  const last = steps.at(-1)!;
  return {
    steps, log, landmarks,
    finalError: Math.hypot(last.truth[0] - last.est[0], last.truth[1] - last.est[1]),
    odomError: Math.hypot(last.truth[0] - last.odom[0], last.truth[1] - last.odom[1]),
    mapRms, wrong, duplicates,
    nees: neesSum / steps.length,
    closure,
  };
}

/** eᵀ P⁻¹ e for the 3×3 pose block. */
function nees3(e: number[], f: EkfSlam): number {
  const D = f.dim;
  const P = [0, 1, 2].map((i) => [0, 1, 2].map((j) => f.P[i * D + j]!));
  const [a, b, c] = P[0]!;
  const [d, ee, ff] = P[1]!;
  const [g, h, k] = P[2]!;
  const det = a! * (ee! * k! - ff! * h!) - b! * (d! * k! - ff! * g!) + c! * (d! * h! - ee! * g!);
  const inv = [
    [ee! * k! - ff! * h!, c! * h! - b! * k!, b! * ff! - c! * ee!],
    [ff! * g! - d! * k!, a! * k! - c! * g!, c! * d! - a! * ff!],
    [d! * h! - ee! * g!, b! * g! - a! * h!, a! * ee! - b! * d!],
  ].map((row) => row.map((v) => v / det));
  return e.reduce((s, ei, i) => s + ei * e.reduce((t, ej, j) => t + inv[i]![j]! * ej, 0), 0);
}

export function advise(run: SlamRun, s: Settings): string {
  if (run.wrong > 0 || run.duplicates > 0) return s.assumed < 1 ? 'The filter trusts its sensors too much and matches posts wrongly. Raise the noise it assumes.' : 'Posts get mixed up. Lower the slip or the sensor noise.';
  if (run.finalError > REQUIREMENTS.finalError) return s.assumed > 1.5 ? 'The filter assumes too much noise to use what it sees. Lower the noise it assumes.' : 'The rover ends too far off. Lower the slip.';
  if (run.mapRms > REQUIREMENTS.mapRms) return 'The map is too rough. Lower the sensor noise.';
  return 'All three requirements pass.';
}
