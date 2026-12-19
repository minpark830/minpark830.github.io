// Geometric tracking controller for a quadrotor on SE(3), after Lee, Leok,
// and McClamroch (2010) with the attitude error of Lee (2012), sized for a
// Crazyflie 2.0. Call update() at the control rate with the estimated state
// and the reference; it returns the four motor thrusts. Float only, no heap,
// no exceptions.
//
// World frame: x east, y north, z up. Body frame: x forward, y left, z up.
// Motors: front-right, back-right, back-left, front-left.
#pragma once

#include <cmath>

namespace se3 {

struct Vec3 {
  float x, y, z;
};

struct Params {
  float mass = 0.033f;                       // kg
  float gravity = 9.81f;                     // m/s^2
  Vec3 inertia = {1.395e-5f, 1.436e-5f, 2.173e-5f};  // kg m^2
  float arm = 0.046f;                        // centre to motor, m
  float kappa = 0.0251f;                     // yaw moment per newton, m
  float f_max = 0.148f;                      // N per motor
  float max_tilt = 0.6108652f;               // 35 degrees
};

struct Gains {
  float kx, kv, ki;  // position, velocity, integral
  Vec3 kR, kW;       // attitude, body rate
};

struct State {
  Vec3 p, v;
  float qw, qx, qy, qz;  // body to world, unit quaternion
  Vec3 w;                // body angular velocity, rad/s
};

struct Reference {
  Vec3 p, v, a;
  float yaw;
};

struct Output {
  float f[4];    // motor thrusts, N
  float thrust;  // collective, before mixing
  Vec3 moment;   // body moments, before mixing
};

namespace detail {
inline Vec3 cross(const Vec3& a, const Vec3& b) {
  return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x};
}
inline Vec3 unit(const Vec3& a) {
  const float n = std::sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
  return {a.x / n, a.y / n, a.z / n};
}
inline float clampf(float v, float lo, float hi) { return v < lo ? lo : (v > hi ? hi : v); }
inline float min4(const float v[4]) { return std::fmin(std::fmin(v[0], v[1]), std::fmin(v[2], v[3])); }
inline float max4(const float v[4]) { return std::fmax(std::fmax(v[0], v[1]), std::fmax(v[2], v[3])); }
}  // namespace detail

class Controller {
 public:
  explicit Controller(const Params& p = Params()) : p_(p) { reset(); }

  void reset() { integral_ = {0.0f, 0.0f, 0.0f}; }
  Vec3 integral() const { return integral_; }

  // Thrust and moments to motor thrusts. If a motor would leave [0, f_max],
  // yaw goes first, then the collective shifts, then roll and pitch scale.
  void mix(float thrust, const Vec3& m, float f[4]) const {
    const float a = p_.arm / std::sqrt(2.0f);
    const float mx[4] = {a, -a, -a, a};
    const float my[4] = {-a, -a, a, a};
    const float spin[4] = {-1.0f, 1.0f, -1.0f, 1.0f};
    const float base = thrust / 4.0f;
    float rp[4], yaw[4];
    bool fits = true;
    for (int i = 0; i < 4; ++i) {
      rp[i] = (my[i] * m.x) / (4.0f * a * a) - (mx[i] * m.y) / (4.0f * a * a);
      yaw[i] = (spin[i] * m.z) / (4.0f * p_.kappa);
      f[i] = base + rp[i] + yaw[i];
      if (f[i] < -1e-6f || f[i] > p_.f_max + 1e-6f) fits = false;
    }
    if (!fits) {
      const float spread = detail::max4(rp) - detail::min4(rp);
      if (spread > p_.f_max) {
        for (float& r : rp) r *= p_.f_max / spread;
      }
      const float shifted = std::fmin(std::fmax(base, -detail::min4(rp)), p_.f_max - detail::max4(rp));
      float room = 1.0f;
      for (int i = 0; i < 4; ++i) {
        f[i] = shifted + rp[i];
        if (yaw[i] > 0.0f) room = std::fmin(room, (p_.f_max - f[i]) / yaw[i]);
        if (yaw[i] < 0.0f) room = std::fmin(room, f[i] / -yaw[i]);
      }
      room = detail::clampf(room, 0.0f, 1.0f);
      for (int i = 0; i < 4; ++i) f[i] += room * yaw[i];
    }
    for (int i = 0; i < 4; ++i) f[i] = detail::clampf(f[i], 0.0f, p_.f_max);
  }

  Output update(const State& s, const Reference& r, const Gains& k, float dt) {
    using detail::clampf;
    const Vec3 ex = {s.p.x - r.p.x, s.p.y - r.p.y, s.p.z - r.p.z};
    const Vec3 ev = {s.v.x - r.v.x, s.v.y - r.v.y, s.v.z - r.v.z};
    if (k.ki > 0.0f) {
      integral_.x = clampf(integral_.x + ex.x * dt, -kIntLimit, kIntLimit);
      integral_.y = clampf(integral_.y + ex.y * dt, -kIntLimit, kIntLimit);
      integral_.z = clampf(integral_.z + ex.z * dt, -kIntLimit, kIntLimit);
    }
    // desired force: feedback, gravity, and the reference's acceleration
    Vec3 F = {
        -k.kx * ex.x - k.kv * ev.x - k.ki * integral_.x + p_.mass * r.a.x,
        -k.kx * ex.y - k.kv * ev.y - k.ki * integral_.y + p_.mass * r.a.y,
        -k.kx * ex.z - k.kv * ev.z - k.ki * integral_.z + p_.mass * (r.a.z + p_.gravity),
    };
    // never more tilt than max_tilt, never a push downward
    F.z = std::fmax(F.z, 0.2f * p_.mass * p_.gravity);
    const float h = std::sqrt(F.x * F.x + F.y * F.y);
    const float h_max = F.z * std::tan(p_.max_tilt);
    if (h > h_max) {
      F.x *= h_max / h;
      F.y *= h_max / h;
    }

    // current attitude as a rotation matrix, row-major
    const float w = s.qw, x = s.qx, y = s.qy, z = s.qz;
    const float R[9] = {
        1 - 2 * (y * y + z * z), 2 * (x * y - w * z),     2 * (x * z + w * y),
        2 * (x * y + w * z),     1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
        2 * (x * z - w * y),     2 * (y * z + w * x),     1 - 2 * (x * x + y * y),
    };
    Output out{};
    out.thrust = std::fmax(0.0f, F.x * R[2] + F.y * R[5] + F.z * R[8]);

    // desired attitude: body z along F, heading from the reference yaw
    const Vec3 b3 = detail::unit(F);
    const Vec3 b2 = detail::unit(detail::cross(b3, {std::cos(r.yaw), std::sin(r.yaw), 0.0f}));
    const Vec3 b1 = detail::cross(b2, b3);
    const float Rd[9] = {b1.x, b2.x, b3.x, b1.y, b2.y, b3.y, b1.z, b2.z, b3.z};

    // eR = vee(Rd' R - R' Rd) / (2 sqrt(1 + tr(Rd' R)))
    float E[9];
    float tr = 0.0f;
    for (int i = 0; i < 3; ++i) {
      for (int j = 0; j < 3; ++j) {
        float a = 0.0f, b = 0.0f;
        for (int n = 0; n < 3; ++n) {
          a += Rd[n * 3 + i] * R[n * 3 + j];
          b += R[n * 3 + i] * Rd[n * 3 + j];
        }
        E[i * 3 + j] = a - b;
        if (i == j) tr += a;
      }
    }
    const float d = 2.0f * std::sqrt(std::fmax(1.0f + tr, 0.01f));
    const Vec3 eR = {E[7] / d, E[2] / d, E[3] / d};
    const Vec3 Jw = {p_.inertia.x * s.w.x, p_.inertia.y * s.w.y, p_.inertia.z * s.w.z};
    const Vec3 gyro = detail::cross(s.w, Jw);
    out.moment = {
        -k.kR.x * eR.x - k.kW.x * s.w.x + gyro.x,
        -k.kR.y * eR.y - k.kW.y * s.w.y + gyro.y,
        -k.kR.z * eR.z - k.kW.z * s.w.z + gyro.z,
    };
    mix(out.thrust, out.moment, out.f);
    return out;
  }

 private:
  static constexpr float kIntLimit = 0.5f;  // m s
  Params p_;
  Vec3 integral_;
};

}  // namespace se3
