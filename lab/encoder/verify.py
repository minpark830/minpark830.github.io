"""Generate randomized vectors, check Icarus against an independent Gray ring,
and export the first three directed traces. No third-party Python dependencies."""
from itertools import groupby
from pathlib import Path
from random import Random
import json
import subprocess
import tempfile

RING = [0, 1, 3, 2]
ROOT = Path(__file__).resolve().parent


def stimulus():
    forward = [i for phase in RING*3 for i in [phase]*8]
    for name in ["Contact bounce", "Lost edge", "Reverse"]:
        data = forward.copy()
        if name == "Contact bounce":
            for i in range(8, 89, 8):
                data[i+1:i+3] = [data[i-1]]*2
        elif name == "Lost edge":
            data[32:40] = [data[31]]*8
        else:
            data[48:] = data[:48][::-1]
        yield name, data + [data[-1]]*8


def oracle(stream):
    # At the input, only the third sample of a run can accept a symbol.
    # It becomes observable two more clocks later. A reset flushes pending work.
    old = count = 0
    queue = [(0, 0), (0, 0)]
    for (rst, symbol), run in groupby(stream):
        for i, sample in enumerate(run):
            error = 0
            if rst:
                old = count = 0
                queue = [(0, 0), (0, 0)]
            elif i == 2:
                phase = RING.index(symbol)
                step = (phase - old) % 4
                error = int(step == 2)
                count = (count + (0, 1, 0, -1)[step] + 32768) % 65536 - 32768
                old = phase
            queue.append((count, error))
            yield (*sample, *queue.pop(0))


def vectors():
    for _, trace in stimulus():
        yield 1, 0
        for v in trace:
            yield 0, v
    rand = Random(830)
    for _ in range(5000):
        state = rand.randrange(4)
        for _ in range(rand.randrange(1, 10)):
            yield int(rand.randrange(250) == 0), state
    yield 1, 0
    for i in range(32780):
        for _ in range(4):
            yield 0, RING[i % 4]


def verify():
    samples = list(oracle(vectors()))
    assert any(p == -32768 for _, _, p, _ in samples)
    # Exercise every stable transition, including the four illegal pairs.
    covered = set()
    for (rst, symbol), run in groupby((r, s) for r, s, _, _ in samples):
        if rst:
            old = 0
        elif len(list(run)) >= 3:
            covered.add((old, symbol))
            old = symbol
    assert len(covered) == 16
    with tempfile.TemporaryDirectory() as tmp:
        Path(tmp, "vectors.txt").write_text("".join("%d %d %d %d\n" % v for v in samples))
        subprocess.run(["iverilog", "-g2012", "-o", "test", ROOT/"decoder.sv",
                        ROOT/"testbench.sv"], cwd=tmp, check=True)
        result = subprocess.check_output(["vvp", "test"], cwd=tmp, text=True)
        rows = [list(map(int, s.split())) for s in result.splitlines()[:315]]
    print(len(samples), "cycles passed,", len(covered), "transitions")
    cases = []
    for i, (name, trace) in enumerate(stimulus()):
        pos, flags = zip(*rows[i*105+1:(i+1)*105])
        cases.append(dict(name=name, x=list(range(len(pos))), y=[pos, trace, flags],
                          focus=[29,44,74][i], stats=[str(pos[-1]),str(sum(flags)),str(len(samples))]))
    print([c["stats"] for c in cases])
    Path("public/assets/lab/decode.json").write_text(json.dumps(cases,separators=(",",":"))+"\n")


if __name__ == "__main__":
    verify()
