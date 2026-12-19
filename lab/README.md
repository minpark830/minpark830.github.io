# Engineering lab

[Interactive traces](https://minpark830.github.io/lab/) · [Workbook](WORKBOOK.md) · [Role and project research](ROLES.md)

Six AI-assisted engineering studies with inspectable source, recorded outputs and tests. The analog front end, RTL and mobile robot run as separate simulations. The classifier and local service share a real model. The risk study uses an independent public time series. The website replays these runs in the browser and never sends feature vectors to a hosted endpoint.

## Quick start

Run the commands from the repository root. Python 3.13, C++17, Icarus Verilog, ngspice and Yosys cover all six studies. Each project can run independently. Only training and the backtest need scientific Python packages. The inference service needs only Python 3.10 or newer and the included weights.

```sh
git clone https://github.com/minpark830/minpark830.github.io.git
cd minpark830.github.io
python3 -m venv lab/.venv
source lab/.venv/bin/activate
python -m pip install -r lab/requirements.txt
```

For the electronics exercises on Ubuntu, install the optional tools with `sudo apt-get install iverilog ngspice yosys g++`. On macOS install Icarus Verilog, ngspice and Yosys through a package manager or use the Linux commands in a VM. The command line tools provide a C++ compiler.

Run these checks with assertions enabled. The generators update the checked-in traces under [public/assets/lab](../public/assets/lab). Review the diff before keeping a changed result. Rebuilding the UI requires Node and the site dependencies described in the [main README](../README.md).

## 01 · Encoder input filter

[Open the trace](https://minpark830.github.io/lab/line/) · [netlist](encoder/line.cir) · [sweep](encoder/front_end.py)

```sh
python3 lab/encoder/front_end.py
python3 lab/encoder/front_end.py --spice
```

The first command needs only Python. The second compares every ngspice transient sample against the piecewise exponential solution and requires less than 1 mV absolute error. A 1 kΩ resistor and 1 nF capacitor pass all 16 R, C and threshold corners for the assumed glitch width and 2 µs deadline. Each plotted waveform uses nominal values. The tolerance sweep bounds both edges using a full rail-to-rail swing. This is a receiver model with assumed thresholds. The SPICE circuit simulates only the passive node.

## 02 · Quadrature decoder

[Open the trace](https://minpark830.github.io/lab/decode/) · [RTL](encoder/decoder.sv) · [reference model](encoder/verify.py) · [testbench](encoder/testbench.sv)

```sh
python3 lab/encoder/verify.py
yosys -p 'read_verilog -sv lab/encoder/decoder.sv; synth_ice40 -top decoder; stat'
```

The Python generator sends directed, randomized and rollover vectors to Icarus and checks the two outputs on each clock. The displayed position and fault traces come from the simulated RTL. A reset tick precedes each example. The full test covers all 16 ordered pairs, including repeats. The synthesis reference reported 51 SB_LUT4 and 27 flip-flops. Counts can vary across tool versions. The testbench clock is illustrative. This project contains neither a routed FPGA bitstream nor an ASIC sign-off run.

## 03 · Delayed camera fusion

[Open the trace](https://minpark830.github.io/lab/tracking/) · [C++ simulation](tracking/replay.cpp)

```sh
c++ -std=c++17 -Wall -Wextra -Werror -O2 lab/tracking/replay.cpp -o /tmp/tracking
/tmp/tracking
```

For each of 100 seeds, a robot moves for 12 seconds in one dimension. Wheel noise is 0.08 m/s RMS. Bias starts with standard deviation 0.12 m/s and evolves by random-walk increments of 0.002 m/s per tick. Camera noise is 0.04 m RMS. The estimator uses a wider initial bias prior of 0.20 m/s. Four camera delays share the same random trajectories. Results pool squared errors before taking the square root. The graph subsamples seed 1 at 20 Hz. The reference reprocesses every available measurement from the beginning and checks the bounded-history output.

## 04 · Sensor drift

[Open the trace](https://minpark830.github.io/lab/drift/) · [training](drift/train.py) · [inference](drift/predict.py)

```sh
python3 lab/drift/train.py
```

The script downloads the original archive from UCI and verifies its SHA-256. Alternatively, supply an existing archive as the first argument. Training overwrites [model.json](drift/model.json), so the version identifier may change with numerical libraries. The training set contains 3,633 records, the validation set 2,300 and the test set 7,977. All three recipes use class-weighted multinomial logistic regression, feature standardization trained only on the first five groups, and C selected from 0.001, 0.01, 0.1 and 1 by batch 6 balanced accuracy.

The raw recipe won validation. Its per-batch average recall drops from 80.8% on validation to 64.0% across later groups. The test log loss is an unweighted mean over the four groups, as is the reported test balanced accuracy. The confidence figures use example-level arithmetic means within each group. The standard-library scorer is checked against all six probabilities per held-out row. A test split covering one sensor array over time cannot establish generalization across devices.

Data credit — A. Vergara (2012), [Gas Sensor Array Drift Dataset](https://doi.org/10.24432/C5RP6W), UCI Machine Learning Repository. UCI lists [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and the original study requests research-only use. This is a research exercise. Changes include standardization, training and aggregate statistics. No archive of raw gas readings is included.

## 05 · Retry-safe model service

[Open the trace](https://minpark830.github.io/lab/service/) · [server](service/server.py) · [test client](service/replay.py)

```sh
python3 lab/service/replay.py
python3 lab/service/server.py
```

The test starts ephemeral loopback servers, sends real HTTP requests, checks restart behavior and cleans up its temporary databases. The second command leaves an interactive local server running on port 8765. From another terminal in the same directory, run this example twice.

```python
import json, urllib.request as http

root = "http://127.0.0.1:8765"
model = json.load(http.urlopen(root + "/metrics"))["model"]
payload = {"key": "demo-01", "model": model, "values": [1.0] * 128}
req = http.Request(root + "/predict", json.dumps(payload).encode(),
                   {"Content-Type": "application/json"})
with http.urlopen(req) as response:
    print(response.status, json.load(response))
print(json.load(http.urlopen(root + "/metrics")))
```

Use a fresh database for a fresh demonstration. The first request creates a record. An identical retry succeeds with status 200, changed values under the same key yield 409, a mismatched model yields 412 and malformed feature arrays yield 422. Numbers are hashed using their JSON representation, so 1 and 1.0 are distinct for replay. Keys span model versions. Use a new key when changing models.

The service is a single-host prototype for local study. It serializes writes, stores only a digest and response, and can repeat inference on retry. Its synthetic protocol examples say nothing about classification quality. The model version is a digest of the exact weights file. Keep the server on loopback.

## 06 · Currency volatility

[Open the trace](https://minpark830.github.io/lab/risk/) · [backtest](risk/backtest.py) · [data](risk/h10.csv)

```sh
python3 lab/risk/backtest.py
python3 lab/risk/backtest.py --fetch
```

The first command runs offline. The second compares a new download with the frozen panel and stops if any published observations have changed. Source — [Federal Reserve Board, H.10 historical rates for the EU euro](https://www.federalreserve.gov/releases/h10/hist/dat00_eu.htm), USD per euro. The derived CSV contains 6,518 dated numeric observations from 2000 through 2025 after filtering nonquotes. Market gaps are counted as one interval.

The 2000 warm-up initializes the expanding and rolling histories. The 2001–07 mean Gaussian quasi-likelihood selects a decay value from 0.80, 0.85, 0.90, 0.94, 0.97 and 0.99. Test losses are computed one observation ahead, using only earlier returns to update forecasts. Squared returns proxy variance. A perturbation test guards the forecast cutoff. The charts show four case years, with all 18 annual gaps available in the table. The block intervals resample the paired loss differences conditional on the selected rule. They do not estimate trading profitability or account for revisions.

## Verify the interface

```sh
npm ci
npm run check
npm run test:unit
npm run build
npm run test:dist
npx playwright install chromium
npx playwright test lab.spec.ts accessibility.spec.ts
```

The site tests include the numerical summaries, all six plot controls, role discovery, reset behavior, chart images and the accessible light and dark layouts. Model training requires the UCI archive and runs separately from the static site build.
