// Inverse kinematics for a four-joint arm with OpenManipulator-X link
// lengths: damped least squares with damping only near singular poses. A
// joint at its limit that a step would push further drops out of that step,
// and no joint moves more than kMaxStep per iteration. Float only, no heap,
// no exceptions.
//
// Joints: base yaw, shoulder elevation, elbow, wrist (each relative to the
// link before). Task: tool tip x, y, z (m) and tool pitch (rad), with pitch
// weighted by kPitchWeight meters per radian.
#pragma once

#include <cmath>

namespace arm {

struct Pose {
  float x, y, z, pitch;
};

struct Result {
  float q[4];
  float error;        // remaining position error, m
  float pitch_error;  // remaining pitch error, rad
  int iterations;
};

constexpr float kD1 = 0.077f, kA2 = 0.130f, kA3 = 0.124f, kA4 = 0.126f;
constexpr float kPi = 3.14159265f;
constexpr float kDeg = kPi / 180.0f;
constexpr float kLo[4] = {-160.0f * kDeg, 0.0f, -160.0f * kDeg, -130.0f * kDeg};
constexpr float kHi[4] = {160.0f * kDeg, 170.0f * kDeg, 0.0f, 130.0f * kDeg};
constexpr float kPitchWeight = 0.1f;
constexpr float kLambdaMax = 0.03f;
constexpr float kW0 = 2e-4f;
constexpr float kMaxStep = 0.25f;  // rad per iteration

inline Pose forward(const float q[4]) {
  const float p2 = q[1] + q[2];
  const float p3 = p2 + q[3];
  const float r = kA2 * std::cos(q[1]) + kA3 * std::cos(p2) + kA4 * std::cos(p3);
  const float z = kD1 + kA2 * std::sin(q[1]) + kA3 * std::sin(p2) + kA4 * std::sin(p3);
  return {r * std::cos(q[0]), r * std::sin(q[0]), z, p3};
}

namespace detail {

inline float wrap(float a) { return std::atan2(std::sin(a), std::cos(a)); }
inline float clampf(float v, float lo, float hi) { return v < lo ? lo : (v > hi ? hi : v); }

// Jacobian with the pitch row already weighted. Rows x, y, z, pitch.
inline void jacobian(const float q[4], float J[4][4]) {
  const float p2 = q[1] + q[2];
  const float p3 = p2 + q[3];
  const float r = kA2 * std::cos(q[1]) + kA3 * std::cos(p2) + kA4 * std::cos(p3);
  const float dr[3] = {-(kA2 * std::sin(q[1]) + kA3 * std::sin(p2) + kA4 * std::sin(p3)),
                       -(kA3 * std::sin(p2) + kA4 * std::sin(p3)), -kA4 * std::sin(p3)};
  const float dz[3] = {kA2 * std::cos(q[1]) + kA3 * std::cos(p2) + kA4 * std::cos(p3),
                       kA3 * std::cos(p2) + kA4 * std::cos(p3), kA4 * std::cos(p3)};
  const float c = std::cos(q[0]), s = std::sin(q[0]);
  J[0][0] = -r * s;
  J[1][0] = r * c;
  J[2][0] = 0.0f;
  J[3][0] = 0.0f;
  for (int k = 0; k < 3; ++k) {
    J[0][k + 1] = c * dr[k];
    J[1][k + 1] = s * dr[k];
    J[2][k + 1] = dz[k];
    J[3][k + 1] = kPitchWeight;
  }
}

// Determinant of a 4x4, by elimination with partial pivoting (destroys M).
inline float det4(float M[4][4]) {
  float det = 1.0f;
  for (int c = 0; c < 4; ++c) {
    int p = c;
    for (int r = c + 1; r < 4; ++r) {
      if (std::fabs(M[r][c]) > std::fabs(M[p][c])) p = r;
    }
    if (std::fabs(M[p][c]) < 1e-30f) return 0.0f;
    if (p != c) {
      for (int k = 0; k < 4; ++k) {
        const float t = M[c][k];
        M[c][k] = M[p][k];
        M[p][k] = t;
      }
      det = -det;
    }
    det *= M[c][c];
    for (int r = c + 1; r < 4; ++r) {
      const float f = M[r][c] / M[c][c];
      for (int k = c; k < 4; ++k) M[r][k] -= f * M[c][k];
    }
  }
  return det;
}

// Solve A x = b (destroys A and b).
inline void solve4(float A[4][4], float b[4], float x[4]) {
  for (int c = 0; c < 4; ++c) {
    int p = c;
    for (int r = c + 1; r < 4; ++r) {
      if (std::fabs(A[r][c]) > std::fabs(A[p][c])) p = r;
    }
    for (int k = 0; k < 4; ++k) {
      const float t = A[c][k];
      A[c][k] = A[p][k];
      A[p][k] = t;
    }
    const float tb = b[c];
    b[c] = b[p];
    b[p] = tb;
    for (int r = c + 1; r < 4; ++r) {
      const float f = A[r][c] / A[c][c];
      for (int k = c; k < 4; ++k) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  for (int r = 3; r >= 0; --r) {
    float s = b[r];
    for (int k = r + 1; k < 4; ++k) s -= A[r][k] * x[k];
    x[r] = s / A[r][r];
  }
}

// One damped least-squares step, with frozen joints' columns removed.
inline void step(const float J[4][4], const bool frozen[4], float lambda2, const float e[4], float dq[4]) {
  float Jf[4][4];
  for (int i = 0; i < 4; ++i) {
    for (int k = 0; k < 4; ++k) Jf[i][k] = frozen[k] ? 0.0f : J[i][k];
  }
  float A[4][4];
  for (int i = 0; i < 4; ++i) {
    for (int j = 0; j < 4; ++j) {
      float s = 0.0f;
      for (int k = 0; k < 4; ++k) s += Jf[i][k] * Jf[j][k];
      A[i][j] = s + (i == j ? lambda2 + 1e-12f : 0.0f);
    }
  }
  float b[4] = {e[0], e[1], e[2], e[3]};
  float y[4];
  solve4(A, b, y);
  for (int k = 0; k < 4; ++k) {
    float d = 0.0f;
    for (int i = 0; i < 4; ++i) d += Jf[i][k] * y[i];
    dq[k] = d;
  }
}

}  // namespace detail

// Solve for the joints that put the tool at `target`, starting from `seed`.
inline Result solve(const Pose& target, const float seed[4], int max_iter = 100) {
  using namespace detail;
  Result res{};
  for (int i = 0; i < 4; ++i) res.q[i] = clampf(seed[i], kLo[i], kHi[i]);
  // the base angle is fixed by the target's direction: start there
  if (std::sqrt(target.x * target.x + target.y * target.y) > 1e-6f) {
    res.q[0] = clampf(std::atan2(target.y, target.x), kLo[0], kHi[0]);
  }
  float e[4];
  auto error = [&]() {
    const Pose p = forward(res.q);
    e[0] = target.x - p.x;
    e[1] = target.y - p.y;
    e[2] = target.z - p.z;
    e[3] = kPitchWeight * wrap(target.pitch - p.pitch);
  };
  error();
  int it = 0;
  for (; it < max_iter && std::sqrt(e[0] * e[0] + e[1] * e[1] + e[2] * e[2] + e[3] * e[3]) > 1e-9f; ++it) {
    float J[4][4];
    jacobian(res.q, J);
    float M[4][4];
    for (int i = 0; i < 4; ++i) {
      for (int j = 0; j < 4; ++j) {
        float s = 0.0f;
        for (int k = 0; k < 4; ++k) s += J[i][k] * J[j][k];
        M[i][j] = s;
      }
    }
    const float w = std::sqrt(std::fmax(0.0f, det4(M)));
    const float ratio = w / kW0;
    const float lambda2 = w < kW0 ? kLambdaMax * kLambdaMax * (1.0f - ratio * ratio) : 0.0f;
    bool frozen[4] = {false, false, false, false};
    float dq[4];
    step(J, frozen, lambda2, e, dq);
    bool any = false;
    for (int k = 0; k < 4; ++k) {
      frozen[k] = (res.q[k] <= kLo[k] + 1e-6f && dq[k] < 0.0f) || (res.q[k] >= kHi[k] - 1e-6f && dq[k] > 0.0f);
      any = any || frozen[k];
    }
    if (any) step(J, frozen, lambda2, e, dq);
    float big = 0.0f;
    for (int k = 0; k < 4; ++k) big = std::fmax(big, std::fabs(dq[k]));
    const float scale = big > kMaxStep ? kMaxStep / big : 1.0f;
    for (int k = 0; k < 4; ++k) res.q[k] = clampf(res.q[k] + dq[k] * scale, kLo[k], kHi[k]);
    error();
  }
  res.iterations = it;
  res.error = std::sqrt(e[0] * e[0] + e[1] * e[1] + e[2] * e[2]);
  res.pitch_error = std::fabs(e[3] / kPitchWeight);
  return res;
}

}  // namespace arm
