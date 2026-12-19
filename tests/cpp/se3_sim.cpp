// Reads one case per line from stdin and runs firmware/se3_control.hpp on it
// twice with a fresh controller (so the integral path runs too), printing the
// second step's four motor thrusts, collective thrust, and moments.
//
// Each line: p(3) v(3) q(4, w first) w(3) ref p(3) v(3) a(3) yaw
//            kx kv ki kR(3) kW(3) dt
#include <cstdio>

#include "se3_control.hpp"

int main() {
  se3::State s{};
  se3::Reference r{};
  se3::Gains k{};
  float dt = 0.0f;
  while (std::scanf("%f %f %f %f %f %f %f %f %f %f %f %f %f %f %f %f %f %f %f %f %f %f %f %f %f %f %f %f %f %f %f %f %f",
                    &s.p.x, &s.p.y, &s.p.z, &s.v.x, &s.v.y, &s.v.z, &s.qw, &s.qx, &s.qy, &s.qz, &s.w.x, &s.w.y, &s.w.z,
                    &r.p.x, &r.p.y, &r.p.z, &r.v.x, &r.v.y, &r.v.z, &r.a.x, &r.a.y, &r.a.z, &r.yaw, &k.kx, &k.kv, &k.ki,
                    &k.kR.x, &k.kR.y, &k.kR.z, &k.kW.x, &k.kW.y, &k.kW.z, &dt) == 33) {
    se3::Controller c;
    c.update(s, r, k, dt);
    const se3::Output o = c.update(s, r, k, dt);
    std::printf("%.9g %.9g %.9g %.9g %.9g %.9g %.9g %.9g\n", static_cast<double>(o.f[0]), static_cast<double>(o.f[1]),
                static_cast<double>(o.f[2]), static_cast<double>(o.f[3]), static_cast<double>(o.thrust),
                static_cast<double>(o.moment.x), static_cast<double>(o.moment.y), static_cast<double>(o.moment.z));
  }
  return 0;
}
