// Reads a continuous-time model and weights from stdin and prints the LQR
// gains from firmware/lqr.hpp, then the float control law's torque for each
// state that follows.
//
// Input: A (16, row by row) B (4) T Q (4) R, then any number of states (4 each).
#include <cstdio>

#include "lqr.hpp"

int main() {
  lqr::Model m{};
  for (auto& row : m.A) {
    for (double& v : row) {
      if (std::scanf("%lf", &v) != 1) return 2;
    }
  }
  for (double& v : m.B) {
    if (std::scanf("%lf", &v) != 1) return 2;
  }
  double T = 0.0, Q[lqr::N], R = 0.0;
  if (std::scanf("%lf", &T) != 1) return 2;
  for (double& v : Q) {
    if (std::scanf("%lf", &v) != 1) return 2;
  }
  if (std::scanf("%lf", &R) != 1) return 2;
  const lqr::Design d = lqr::design(m, T, Q, R);
  std::printf("%.15g %.15g %.15g %.15g %d %d\n", d.K[0], d.K[1], d.K[2], d.K[3], d.iterations, d.converged ? 1 : 0);
  const lqr::Controller c(d.K, 0.6f);
  float x[lqr::N];
  while (std::scanf("%f %f %f %f", &x[0], &x[1], &x[2], &x[3]) == 4) {
    std::printf("%.9g\n", static_cast<double>(c.update(x)));
  }
  return 0;
}
