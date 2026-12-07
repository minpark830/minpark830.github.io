export type Pose = [x: number, y: number, heading: number];
type Matrix = [Pose, Pose, Pose];

const dt = 0.1;
const stepCount = 400;
const wheelTrack = 0.38;
const gate = 11.35;
const initial: Pose = [3, 2, 0];
const diagonal = (a: number, b: number, c: number): Matrix => [[a, 0, 0], [0, b, 0], [0, 0, c]];
const identity = diagonal(1, 1, 1);
const measurementNoise = diagonal(0.075 ** 2, 0.075 ** 2, 0.055 ** 2);
const processNoise = diagonal(0.015 ** 2, 0.015 ** 2, 0.012 ** 2);
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

const map = (fn: (row: number, col: number) => number): Matrix =>
  [0, 1, 2].map(row => [0, 1, 2].map(col => fn(row, col)) as Pose) as Matrix;
const add = (a: Matrix, b: Matrix) => map((i, j) => a[i]![j]! + b[i]![j]!);
const multiply = (a: Matrix, b: Matrix) =>
  map((i, j) => a[i]![0] * b[0][j]! + a[i]![1] * b[1][j]! + a[i]![2] * b[2][j]!);
const transpose = (a: Matrix) => map((i, j) => a[j]![i]!);
const dot = (a: Pose, b: Pose) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const product = (a: Matrix, b: Pose): Pose => [dot(a[0], b), dot(a[1], b), dot(a[2], b)];

function inverse(a: Matrix): Matrix {
  const [[a00,a01,a02],[a10,a11,a12],[a20,a21,a22]] = a;
  const cofactors: Matrix = [
    [a11*a22-a12*a21, a12*a20-a10*a22, a10*a21-a11*a20],
    [a02*a21-a01*a22, a00*a22-a02*a20, a01*a20-a00*a21],
    [a01*a12-a02*a11, a02*a10-a00*a12, a00*a11-a01*a10],
  ];
  const det = dot(a[0], cofactors[0]);
  if (!(det > 0)) throw new RangeError('Innovation covariance must be positive definite');
  return map((i,j) => cofactors[j]![i]! / det);
}

function advance(pose: Pose, distance: number, turn: number): Pose {
  const middle = pose[2] + turn / 2;
  return [pose[0] + distance * Math.cos(middle), pose[1] + distance * Math.sin(middle), wrap(pose[2] + turn)];
}

interface Estimate { pose: Pose; covariance: Matrix }

function predict(estimate: Estimate, distance: number, turn: number, noiseScale = 1): Estimate {
  const middle = estimate.pose[2] + turn / 2;
  const jacobian: Matrix = [[1, 0, -distance * Math.sin(middle)], [0, 1, distance * Math.cos(middle)], [0, 0, 1]];
  return {
    pose: advance(estimate.pose, distance, turn),
    covariance: add(multiply(multiply(jacobian, estimate.covariance), transpose(jacobian)), noiseScale === 1 ? processNoise : map((i, j) => processNoise[i]![j]! * noiseScale)),
  };
}

function correct(estimate: Estimate, fix: Pose, gateUpdates: boolean) {
  const { pose, covariance } = estimate;
  const residual: Pose = [fix[0] - pose[0], fix[1] - pose[1], wrap(fix[2] - pose[2])];
  const information = inverse(add(covariance, measurementNoise));
  const innovation = dot(residual, product(information, residual));
  if (gateUpdates && innovation > gate) return { estimate, innovation, rejected: true };

  const gain = multiply(covariance, information);
  const adjustment = product(gain, residual);
  const complement = map((i, j) => identity[i]![j]! - gain[i]![j]!);
  return {
    estimate: {
      pose: [pose[0] + adjustment[0], pose[1] + adjustment[1], wrap(pose[2] + adjustment[2])] as Pose,
      covariance: add(multiply(multiply(complement, covariance), transpose(complement)),
                      multiply(multiply(gain, measurementNoise), transpose(gain))),
    },
    innovation, rejected: false,
  };
}

function gaussian(seed: number) {
  let state = seed >>> 0;
  const uniform = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return (state + 0.5) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
}

export const sensorCases = [
  { id: 'nominal', label: 'Nominal sensors', slip: false, outliers: false, gyroBias: 0 },
  { id: 'slip', label: 'Wheel slip', slip: true, outliers: false, gyroBias: 0 },
  { id: 'bad-fixes', label: 'Bad pose fixes', slip: false, outliers: true, gyroBias: 0 },
  { id: 'combined', label: 'Wheel slip + bad fixes', slip: true, outliers: true, gyroBias: 0 },
  { id: 'gyro', label: 'Biased gyro during outage', slip: true, outliers: true, gyroBias: .11 },
] as const;

export type Scenario = (typeof sensorCases)[number];
export const methods = ['wheel', 'ungated', 'gated', 'adaptive'] as const;
type Method = (typeof methods)[number];
interface Frame { time: number; truth: Pose; wheel: Pose; ungated: Pose; gated: Pose; adaptive: Pose }
interface Fix { time: number; pose: Pose; corrupted: boolean; rejected: boolean; innovation: number; adaptiveRejected: boolean; adaptiveInnovation: number }
const posError = (actual: Pose, truth: Pose) => Math.hypot(actual[0] - truth[0], actual[1] - truth[1]);

export function runLocalization(scenario: Scenario, seed: number) {
  const noise = gaussian(seed);
  const gyroNoise = gaussian(seed + 8213);
  let disagreement = 0;
  let truth = initial;
  let wheel = initial;
  let gated = { pose: initial, covariance: diagonal(.0025, .0025, .0025) };
  let ungated = gated;
  let adaptive = gated;
  const frames: Frame[] = [{ time: 0, truth, wheel, ungated: ungated.pose, gated: gated.pose, adaptive: adaptive.pose }];
  const fixes: Fix[] = [];
  const squared = { wheel: 0, ungated: 0, gated: 0, adaptive: 0 };
  for (let step = 1; step <= stepCount; step++) {
    const time = step / 10;
    const speed = .7;
    const turning = (step > 80 && step <= 170) || (step > 250 && step <= 340);
    const omega = turning ? Math.PI / 9 : 0;
    truth = advance(truth, speed * dt, omega * dt);
    const slipping = scenario.slip && ((step >= 125 && step <= 178) || (step >= 280 && step <= 315));
    const left = (speed - wheelTrack * omega / 2) * (1.006 + (slipping ? .12 : 0)) + .035 * noise();
    const right = (speed + wheelTrack * omega / 2) * 1.018 + .035 * noise();
    const distance = (left + right) * dt / 2;
    const turn = (right - left) * dt / wheelTrack;
    wheel = advance(wheel, distance, turn);
    gated = predict(gated, distance, turn);
    ungated = predict(ungated, distance, turn);
    // Blend gyro and encoder yaw. Inflate process noise if the two measurements disagree.
    const gyroRate = omega + .008 + .018 * gyroNoise() + (step >= 120 && step < 220 ? scenario.gyroBias : 0);
    disagreement = .84 * disagreement + .16 * (turn / dt - gyroRate);
    const excess = Math.max(0, Math.min(1, (Math.abs(disagreement) - .045) / .13));
    const fusedTurn = .85 * gyroRate * dt + .15 * turn;
    adaptive = predict(adaptive, distance, fusedTurn, 2 + 20 * excess);

    if (step % 10 === 0 && !(step >= 120 && step < 220)) {
      const corrupted = scenario.outliers && [80, 260, 330].includes(step);
      const sign = step === 260 ? -1 : 1;
      const fix: Pose = [
        truth[0] + .075 * noise() + (corrupted ? sign * 1.27 : 0),
        truth[1] + .075 * noise() - (corrupted ? sign * .68 : 0),
        wrap(truth[2] + .055 * noise() + (corrupted ? sign * .44 : 0)),
      ];
      ungated = correct(ungated, fix, false).estimate;
      const update = correct(gated, fix, true);
      gated = update.estimate;
      const robust = correct(adaptive, fix, true);
      adaptive = robust.estimate;
      fixes.push({ time, pose: fix, corrupted, rejected: update.rejected, innovation: update.innovation,
                   adaptiveRejected: robust.rejected, adaptiveInnovation: robust.innovation });
    }

    const frame = { time, truth, wheel, ungated: ungated.pose, gated: gated.pose, adaptive: adaptive.pose };
    for (const method of methods) squared[method] += posError(frame[method], truth) ** 2;
    frames.push(frame);
  }
  return { frames, fixes, squared, samples: stepCount };
}

export function summarizeLocalization(scenario: Scenario, seeds: number[]) {
  const squared = { wheel: 0, ungated: 0, gated: 0, adaptive: 0 };
  let samples = 0, corrupt = 0, rejectedCorrupt = 0, clean = 0, rejectedClean = 0, adaptiveRejectedCorrupt = 0, adaptiveRejectedClean = 0;
  for (const seed of seeds) {
    const trace = runLocalization(scenario, seed);
    samples += trace.samples;
    for (const method of methods) squared[method] += trace.squared[method];
    for (const fix of trace.fixes) {
      if (fix.corrupted) {
        corrupt++;
        if (fix.rejected) rejectedCorrupt++;
        if (fix.adaptiveRejected) adaptiveRejectedCorrupt++;
      } else {
        clean++;
        if (fix.rejected) rejectedClean++;
        if (fix.adaptiveRejected) adaptiveRejectedClean++;
      }
    }
  }
  const rmse = Object.fromEntries(methods.map(method => [method, Math.sqrt(squared[method] / samples)])) as Record<Method, number>;
  return { rmse, samples, corrupt, rejectedCorrupt, clean, rejectedClean, adaptiveRejectedCorrupt, adaptiveRejectedClean };
}
