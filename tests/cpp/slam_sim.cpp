// Replays recorded odometry and measurements through firmware/ekf_slam.hpp.
//
// First line: start x y heading, then noise speed turn turn_per_speed range bearing.
// Then lines "p v w dt" (predict) and "z range bearing" (update), in order.
// Prints each update's result on one line, then the final state.
#include <cstdio>

#include "ekf_slam.hpp"

int main() {
  double x, y, h;
  slam::Noise q{};
  if (std::scanf("%lf %lf %lf %lf %lf %lf %lf %lf", &x, &y, &h, &q.speed, &q.turn, &q.turn_per_speed, &q.range, &q.bearing) != 8) return 2;
  static slam::Ekf ekf(x, y, h, q);  // static: the covariance is too big for a small stack
  char kind[2];
  while (std::scanf("%1s", kind) == 1) {
    if (kind[0] == 'p') {
      double v, w, dt;
      if (std::scanf("%lf %lf %lf", &v, &w, &dt) != 3) return 2;
      ekf.predict(v, w, dt);
    } else {
      double r, b;
      if (std::scanf("%lf %lf", &r, &b) != 2) return 2;
      std::printf("%d ", ekf.update(r, b));
    }
  }
  std::printf("\n%d", ekf.landmarks());
  for (int i = 0; i < 3 + 2 * ekf.landmarks(); ++i) std::printf(" %.17g", ekf.state(i));
  std::printf("\n");
  return 0;
}
