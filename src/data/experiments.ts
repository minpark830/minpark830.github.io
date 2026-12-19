import { readFileSync } from 'node:fs';
import type { Trace } from '../lib/trace';

export const experiments = [
  {
    id:'line', title:'Encoder input filter', domain:'Electrical engineering', tag:'Circuit simulation',
    question:'Can one capacitor block a 0.6 µs disturbance without hiding a real encoder pulse?',
    result:'Only the 1 nF design met both limits at all 16 corners.',
    summary:'Compare four capacitors against a noise pulse and two valid edges. The circuit has to reject interference and switch within 2 µs.',
    source:'encoder/front_end.py', second:'encoder/line.cir', command:'python3 lab/encoder/front_end.py --spice',
    control:'Capacitance', x:'Time (µs)', y:'Voltage (V)', labels:['RC node','Input','Logic out'],
    metrics:['Corners passed','Worst edge delay','Worst spike'], steps:[1,2],
    notes:[
      'At 1.6 µs the filtered node stays below the rising threshold. The first valid pulse crosses it about 0.93 µs after the 5 µs input edge.',
      'The small capacitor charges too quickly. The logic output goes high during the interference pulse, creating an extra transition.',
      'The spike disappears, but the rising edge arrives too late. Residual charge also delays the falling edge.',
      'The node barely has time to charge between reversals. The input no longer produces two clean pulses.'
    ],
    method:'A 3.3 V source drives a 1 kΩ series resistor and a shunt capacitor. A simulated Schmitt input switches high at 2 V and low at 1 V. Between edges the capacitor moves exponentially toward the new source level.',
    equation:'V(t) = Vₛ + (V₀ − Vₛ) exp(−t / RC)',
    test:'The trace uses nominal parts. The sweep pairs ±1% resistance and ±10% capacitance with independent ±0.15 V threshold offsets. Each combination must reject the spike and meet the delay limit in both directions from the opposite rail. The largest absolute difference from four ngspice transients was under 23 µV.',
    limit:'The threshold model is ideal. A physical validation would check driver impedance, cable capacitance, phase skew between A and B, and actual receiver thresholds on a scope.',
    challenge:'Why does increasing C eventually make the encoder less reliable?',
    answer:'More capacitance suppresses short spikes, but it also delays valid edges. A large enough RC prevents the node from crossing a threshold before the input reverses. Shorten the valid pulse in both the input deck and the analytic model to test this.',
    link:'/hardware/circuit-lab/', related:'Circuit design lab'
  },
  {
    id:'decode', title:'Quadrature decoder', domain:'FPGA & ASIC verification', tag:'RTL simulation',
    question:'What should a wheel counter do when both encoder bits change at once?',
    result:'The SystemVerilog decoder matched a Python reference for 156,230 clocks.',
    summary:'Follow a Gray-code counter through bounce, reversal and a lost edge. Inspect the one-cycle fault flag and the synthesized FPGA design.',
    source:'encoder/decoder.sv', second:'encoder/verify.py', command:'python3 lab/encoder/verify.py',
    control:'Input fault', x:'Clock cycle', y:'Counts / logic codes', labels:['Position','AB code','Fault bit'],
    metrics:['Final count','Fault pulses','Clocks checked'], steps:[0,1,2],
    notes:[
      'A short return to the previous symbol does not survive three samples. The counter finishes at 11 despite the bounce.',
      'At clock 44 the decoder accepts 01 after 10. Two paths could explain the jump. It raises a fault, holds position and resynchronizes to 01.',
      'The phase order reverses halfway through. The counter walks back to zero without raising a fault.'
    ],
    method:'A two-stage synchronizer samples each input. Three identical observations qualify an AB pair. The decoder moves one count for an adjacent symbol, holds on a repeat and flags opposite symbols. The chart encodes 00, 01, 10 and 11 as 0, 1, 2 and 3.',
    equation:'Forward ring   00 → 01 → 11 → 10 → 00',
    test:'Icarus Verilog checks the count and fault bit every cycle against an independent run-length model. Directed traces, randomized runs, synchronous resets and signed rollover exercise all 16 ordered symbol pairs. Yosys mapped the design to 51 four-input LUTs and 27 flip-flops for iCE40.',
    limit:'Synthesis gives a resource estimate. Timing closure, metastability, phase skew, ASIC physical design and board operation remain unverified. Start at rest in 00. The simulated faults enter at the digital pins.',
    challenge:'Why can a 00 to 11 transition never tell you the direction on its own?',
    answer:'Either 01 or 10 could have disappeared. Both routes end at 11 but imply opposite motion. Hold the count, report uncertainty and accept the new state so the next edge is meaningful. Try injecting three lost states in the Python generator.',
    link:'/lab/line/', related:'Analog input filter'
  },
  {
    id:'tracking', title:'Delayed camera fusion', domain:'Robotics', tag:'C++ simulation',
    question:'A robot gets a camera fix 300 ms late. Should it correct where it is, or where it was?',
    result:'With 300 ms of delay, replay cut simulated position RMSE from 33.32 cm to 2.55 cm.',
    summary:'Compare wheel odometry, a late camera update and a timestamp-aware Kalman filter over 100 simulated aisle runs.',
    source:'tracking/replay.cpp', second:'', command:'c++ -std=c++17 -O2 lab/tracking/replay.cpp -o /tmp/tracking && /tmp/tracking',
    control:'Camera delay', x:'Time (s)', y:'Position error (cm)', labels:['Replay','Late update','Wheels only'],
    metrics:['Replay RMSE','Late update RMSE','Wheels RMSE'], steps:[],
    notes:[
      'The camera sees an earlier position. Applying it now pushes the estimate behind the robot. Toggle Wheels only off for a closer look at both filters.',
      'With no delay the two filters coincide at every tick. This is a useful check on the replay logic.',
      'Ten wheel samples arrive during the delay. Reapplying them after the camera correction lets the estimator catch up.',
      'The filter must predict farther on wheels alone. Replay helps, but the uncertainty accumulated since the last camera capture remains.'
    ],
    method:'A robot moves along one aisle, then reverses. A 100 Hz wheel sensor reports speed plus a wandering bias. A 10 Hz camera measures position. The Kalman filter estimates position and bias together. Each time a fix arrives, it updates the state at capture time and integrates the wheel samples that followed.',
    equation:'xₖ₊₁ = xₖ + (vₖ − bₖ) Δt',
    test:'The chart shows seed 1 every 50 ms. RMSE pools all 120,000 instants per delay across 100 matched noise seeds. The bounded history matches a from-start reference every 25 ticks on the example run. With zero delay, both camera filters must agree at every tick.',
    limit:'This is a one-dimensional simulation with fixed latency, synchronized clocks and ordered messages. A real robot needs timestamp calibration, dropout handling and tests on logged trajectories.',
    challenge:'How many velocity readings arrive during a 300 ms delay?',
    answer:'Thirty at 100 Hz. Just before the next camera fix, the buffer holds up to 39 samples because fixes arrive ten ticks apart. Try doubling the camera interval and adjust the buffer bound and reference test together.',
    link:'/projects/ekf-slam/', related:'EKF-SLAM rover'
  },
  {
    id:'drift', title:'Sensor drift study', domain:'ML research', tag:'Historical data',
    question:'Does normalizing a sensor reading help a classifier hold up months later?',
    result:'Raw features with standardization averaged 64.0% balanced accuracy across four later batches.',
    summary:'Three feature transforms face the same chronological test. On the final batch the selected classifier was 76% confident and 56% correct.',
    source:'drift/train.py', second:'drift/predict.py', command:'python3 lab/drift/train.py',
    control:'Feature transform', x:'Test batch', y:'Score (%)', labels:['Balanced accuracy','Accuracy','Confidence'],
    metrics:['Validation score','Test mean · balanced','Test log loss'], steps:[],
    notes:[
      'Standardizing each feature won on validation. In the last batch, accuracy falls while confidence rises. Inspect class recall below to see which labels account for the gap.',
      'A signed log compresses extreme magnitudes before standardization. It loses to the raw baseline on every test batch in this experiment.',
      'Dividing each vector by its length removes overall magnitude. Validation looks close to Raw, yet confidence overshoots accuracy by more than 50 points on batch 8.'
    ],
    method:'The hypothesis was that removing amplitude would reduce drift. A class-weighted logistic classifier learns six gas labels from 128 features. Raw, signed log and unit-length inputs each get their own standardizer fit on batches 1–5. Batch 6 selects regularization from four values and the winning recipe. No model sees batches 7–10 during fitting or selection.',
    equation:'Balanced accuracy = mean recall across six classes',
    test:'The 7,977 test rows span groups of very different sizes. Each batch gets equal weight in the summary. Confidence averages the top predicted probability. Log loss penalizes confident mistakes. The exported scorer matches scikit-learn on every test probability to within 10⁻¹⁰.',
    limit:'The four groups share a sensor platform and are unequal in duration. The result describes one temporal split. To distinguish aging from changes in the concentration mix, repeat with concentration labels and independent devices.',
    challenge:'Why can accuracy look worse than balanced accuracy in batch 8?',
    answer:'Accuracy gives every sample the same weight. A common class with low recall dominates that score. Balanced accuracy gives each class equal weight. Inspect the recall breakdown, then recompute the test summary weighted by batch size.',
    link:'/lab/service/', related:'Inference service'
  },
  {
    id:'service', title:'Retry-safe inference API', domain:'Software & ML engineering', tag:'Local HTTP test',
    question:'When a prediction succeeds but its response is lost, what happens on retry?',
    result:'48 concurrent submissions with one key produced one write and 47 matching replays.',
    summary:'Run a versioned Python model behind HTTP and SQLite. Replay retries, bad inputs and server restarts without double-counting predictions.',
    source:'service/server.py', second:'service/replay.py', command:'python3 lab/service/replay.py',
    control:'Request sequence', x:'Request number', y:'Cumulative requests', labels:['Created','Replayed','Rejected'],
    metrics:['Stored predictions','Replays','Rejected'], steps:[0,1,2],
    notes:[
      'HTTP 201 records a new key. Repeating the same key and payload returns the stored answer with HTTP 200. The server closes and reopens after request 12.',
      'Each group contains a new write, a conflicting reuse of its key (409), a stale model (412) and a short feature vector (422). Only one prediction is stored.',
      'Every request has a distinct key. All 24 are persisted, including those sent after the restart. Replays and rejections stay at zero.'
    ],
    method:'The service loads the sensor classifier as JSON. A digest identifies the model version and another identifies the input. A SQLite transaction protects the key lookup and insert. The metrics endpoint reports unique predictions, replay counts and mean confidence without storing the feature vectors.',
    equation:'Requests = created + replayed + rejected',
    test:'The plot replays recorded responses from 24 local HTTP requests with synthetic inputs. A separate six-worker test sends 48 copies of one payload, checks every response, then reopens the database and retries. It also exercises malformed JSON, size limits, schema errors and key conflicts.',
    limit:'GitHub Pages serves this replay. The API runs locally on loopback. Scoring happens before the transaction, so duplicates may repeat computation. Persistence is single-host and has no distributed failover, access control or retention policy.',
    challenge:'Why is a unique key insufficient if the payload changes?',
    answer:'A client could receive a valid answer for the wrong vector. Bind the key to a digest of the version and input, then reject conflicting reuse. Change one feature and predict the status code before running the test.',
    link:'/lab/drift/', related:'Model training and drift'
  },
  {
    id:'risk', title:'EUR/USD volatility forecast', domain:'Quantitative research', tag:'Historical backtest',
    question:'Does fading old returns gradually beat dropping them after 21 observations?',
    result:'Exponential weighting beat a rolling window in 16 of 18 test years. It lost in 2020 and 2022.',
    summary:'Compare three one-step variance forecasts across 4,505 unseen observations. Resample blocks of paired errors to assess uncertainty.',
    source:'risk/backtest.py', second:'risk/h10.csv', command:'python3 lab/risk/backtest.py',
    control:'Year in focus', x:'Forecast date', y:'Annualized volatility (%)', labels:['Exponential','21 observations','Expanding'],
    metrics:['Forecasts in year','Mean loss gap','Exponential peak'], steps:[],
    notes:[
      'The 21-observation window reacted more strongly to the volatility spike. It won this year. A positive loss gap favors the rolling baseline.',
      'Both estimates surged late in 2008. The exponential model won by a narrow margin, despite a lower peak forecast.',
      'The expanding baseline barely moves as volatility changes. The rolling window again beat exponential decay this year.',
      'A large observation leaves the rolling window all at once. Exponential weighting unwinds gradually and won this year.'
    ],
    method:'Each forecast uses log returns through the previous observation. An exponential average of squared returns competes against rolling and expanding means. The first year initializes the estimates. The lowest mean loss in 2001–07 selected λ = 0.97 from six candidates. The rule stays fixed through 2025.',
    equation:'vₜ = λ vₜ₋₁ + (1 − λ) r²ₜ₋₁',
    test:'The paired loss is exponential minus rolling, using log(v) + r²/v. Lower is better. The 2008–25 mean gap was −0.03568. A 95% interval from 2,000 paired circular block resamples of length 21 was [−0.05930, −0.01487]. The interval also stayed below zero for lengths 5 and 63.',
    limit:'The chart shows 100 × √(252v). Nonquotes are skipped. This is a retrospective comparison on a single revised series. It assumes zero mean returns and ignores publication delays. It estimates risk and makes no claim about tradeable returns.',
    challenge:'Would the forecast change if tomorrow’s return doubled?',
    answer:'Today’s forecast must stay fixed. The test changes every return starting at a cutoff and checks that predictions through that cutoff are identical. Try shifting the rolling window forward one row and see which test fails.',
    link:'/ml/demand-forecast/', related:'Demand forecast backtest'
  }
];

export type Experiment = (typeof experiments)[number];
export function readTraces(id:string): Trace[] {
  return JSON.parse(readFileSync('public/assets/lab/'+id+'.json','utf8'));
}
