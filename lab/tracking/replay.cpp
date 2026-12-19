// Delayed observations on one aisle, in SI units. Build with C++17.
#include <array>
#include <cassert>
#include <cmath>
#include <cstdint>
#include <deque>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <random>
#include <vector>

constexpr int ticks = 1200;
constexpr double dt=.01, wheel_sd=.08, drift_sd=.002, camera_sd=.04;

struct Filter {
    double x=0, bias=0;
    double xx=0, xb=0, bb=.04;

    void predict(double wheel) {
        x += dt*(wheel-bias);
        xx += -2*dt*xb + dt*dt*(bb+wheel_sd*wheel_sd);
        xb -= dt*bb;
        bb += drift_sd*drift_sd;
    }
    void correct(double fix) {
        const double delta=fix-x, innovation=xx+camera_sd*camera_sd;
        const double kx=xx/innovation, kb=xb/innovation;
        x += kx*delta;
        bias += kb*delta;
        bb -= kb*xb;
        xb *= 1-kx;
        xx *= 1-kx;
        assert(xx>=0 && bb>=0 && xx*bb >= xb*xb-1e-14);
    }
};

// Captures arrive in timestamp order with a fixed delay. Retain only the
// unobserved suffix. The anchor is the state at the latest capture received.
struct LagFilter {
    Filter anchor;
    std::deque<double> pending;
    double step(double wheel, int capture, double measurement) {
        pending.push_back(wheel);
        if (capture > 0) {
            for (int k=0; k<10; ++k) {
                assert(!pending.empty());
                anchor.predict(pending.front());
                pending.pop_front();
            }
            anchor.correct(measurement);
        }
        Filter estimate=anchor;
        for (double u:pending) estimate.predict(u);
        return estimate.x;
    }
};

// mt19937 and explicit Box-Muller keep the trace portable between C++ libraries.
struct Noise {
    std::mt19937 rng;
    double sample() {
        const double a=(rng()+.5)/4294967296.0, b=(rng()+.5)/4294967296.0;
        return std::sqrt(-2*std::log(a))*std::cos(6.283185307179586*b);
    }
};

using Traces=std::array<std::vector<double>,3>;
using Errors=std::array<double,3>;

void trial(int delay, unsigned seed, Errors& sum, Traces& out) {
    Noise noise{std::mt19937(seed)};
    Filter naive;
    LagFilter lag;
    double truth=0, dead=0, bias=.12*noise.sample();
    std::vector<double> fixes(ticks+1), wheels(ticks+1);
    for (int t=1; t<=ticks; ++t) {
        double v=1.35*std::sin(.62*dt*t)+.35*std::sin(2*dt*t);
        truth+=dt*v;
        wheels[t]=v+bias+wheel_sd*noise.sample();
        bias+=drift_sd*noise.sample();
        dead+=dt*wheels[t];
        if (t%10==0) fixes[t]=truth+camera_sd*noise.sample();
        const int capture=(t>delay && (t-delay)%10==0) ? t-delay : 0;
        naive.predict(wheels[t]);
        if (capture) naive.correct(fixes[capture]);
        const double replay=lag.step(wheels[t],capture,fixes[capture]);
        assert(lag.pending.size() < static_cast<unsigned>(delay+10));
        if (delay==0) assert(std::abs(replay-naive.x)<1e-10);
        // Reference starts at t=0, withholding every unavailable fix.
        if (seed==1 && t%25==0) {
            Filter reference;
            for (int j=1;j<=t;++j) {
                reference.predict(wheels[j]);
                if (j%10==0 && j+delay<=t) reference.correct(fixes[j]);
            }
            assert(std::abs(replay-reference.x)<1e-10);
        }
        const Errors err={replay-truth,naive.x-truth,dead-truth};
        for (size_t i=0;i<3;++i) {
            sum[i]+=err[i]*err[i];
            if (seed==1 && t%5==0) out[i].push_back(100*err[i]);
        }
    }
}

void write(std::ostream& f, const std::vector<double>& v) {
    f<<"[";
    for (size_t i=0;i<v.size();++i) f<<(i?",":"")<<v[i];
    f<<"]";
}

int main() {
    std::ofstream f("public/assets/lab/tracking.json");
    f<<std::fixed<<std::setprecision(3)<<"[";
    bool first=true;
    for(int delay:{30,0,10,60}) {
        Traces paths;
        Errors sum{};
        for (unsigned seed=1;seed<=100;++seed) trial(delay,seed,sum,paths);
        std::vector<double> time;
        for(int i=5;i<=ticks;i+=5) time.push_back(i*dt);
        f<<(first?"":",")<<"{\"name\":\""<<delay*10<<" ms\",\"focus\":54,\"x\":";
        first=false;
        write(f,time);
        f<<",\"y\":[";
        for (size_t i=0;i<3;++i) {
            if (i) f<<",";
            write(f,paths[i]);
        }
        f<<"],\"stats\":["<<std::setprecision(2);
        std::cout<<delay*10<<" ms";
        for(size_t i=0;i<3;++i) {
            double rms=100*std::sqrt(sum[i]/(100*ticks));
            f<<(i?",":"")<<"\""<<rms<<" cm\"";
            std::cout<<" "<<rms;
        }
        std::cout<<"\n";
        f<<"]}"<<std::setprecision(3);
    }
    f<<"]\n";
    return f ? 0 : 1;
}
