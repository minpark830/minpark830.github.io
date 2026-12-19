// LQR for a self-balancing robot. design() turns the continuous-time model
// into the gains, once, offline or at startup: it discretizes the model with
// a zero-order hold and iterates the discrete Riccati equation, in double.
// Controller::update() is the 200 Hz control law, u = -K x with the torque
// limit, in float. No heap, no exceptions.
//
// State: x (m), x' (m/s), tilt (rad, positive leaning forward), tilt' (rad/s).
#pragma once

#include <cmath>

namespace lqr {

constexpr int N = 4;

struct Model {
  double A[N][N];  // continuous time
  double B[N];
};

struct Design {
  double K[N];
  int iterations;
  bool converged;
};

namespace detail {

// exp([[A, B], [0, 0]] T) by scaling and squaring a Taylor series
inline void discretize(const Model& m, double T, double Ad[N][N], double Bd[N]) {
  constexpr int M = N + 1;
  double Z[M][M] = {};
  for (int i = 0; i < N; ++i) {
    for (int j = 0; j < N; ++j) Z[i][j] = m.A[i][j] * T;
    Z[i][N] = m.B[i] * T;
  }
  double norm = 0.0;
  for (int i = 0; i < M; ++i) {
    double row = 0.0;
    for (int j = 0; j < M; ++j) row += std::fabs(Z[i][j]);
    norm = std::fmax(norm, row);
  }
  int k = 0;
  while (norm / std::ldexp(1.0, k) > 0.5) ++k;
  double S[M][M], E[M][M], term[M][M], tmp[M][M];
  for (int i = 0; i < M; ++i) {
    for (int j = 0; j < M; ++j) {
      S[i][j] = Z[i][j] / std::ldexp(1.0, k);
      E[i][j] = term[i][j] = (i == j) ? 1.0 : 0.0;
    }
  }
  for (int n = 1; n <= 12; ++n) {
    for (int i = 0; i < M; ++i) {
      for (int j = 0; j < M; ++j) {
        double s = 0.0;
        for (int q = 0; q < M; ++q) s += term[i][q] * S[q][j];
        tmp[i][j] = s / n;
      }
    }
    for (int i = 0; i < M; ++i) {
      for (int j = 0; j < M; ++j) {
        term[i][j] = tmp[i][j];
        E[i][j] += term[i][j];
      }
    }
  }
  for (int r = 0; r < k; ++r) {
    for (int i = 0; i < M; ++i) {
      for (int j = 0; j < M; ++j) {
        double s = 0.0;
        for (int q = 0; q < M; ++q) s += E[i][q] * E[q][j];
        tmp[i][j] = s;
      }
    }
    for (int i = 0; i < M; ++i) {
      for (int j = 0; j < M; ++j) E[i][j] = tmp[i][j];
    }
  }
  for (int i = 0; i < N; ++i) {
    for (int j = 0; j < N; ++j) Ad[i][j] = E[i][j];
    Bd[i] = E[i][N];
  }
}

}  // namespace detail

// Gains for u = -K x that minimize the sum of x'Qx + R u^2, with diagonal Q.
inline Design design(const Model& m, double T, const double Q[N], double R) {
  double A[N][N], B[N];
  detail::discretize(m, T, A, B);
  double P[N][N] = {};
  for (int i = 0; i < N; ++i) P[i][i] = Q[i];
  Design d{};
  for (d.iterations = 0; d.iterations < 20000; ++d.iterations) {
    double PB[N], PA[N][N];
    for (int i = 0; i < N; ++i) {
      PB[i] = 0.0;
      for (int k = 0; k < N; ++k) PB[i] += P[i][k] * B[k];
      for (int j = 0; j < N; ++j) {
        PA[i][j] = 0.0;
        for (int k = 0; k < N; ++k) PA[i][j] += P[i][k] * A[k][j];
      }
    }
    double BtPB = 0.0;
    for (int i = 0; i < N; ++i) BtPB += B[i] * PB[i];
    double AtPB[N];
    for (int j = 0; j < N; ++j) {
      double s = 0.0;  // (B'PA)_j, then K
      AtPB[j] = 0.0;
      for (int k = 0; k < N; ++k) {
        s += PB[k] * A[k][j];
        AtPB[j] += A[k][j] * PB[k];
      }
      d.K[j] = s / (R + BtPB);
    }
    double next[N][N];
    double change = 0.0;
    for (int i = 0; i < N; ++i) {
      for (int j = 0; j < N; ++j) {
        double s = 0.0;
        for (int k = 0; k < N; ++k) s += A[k][i] * PA[k][j];
        next[i][j] = s - AtPB[i] * d.K[j] + (i == j ? Q[i] : 0.0);
      }
    }
    for (int i = 0; i < N; ++i) {
      for (int j = 0; j < N; ++j) {
        const double v = 0.5 * (next[i][j] + next[j][i]);  // keep P symmetric
        change = std::fmax(change, std::fabs(v - P[i][j]) / std::fmax(1.0, std::fabs(v)));
        P[i][j] = v;
      }
    }
    if (change < 1e-13) {
      d.converged = true;
      break;
    }
  }
  return d;
}

class Controller {
 public:
  Controller(const double K[N], float torque_limit) : limit_(torque_limit) {
    for (int i = 0; i < N; ++i) k_[i] = static_cast<float>(K[i]);
  }
  // motor torque, N m, for the measured state
  float update(const float x[N]) const {
    float u = 0.0f;
    for (int i = 0; i < N; ++i) u -= k_[i] * x[i];
    return u > limit_ ? limit_ : (u < -limit_ ? -limit_ : u);
  }

 private:
  float k_[N];
  float limit_;
};

}  // namespace lqr
