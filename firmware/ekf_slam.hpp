// EKF-SLAM for a rover with wheel odometry and a range-bearing sensor, with
// unknown data association: each measurement goes to the nearest landmark
// inside a chi-square gate, starts a new landmark if it is far outside every
// gate, and is dropped if it falls in between. Fixed-size arrays, no heap,
// no exceptions. It works in double: with up to 51 states and thousands of
// updates, float rounding builds up in the covariance.
//
// State: x, y, heading, then x, y of each landmark. Units m and rad.
#pragma once

#include <cmath>

namespace slam {

constexpr int kMaxLandmarks = 24;
constexpr int kDim = 3 + 2 * kMaxLandmarks;
constexpr double kGateAccept = 13.82;  // chi-square, 2 dof, 99.9%
constexpr double kGateFresh = 27.63;   // chi-square, 2 dof, 99.9999%

struct Noise {
  double speed, turn, turn_per_speed;  // odometry: per m/s, per rad/s, per m/s
  double range, bearing;               // sensor: m, rad
};

class Ekf {
 public:
  Ekf(double x, double y, double heading, const Noise& q) : q_(q) {
    for (double& v : mu_) v = 0.0;
    for (auto& row : P_) {
      for (double& v : row) v = 0.0;
    }
    mu_[0] = x;
    mu_[1] = y;
    mu_[2] = heading;
    for (int i = 0; i < 3; ++i) P_[i][i] = 1e-6;  // the start anchors the map
  }

  int landmarks() const { return n_; }
  double state(int i) const { return mu_[i]; }
  double cov(int i, int j) const { return P_[i][j]; }

  void predict(double v, double w, double dt) {
    const double c = std::cos(mu_[2]), s = std::sin(mu_[2]);
    mu_[0] += v * dt * c;
    mu_[1] += v * dt * s;
    mu_[2] = wrap(mu_[2] + w * dt);
    const double g02 = -v * dt * s, g12 = v * dt * c;
    const int n = size();
    for (int j = 0; j < n; ++j) {
      P_[0][j] += g02 * P_[2][j];
      P_[1][j] += g12 * P_[2][j];
    }
    for (int i = 0; i < n; ++i) {
      P_[i][0] += g02 * P_[i][2];
      P_[i][1] += g12 * P_[i][2];
    }
    const double sv2 = sq(q_.speed * std::fabs(v)) + 1e-6;
    const double sw2 = sq(q_.turn * std::fabs(w)) + sq(q_.turn_per_speed * std::fabs(v)) + 1e-6;
    const double V[3][2] = {{dt * c, 0.0}, {dt * s, 0.0}, {0.0, dt}};
    for (int i = 0; i < 3; ++i) {
      for (int j = 0; j < 3; ++j) P_[i][j] += V[i][0] * sv2 * V[j][0] + V[i][1] * sw2 * V[j][1];
    }
  }

  // Returns the landmark matched, a new landmark's index, or -1 if dropped.
  int update(double range, double bearing) {
    const double R[2] = {sq(q_.range), sq(q_.bearing)};
    int best = -1;
    double best_d = 1e300;
    for (int k = 0; k < n_; ++k) {
      Innovation in;
      innovation(k, R, in);
      const double v0 = range - in.z[0], v1 = wrap(bearing - in.z[1]);
      const double det = in.S[0][0] * in.S[1][1] - in.S[0][1] * in.S[1][0];
      const double d2 = (in.S[1][1] * v0 * v0 - 2.0 * in.S[0][1] * v0 * v1 + in.S[0][0] * v1 * v1) / det;
      if (d2 < best_d) {
        best_d = d2;
        best = k;
      }
    }
    if (best >= 0 && best_d < kGateAccept) {
      correct(best, range, bearing, R);
      return best;
    }
    if ((best >= 0 && best_d < kGateFresh) || n_ >= kMaxLandmarks) return -1;
    add(range, bearing, R);
    return n_ - 1;
  }

 private:
  struct Innovation {
    double z[2];
    double S[2][2];
    double PHt[kDim][2];
  };

  static double sq(double v) { return v * v; }
  static double wrap(double a) { return std::atan2(std::sin(a), std::cos(a)); }
  int size() const { return 3 + 2 * n_; }

  void innovation(int k, const double R[2], Innovation& out) const {
    const int li = 3 + 2 * k;
    const double dx = mu_[li] - mu_[0], dy = mu_[li + 1] - mu_[1];
    const double q = dx * dx + dy * dy, r = std::sqrt(q);
    out.z[0] = r;
    out.z[1] = wrap(std::atan2(dy, dx) - mu_[2]);
    const double Hp[2][3] = {{-dx / r, -dy / r, 0.0}, {dy / q, -dx / q, -1.0}};
    const double Hl[2][2] = {{dx / r, dy / r}, {-dy / q, dx / q}};
    const int n = size();
    for (int i = 0; i < n; ++i) {
      for (int a = 0; a < 2; ++a) {
        double s = 0.0;
        for (int j = 0; j < 3; ++j) s += P_[i][j] * Hp[a][j];
        s += P_[i][li] * Hl[a][0] + P_[i][li + 1] * Hl[a][1];
        out.PHt[i][a] = s;
      }
    }
    for (int a = 0; a < 2; ++a) {
      for (int b = 0; b < 2; ++b) {
        double s = (a == b) ? R[a] : 0.0;
        for (int j = 0; j < 3; ++j) s += Hp[a][j] * out.PHt[j][b];
        s += Hl[a][0] * out.PHt[li][b] + Hl[a][1] * out.PHt[li + 1][b];
        out.S[a][b] = s;
      }
    }
  }

  void correct(int k, double range, double bearing, const double R[2]) {
    Innovation in;
    innovation(k, R, in);
    const int n = size();
    const double det = in.S[0][0] * in.S[1][1] - in.S[0][1] * in.S[1][0];
    const double Si[2][2] = {{in.S[1][1] / det, -in.S[0][1] / det}, {-in.S[1][0] / det, in.S[0][0] / det}};
    const double v[2] = {range - in.z[0], wrap(bearing - in.z[1])};
    double K[kDim][2];
    for (int i = 0; i < n; ++i) {
      for (int b = 0; b < 2; ++b) K[i][b] = in.PHt[i][0] * Si[0][b] + in.PHt[i][1] * Si[1][b];
    }
    for (int i = 0; i < n; ++i) mu_[i] += K[i][0] * v[0] + K[i][1] * v[1];
    mu_[2] = wrap(mu_[2]);
    for (int i = 0; i < n; ++i) {
      for (int j = i; j < n; ++j) {
        double s = 0.0;
        for (int a = 0; a < 2; ++a) {
          for (int b = 0; b < 2; ++b) s += K[i][a] * in.S[a][b] * K[j][b];
        }
        P_[i][j] -= s;
        P_[j][i] = P_[i][j];
      }
    }
  }

  void add(double range, double bearing, const double R[2]) {
    const double a = mu_[2] + bearing;
    const int li = size();
    mu_[li] = mu_[0] + range * std::cos(a);
    mu_[li + 1] = mu_[1] + range * std::sin(a);
    const double Gp[2][3] = {{1.0, 0.0, -range * std::sin(a)}, {0.0, 1.0, range * std::cos(a)}};
    const double Gz[2][2] = {{std::cos(a), -range * std::sin(a)}, {std::sin(a), range * std::cos(a)}};
    for (int i = 0; i < li; ++i) {
      for (int r = 0; r < 2; ++r) {
        double s = 0.0;
        for (int j = 0; j < 3; ++j) s += Gp[r][j] * P_[j][i];
        P_[li + r][i] = s;
        P_[i][li + r] = s;
      }
    }
    for (int r = 0; r < 2; ++r) {
      for (int c = 0; c < 2; ++c) {
        double s = 0.0;
        for (int j = 0; j < 3; ++j) {
          for (int k = 0; k < 3; ++k) s += Gp[r][j] * P_[j][k] * Gp[c][k];
        }
        s += Gz[r][0] * R[0] * Gz[c][0] + Gz[r][1] * R[1] * Gz[c][1];
        P_[li + r][li + c] = s;
      }
    }
    ++n_;
  }

  Noise q_;
  int n_ = 0;
  double mu_[kDim];
  double P_[kDim][kDim];
};

}  // namespace slam
