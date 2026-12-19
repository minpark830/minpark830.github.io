"""Encoder line conditioning. Times are in microseconds, R in kΩ, C in nF."""
from itertools import product
from math import exp, log
from pathlib import Path
import json
import subprocess
import tempfile

# Both pulses and the interference pulse are present in the SPICE deck.
EDGES = [(1, 3.3), (1.6, 0), (5, 3.3), (10, 0), (15, 3.3), (20, 0)]
CAPS = [1, 0.33, 4.7, 10]


def voltage(t, tau):
    value = source = last = 0
    for time, level in EDGES:
        if t < time:
            break
        value = source + (value - source) * exp(-(time - last) / tau)
        source, last = level, time
    return source, source + (value - source) * exp(-(t - last) / tau)


def corners(cap):
    for r, c, high, low in product([.99, 1.01], [.9, 1.1], [1.85, 2.15], [.85, 1.15]):
        tau = r * c * cap
        spike = voltage(1.6, tau)[1]
        # Worst case starts on the opposite rail for each true edge.
        rise = tau * log(3.3 / (3.3 - high))
        fall = tau * log(3.3 / low)
        yield spike, max(rise, fall), spike < high and max(rise, fall) <= 2


def check_spice():
    deck = Path(__file__).with_name("line.cir").read_text()
    with tempfile.TemporaryDirectory() as tmp:
        for cap in CAPS:
            net = Path(tmp) / "line.cir"
            net.write_text(deck.replace("1n  ; sweep", f"{cap}n  ; sweep"))
            subprocess.run(["ngspice", "-b", str(net)], cwd=tmp, check=True,
                           stdout=subprocess.DEVNULL)
            error = max(abs(voltage(float(t)*1e6, cap)[1] - float(v))
                        for t, v in (row.split() for row in (Path(tmp)/"out.dat").read_text().splitlines()))
            print(cap, "nF maximum difference (V)", error)
            assert error < .001


def report():
    cases = []
    for cap in CAPS:
        sweep = list(corners(cap))
        count = sum(ok for _, _, ok in sweep)
        worst = max(delay for _, delay, _ in sweep)
        x = [i/20 for i in range(481)]
        traces = [[], [], []]
        output = 0
        for t in x:
            raw, level = voltage(t, cap)
            if level >= 2:
                output = 3.3
            if level <= 1:
                output = 0
            for trace, v in zip(traces, (level, raw, output)):
                trace.append(round(v, 4))
        cases.append(dict(name=f"{cap} nF", x=x, y=traces, focus=32,
                          stats=[f"{count}/16", f"{worst:.2f} µs",
                                 f"{max(s[0] for s in sweep):.2f} V"]))
    assert cases[0]["stats"][0] == "16/16"
    assert all(c["stats"][0] == "0/16" for c in cases[1:])
    return cases


if __name__ == "__main__":
    import sys
    if "--spice" in sys.argv:
        check_spice()
    cases = report()
    print([c["stats"] for c in cases])
    Path("public/assets/lab/line.json").write_text(json.dumps(cases, separators=(",", ":"))+"\n")
