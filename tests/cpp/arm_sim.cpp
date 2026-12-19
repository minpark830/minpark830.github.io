// Reads one target per line from stdin (x y z pitch, then a seed q1..q4) and
// solves it with firmware/arm_ik.hpp, printing the joints, the remaining
// position and pitch errors, and the iteration count.
#include <cstdio>

#include "arm_ik.hpp"

int main() {
  arm::Pose t{};
  float seed[4];
  while (std::scanf("%f %f %f %f %f %f %f %f", &t.x, &t.y, &t.z, &t.pitch, &seed[0], &seed[1], &seed[2], &seed[3]) == 8) {
    const arm::Result r = arm::solve(t, seed);
    std::printf("%.9g %.9g %.9g %.9g %.9g %.9g %d\n", static_cast<double>(r.q[0]), static_cast<double>(r.q[1]),
                static_cast<double>(r.q[2]), static_cast<double>(r.q[3]), static_cast<double>(r.error),
                static_cast<double>(r.pitch_error), r.iterations);
  }
  return 0;
}
