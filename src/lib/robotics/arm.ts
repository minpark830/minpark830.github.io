/**
 * A four-joint arm with the link lengths of a ROBOTIS OpenManipulator-X,
 * solved with damped least squares, and the pick-and-place sequence the
 * demo runs. firmware/arm_ik.hpp is the same solver in C++.
 *
 * Frame: base on the table at the origin, x forward, y left, z up.
 * Joints: q1 base yaw; q2 shoulder elevation above horizontal; q3 elbow and
 * q4 wrist, each relative to the link before. The tool pitch is q2 + q3 + q4
 * (−90° points the gripper straight down).
 */

export type Joints = [number, number, number, number];
/** tool tip position (m) and tool pitch (rad) */
export interface Pose {
  x: number;
  y: number;
  z: number;
  pitch: number;
}

const deg = Math.PI / 180;
/** Link lengths, m: base to shoulder, upper arm (its bend straightened), forearm, wrist to gripper tip. */
export const LINKS = { d1: 0.077, a2: 0.13, a3: 0.124, a4: 0.126 } as const;
/** Joint limits chosen for this demo (elbow-up configurations only). */
export const LIMITS: [number, number][] = [
  [-160 * deg, 160 * deg],
  [0, 170 * deg],
  [-160 * deg, 0],
  [-130 * deg, 130 * deg],
];
/** fastest any joint may turn, rad/s: a limit set for this demo */
export const MAX_JOINT_SPEED = 3;
export const HOME: Joints = [0, 100 * deg, -110 * deg, -40 * deg];

export function forward(q: Joints): Pose {
  const [q1, q2, q3, q4] = q;
  const p2 = q2 + q3;
  const p3 = p2 + q4;
  const r = LINKS.a2 * Math.cos(q2) + LINKS.a3 * Math.cos(p2) + LINKS.a4 * Math.cos(p3);
  const z = LINKS.d1 + LINKS.a2 * Math.sin(q2) + LINKS.a3 * Math.sin(p2) + LINKS.a4 * Math.sin(p3);
  return { x: r * Math.cos(q1), y: r * Math.sin(q1), z, pitch: p3 };
}

/** Joint positions in space, base to tip, for drawing. */
export function skeleton(q: Joints): [number, number, number][] {
  const [q1, q2, q3, q4] = q;
  const c = Math.cos(q1);
  const s = Math.sin(q1);
  const pts: [number, number, number][] = [[0, 0, 0], [0, 0, LINKS.d1]];
  let r = 0;
  let z = LINKS.d1;
  let a = 0;
  for (const [len, dq] of [[LINKS.a2, q2], [LINKS.a3, q3], [LINKS.a4, q4]] as const) {
    a += dq;
    r += len * Math.cos(a);
    z += len * Math.sin(a);
    pts.push([r * c, r * s, z]);
  }
  return pts;
}

/** Closed-form inverse kinematics, elbow up. Returns null if the pose is out of reach. */
export function analytic(p: Pose): Joints | null {
  const q1 = Math.atan2(p.y, p.x);
  const r = Math.hypot(p.x, p.y);
  const wr = r - LINKS.a4 * Math.cos(p.pitch);
  const wz = p.z - LINKS.a4 * Math.sin(p.pitch) - LINKS.d1;
  const c3 = (wr * wr + wz * wz - LINKS.a2 ** 2 - LINKS.a3 ** 2) / (2 * LINKS.a2 * LINKS.a3);
  if (c3 > 1 || c3 < -1) return null;
  const q3 = -Math.acos(c3);
  const q2 = Math.atan2(wz, wr) - Math.atan2(LINKS.a3 * Math.sin(q3), LINKS.a2 + LINKS.a3 * Math.cos(q3));
  return [q1, q2, q3, p.pitch - q2 - q3];
}

/** Rows x, y, z, pitch; columns q1..q4. */
export function jacobian(q: Joints): number[][] {
  const [q1, q2, q3, q4] = q;
  const p2 = q2 + q3;
  const p3 = p2 + q4;
  const { a2, a3, a4 } = LINKS;
  const r = a2 * Math.cos(q2) + a3 * Math.cos(p2) + a4 * Math.cos(p3);
  // derivatives of r and z with respect to q2, q3, q4
  const dr = [-(a2 * Math.sin(q2) + a3 * Math.sin(p2) + a4 * Math.sin(p3)), -(a3 * Math.sin(p2) + a4 * Math.sin(p3)), -a4 * Math.sin(p3)];
  const dz = [a2 * Math.cos(q2) + a3 * Math.cos(p2) + a4 * Math.cos(p3), a3 * Math.cos(p2) + a4 * Math.cos(p3), a4 * Math.cos(p3)];
  const c = Math.cos(q1);
  const s = Math.sin(q1);
  return [
    [-r * s, c * dr[0]!, c * dr[1]!, c * dr[2]!],
    [r * c, s * dr[0]!, s * dr[1]!, s * dr[2]!],
    [0, dz[0]!, dz[1]!, dz[2]!],
    [0, 1, 1, 1],
  ];
}

/** Solve A x = b for a 4×4 system by Gaussian elimination with partial pivoting. */
function solve4(A: number[][], b: number[]): number[] {
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < 4; c++) {
    let p = c;
    for (let r = c + 1; r < 4; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
    [M[c], M[p]] = [M[p]!, M[c]!];
    for (let r = c + 1; r < 4; r++) {
      const f = M[r]![c]! / M[c]![c]!;
      for (let k = c; k < 5; k++) M[r]![k]! -= f * M[c]![k]!;
    }
  }
  const x = [0, 0, 0, 0];
  for (let r = 3; r >= 0; r--) {
    let s = M[r]![4]!;
    for (let k = r + 1; k < 4; k++) s -= M[r]![k]! * x[k]!;
    x[r] = s / M[r]![r]!;
  }
  return x;
}

/** Tool pitch counts as this many meters per radian, so position and angle errors weigh alike. */
const PITCH_WEIGHT = 0.1;
/** Damping: none away from singular poses, rising to LAMBDA_MAX as manipulability falls below W0. */
const LAMBDA_MAX = 0.03;
/** largest change in any joint per iteration, rad */
const MAX_STEP = 0.25;
const W0 = 2e-4;

interface Solution {
  q: Joints;
  /** remaining position error, m */
  error: number;
  /** remaining pitch error, rad */
  pitchError: number;
  iterations: number;
  /** sqrt(det(J Jᵀ)) at the answer, with pitch weighted: falls to zero at a singular pose */
  manipulability: number;
}

const clampJoints = (q: number[]): Joints => q.map((v, i) => Math.min(LIMITS[i]![1], Math.max(LIMITS[i]![0], v))) as Joints;

export function manipulability(J: number[][]): number {
  const Jw = J.map((row, i) => (i === 3 ? row.map((v) => v * PITCH_WEIGHT) : row));
  const JJt = Jw.map((a) => Jw.map((b) => a.reduce((s, v, k) => s + v * b[k]!, 0)));
  // det of a 4×4 by elimination
  const M = JJt.map((r) => [...r]);
  let det = 1;
  for (let c = 0; c < 4; c++) {
    let p = c;
    for (let r = c + 1; r < 4; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
    if (Math.abs(M[p]![c]!) < 1e-300) return 0;
    if (p !== c) { [M[c], M[p]] = [M[p]!, M[c]!]; det = -det; }
    det *= M[c]![c]!;
    for (let r = c + 1; r < 4; r++) {
      const f = M[r]![c]! / M[c]![c]!;
      for (let k = c; k < 4; k++) M[r]![k]! -= f * M[c]![k]!;
    }
  }
  return Math.sqrt(Math.max(0, det));
}

/**
 * Damped least squares: Δq = Jᵀ (J Jᵀ + λ² I)⁻¹ e, with λ raised only near
 * singular poses (Nakamura and Hanafusa). A joint at its limit that the step
 * would push further drops out of that step, no joint moves more than
 * MAX_STEP per iteration, and the base starts pointed at the target.
 */
export function solve(target: Pose, seed: Joints, maxIter = 100): Solution {
  let q = clampJoints(seed);
  // The base angle is fixed by the target's direction, so start there. Left to
  // itself, DLS would rather reach backward over the top than turn the base.
  if (Math.hypot(target.x, target.y) > 1e-6) q = clampJoints([Math.atan2(target.y, target.x), q[1], q[2], q[3]]);
  let it = 0;
  let p = forward(q);
  const err = () => [target.x - p.x, target.y - p.y, target.z - p.z, PITCH_WEIGHT * wrap(target.pitch - p.pitch)];
  let e = err();
  for (; it < maxIter && Math.hypot(...e) > 1e-9; it++) {
    const J = jacobian(q);
    const w = manipulability(J);
    const lambda2 = w < W0 ? LAMBDA_MAX * LAMBDA_MAX * (1 - (w / W0) ** 2) : 0;
    const step = (frozen: boolean[]) => {
      // a joint held at its limit drops out of the solve: its column is zeroed
      const Jw = J.map((row, i) => row.map((v, k) => (frozen[k] ? 0 : i === 3 ? v * PITCH_WEIGHT : v)));
      const A = Jw.map((a, i) => Jw.map((b, j) => a.reduce((s, v, k) => s + v * b[k]!, 0) + (i === j ? lambda2 + 1e-12 : 0)));
      const y = solve4(A, e);
      return [0, 1, 2, 3].map((k) => Jw.reduce((s, row, i) => s + row[k]! * y[i]!, 0));
    };
    let dq = step([false, false, false, false]);
    const pinned = dq.map((d, k) => (q[k]! <= LIMITS[k]![0] + 1e-12 && d < 0) || (q[k]! >= LIMITS[k]![1] - 1e-12 && d > 0));
    if (pinned.some(Boolean)) dq = step(pinned);
    // no joint moves more than MAX_STEP in one iteration
    const big = Math.max(...dq.map(Math.abs));
    if (big > MAX_STEP) dq = dq.map((d) => (d * MAX_STEP) / big);
    q = clampJoints(q.map((v, k) => v + dq[k]!));
    p = forward(q);
    e = err();
  }
  return {
    q,
    error: Math.hypot(e[0]!, e[1]!, e[2]!),
    pitchError: Math.abs(e[3]! / PITCH_WEIGHT),
    iterations: it,
    manipulability: manipulability(jacobian(q)),
  };
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

// ---------- pick and place ----------
export interface Task {
  pick: [number, number];
  place: [number, number];
  /** seconds for each move */
  moveTime: number;
  /** straight lines in space, or straight lines in joint space */
  cartesian: boolean;
}
/** blocks are 25 mm cubes; the gripper closes on a block's middle */
export const BLOCK = 0.025;
const GRASP_Z = BLOCK / 2;
const ABOVE = 0.06;
export const DEFAULT_TASK: Task = { pick: [0.17, -0.08], place: [0.12, 0.16], moveTime: 1.2, cartesian: true };
export const MOVE_TIME = { min: 0.3, max: 2, step: 0.1 } as const;

interface Frame {
  t: number;
  q: Joints;
  tip: Pose;
  /** gripper opening, 0 shut to 1 open */
  open: number;
  /** where the block is: in the gripper, or resting on the table */
  block: [number, number, number];
  segment: string;
}
export interface TaskRun {
  frames: Frame[];
  /** largest distance from the straight vertical line on the approach and lift moves, m */
  deviation: number;
  /** fastest any joint turned, rad/s */
  peakSpeed: number;
  cycleTime: number;
  /** the first waypoint out of reach, if any */
  unreachable: string | null;
}

/** minimum-jerk time scaling, 0 to 1 */
const minJerk = (s: number) => s * s * s * (10 - 15 * s + 6 * s * s);

export function runTask(task: Task): TaskRun {
  const down = -Math.PI / 2;
  const at = ([x, y]: [number, number], z: number): Pose => ({ x, y, z, pitch: down });
  const homePose = forward(HOME);
  const waypoints: [string, Pose, number][] = [
    // name, pose, gripper opening at the end of the move
    ['Move above the block', at(task.pick, GRASP_Z + ABOVE), 1],
    ['Lower to the block', at(task.pick, GRASP_Z), 1],
    ['Close the gripper', at(task.pick, GRASP_Z), 0],
    ['Lift', at(task.pick, GRASP_Z + ABOVE), 0],
    ['Carry to the drop point', at(task.place, GRASP_Z + ABOVE), 0],
    ['Lower', at(task.place, GRASP_Z), 0],
    ['Open the gripper', at(task.place, GRASP_Z), 1],
    ['Lift clear', at(task.place, GRASP_Z + ABOVE), 1],
    ['Return home', homePose, 1],
  ];
  // the straight vertical moves near the blocks, where a curved path would hit them
  const vertical = new Set(['Lower to the block', 'Lift', 'Lower', 'Lift clear']);

  let q: Joints = [...HOME];
  let open = 1;
  let held = false;
  let block: [number, number, number] = [task.pick[0], task.pick[1], GRASP_Z];
  const frames: Frame[] = [];
  let t = 0;
  let deviation = 0;
  let peakSpeed = 0;
  let unreachable: string | null = null;
  const dt = 0.01;
  frames.push({ t, q: [...q], tip: forward(q), open, block: [...block], segment: 'Start at home' });

  for (const [name, goal, endOpen] of waypoints) {
    const gripOnly = name.includes('gripper');
    const duration = gripOnly ? 0.4 : task.moveTime;
    const start = forward(q);
    const q0: Joints = [...q];
    // the joint-space version needs the goal's joint angles up front
    const qGoal = task.cartesian ? null : solve(goal, q, 200);
    if (qGoal && qGoal.error > 1e-4) unreachable ??= name;
    const n = Math.max(1, Math.round(duration / dt));
    for (let i = 1; i <= n; i++) {
      const s = minJerk(i / n);
      let next: Joints;
      if (gripOnly) {
        next = q;
        open = endOpen === 1 ? s : 1 - s;
      } else if (task.cartesian || !qGoal) {
        const target: Pose = {
          x: start.x + (goal.x - start.x) * s,
          y: start.y + (goal.y - start.y) * s,
          z: start.z + (goal.z - start.z) * s,
          pitch: start.pitch + wrap(goal.pitch - start.pitch) * s,
        };
        const sol = solve(target, q, 50);
        if (sol.error > 1e-4) unreachable ??= name;
        next = sol.q;
      } else {
        next = q0.map((v, k) => v + (qGoal.q[k]! - v) * s) as Joints;
      }
      const speed = Math.max(...next.map((v, k) => Math.abs(v - q[k]!) / dt));
      peakSpeed = Math.max(peakSpeed, speed);
      q = next;
      t += dt;
      const tip = forward(q);
      if (vertical.has(name)) deviation = Math.max(deviation, Math.hypot(tip.x - goal.x, tip.y - goal.y));
      if (held) block = [tip.x, tip.y, tip.z];
      frames.push({ t, q: [...q], tip, open, block: [...block], segment: name });
    }
    if (name === 'Close the gripper') held = true;
    if (name === 'Open the gripper') { held = false; block = [goal.x, goal.y, GRASP_Z]; }
  }
  return { frames, deviation, peakSpeed, cycleTime: t, unreachable };
}

export const REQUIREMENTS = { deviation: 0.001, peakSpeed: MAX_JOINT_SPEED } as const;

export function advise(run: TaskRun, _task: Task): string {
  if (run.unreachable) return `“${run.unreachable}” is out of reach. Pick a point closer to the base.`;
  if (run.deviation > REQUIREMENTS.deviation) return 'The gripper swings sideways near the blocks. Turn on straight-line moves.';
  if (run.peakSpeed > REQUIREMENTS.peakSpeed) return 'A joint turns faster than its limit. Give each move more time.';
  return 'Both requirements pass.';
}
