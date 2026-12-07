"""Solve the 4-bit ladder across all codes and all 0.1% resistor corners."""
import csv
from itertools import product
from pathlib import Path

import numpy as np

V_HIGH = 3.3
LSB = V_HIGH / 16
TOLERANCE = 0.001
NOMINAL = np.array([10_000.0] * 3 + [20_000.0] * 5)


def output(code, resistances=NOMINAL, load_ohms=np.inf):
    conductance = np.zeros((4, 4))
    injections = np.zeros(4)
    for node, resistance in enumerate(resistances[:3]):
        g = 1 / resistance
        conductance[node:node + 2, node:node + 2] += g * np.array([[1, -1], [-1, 1]])
    for node, resistance in enumerate(resistances[3:7]):
        g = 1 / resistance
        conductance[node, node] += g
        injections[node] = ((code >> node) & 1) * V_HIGH * g
    conductance[0, 0] += 1 / resistances[7]
    conductance[-1, -1] += 1 / load_ohms
    return np.linalg.solve(conductance, injections)[-1]


def analyze():
    codes = list(range(16))
    ideal = np.array([n * LSB for n in codes])
    nominal = np.array([output(n) for n in codes])
    loaded = [output(n, load_ohms=100_000) for n in codes]
    cases = np.array([
        [output(n, NOMINAL * np.array(corner)) for n in codes]
        for corner in product((1 - TOLERANCE, 1 + TOLERANCE), repeat=8)
    ])
    np.testing.assert_allclose(nominal, ideal, atol=1e-12, rtol=0)
    np.testing.assert_allclose(loaded, ideal * (100_000 / 110_000), atol=1e-12, rtol=0)
    steps = np.diff(cases, axis=1)
    assert np.all(steps > 0)
    path = Path(__file__).with_name('transfer.csv')
    with path.open('w', newline='') as stream:
        writer = csv.writer(stream, lineterminator='\n')
        writer.writerow(('Code', 'Bits B3-B0', 'Nominal V', '100k load V', 'Corner minimum V', 'Corner maximum V'))
        for n in codes:
            writer.writerow([n, f'{n:04b}', *(f'{v:.6f}' for v in
                             (nominal[n], loaded[n], cases[:, n].min(), cases[:, n].max()))])
    print(f'{len(cases)} resistor corners: maximum absolute error {1000*np.max(np.abs(cases-ideal)):.3f} mV')
    print(f'Smallest adjacent step across corners: {1000*steps.min():.3f} mV')


if __name__ == '__main__':
    analyze()
