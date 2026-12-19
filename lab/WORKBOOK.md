# Learn the engineering lab by rebuilding it

[Open the experiments](https://minpark830.github.io/lab/) · [Run commands](README.md) · [Role research](ROLES.md)

Each session has four goals. Predict a result by hand, reproduce it, break one assumption and explain the failure without reading the code. Commit your change and a short result note on a separate branch. Keep the original experiment available for comparison.

Aim for a five-minute review. Draw the system from memory. State what is measured and what is assumed. Identify the baseline. Show a test that would fail if your reasoning were wrong. Then describe one improvement that you implemented yourself.

## 1 · From a pulse to a logic level

**Start here.** Open the [input filter](https://minpark830.github.io/lab/line/) at 1 nF. A 3.3 V glitch begins at 1 µs and ends at 1.6 µs. Predict the peak voltage and whether it crosses the 2 V rising threshold.

A resistor limits current to (Vₛ − V)/R. A capacitor takes current C dV/dt. Setting the two equal shows that the remaining voltage difference decreases at a rate proportional to itself. After one time constant RC, the remaining fraction is exp(−1), about 37%. From zero, the capacitor reaches about 63% of the final value.

For a 1 kΩ resistor and a 1 nF capacitor, RC equals 1 µs. At the end of a 0.6 µs pulse the capacitor reaches 3.3 × (1 − exp(−0.6)) ≈ 1.49 V. It never trips the 2 V threshold. The 0.33 nF capacitor reaches about 2.76 V, so the same glitch looks like a valid edge.

**Rebuild.** Implement [voltage](encoder/front_end.py) from the differential equation without copying the function. Draw the high and low threshold crossings for the first valid pulse. Use the initial voltage left by the preceding pulse.

**Change.** Add 1.5 nF to the sweep. Calculate the slowest falling edge using 1.01 kΩ, +10% capacitance and the 0.85 V low threshold. Predict which corners fail, update the test to check the new case individually, then compare with ngspice. Explain why checking only nominal rise time could approve a bad design.

**Evidence.** Save a corner table showing peak glitch voltage, worst edge delay and pass count. When equipment is available, measure a real input and annotate the difference from this ideal receiver.

## 2 · From transitions to verified logic

Read [decoder.sv](encoder/decoder.sv) and draw the four Gray states in a circle. A legal edge flips one bit. A pair of opposite states has two possible paths, so direction is ambiguous. The decoder flags that uncertainty and stores the observed state for the next decision.

**Predict.** Count the transitions in 00, 01, 11, 00, 10, 00, assuming each symbol is stable. The 11 to 00 jump is illegal. The final two legal moves cancel. Expect count 2 and a single fault.

**Rebuild.** Derive the 16-entry table before looking at the RTL. Implement the independent reference using phase indices and modulo four. Trace the two synchronizer registers and the three-sample rule with nonblocking assignments. Mark the exact clock at which a stable input first affects the output.

**Change.** In a scratch branch reverse one legal transition. Run [verify.py](encoder/verify.py), record the first failing cycle and restore the correct mapping. Add a directed case where reset interrupts qualification. Inspect count rollover and consider whether downstream code wants modular arithmetic or a saturating count.

**Evidence.** Produce a failing counterexample and a passing regression. Explain why every ordered pair being exercised does not prove timing closure or metastability reliability. A useful extension is a property that an illegal transition leaves position unchanged, plus a cover property for signed rollover.

## 3 · Estimation with late measurements

Start with the [camera replay](https://minpark830.github.io/lab/tracking/) at zero delay. Hide Wheels only and compare the other two curves. Increase the delay to 300 ms.

The state contains position x and velocity bias b. Over one tick, x advances by Δt times measured speed minus bias. The first row of the state Jacobian is [1, −Δt] and the second is [0, 1]. Bias uncertainty couples into position uncertainty through the off-diagonal term. A position fix can therefore update both estimates.

**Predict.** At a constant 1.2 m/s, the robot travels 0.36 m in 300 ms. Treating a captured position as current introduces a lag of that order. During a reversal, the sign can change.

**Rebuild.** Derive the three scalar covariance updates from FPFᵀ + Q. Then derive the gain from PHᵀ/(HPHᵀ + R) with H = [1, 0]. Match each expression to [Filter](tracking/replay.cpp). Explain why the delayed estimator stores wheel readings after its anchor.

**Change.** Replace the fixed capture count in the history loop with an explicit timestamp. Drop every fifth camera message. Update the from-start reference and buffer bound. Use identical noise sequences for both policies. If a sample is older than the history, choose and test a policy.

**Evidence.** Report median, 95th percentile and pooled RMSE by delay, with units. Distinguish error at one instant from the summary across runs. Explain what changes if a clock drifts or arrivals reorder.

## 4 · Ask a question the data can disprove

Start with [sensor drift](https://minpark830.github.io/lab/drift/). If aging mostly scales every sensor equally, dividing by vector magnitude might help. If absolute amplitude separates gases, it may hurt. Write a prediction before looking at the withheld results of a new experiment.

**Rebuild.** Write the preprocessing and split logic from memory. Show exactly which rows determine the scaler, regularization value and test metrics. Calculate recall for each class, then average the six values. Compare this with the fraction of all rows correct. Explain why an overrepresented class affects those metrics differently.

**Investigate.** Batch 10 contains 600 readings per class. With 0.83% acetaldehyde recall, only about five correct examples remain. Compute its confusion row using [train.py](drift/train.py). Identify the dominant wrong label. Do not infer the physical cause without more evidence.

**Change.** Compare the 32 steady-state features with the 96 transient features. Use the documented eight-feature blocks for each of 16 sensors. Keep the training and tuning rules identical and update the serving feature selector if the new model is exported. The original test batches are now familiar, so call this exploratory. Reserve independent data for a confirmatory result.

**Evidence.** Write a one-page report with the hypothesis, split, metric, ablation, failure cases and a follow-up that could distinguish the explanations. Explain why an average confidence gap alone cannot establish full calibration.

## 5 · Serve one result under repeated delivery

Run [the service test](service/replay.py) and then the local example in the [README](README.md). Draw the path from input validation through inference, transaction commit and response delivery. Stop the drawing immediately after commit and imagine a dropped connection.

**Predict.** A fresh key creates one record. Retrying the same payload returns the committed answer. Reusing the key for another vector is a conflict. Explain why an in-memory dictionary would lose that behavior after a restart.

**Rebuild.** Design the SQL schema and the two-request race before reading [server.py](service/server.py). Locate the transaction boundary. Explain what is serialized, what can happen twice and why a replay is excluded from the confidence average.

**Change.** Add a bounded load test with multiple keys and workers. Measure median and p95 latency with a monotonic clock. Separate cold starts, warm requests and replay traffic. Add a fault after commit but before response and verify that the next request sees the stored result. Keep experiments on loopback.

**Evidence.** Save the failing and passing tests, SQL invariant and benchmark environment. Sketch a migration to multiple hosts. Cover atomic key acquisition, TTL, model rollback, overload and private data retention. Describe what you actually implemented separately from the design.

## 6 · Backtest without seeing tomorrow

Open the [forecast comparison](https://minpark830.github.io/lab/risk/). A 21-observation mean removes an old shock in one step. An exponential average reduces its contribution by a constant fraction every day. The forecast is computed before observing the target return.

**Predict.** For λ = 0.97, the weight left after k observations is 0.97ᵏ. Solve 0.97ᵏ = 0.5 for a half-life of about 22.8 observations. A 2% absolute return contributes 0.03 × 0.02² = 0.000012 to the next variance forecast.

**Rebuild.** Derive the Gaussian negative log likelihood up to constants and a positive factor. Explain why log(v) penalizes inflated forecasts and r²/v penalizes underestimating large moves. Implement the rolling baseline with explicit slices and compare it to [the prefix sums](risk/backtest.py).

**Change.** Deliberately include the current return in a scratch version of the forecast and watch the cutoff test fail. Restore the alignment. Compare block lengths of 5, 21 and 63 and explain why the two competing losses must be sampled on identical dates.

**Evidence.** Present the loss gap, interval, two losing years and publication-delay caveat. Explain why lower forecast loss does not prove a profitable strategy. Before testing a new currency, freeze the protocol and selection rule.

## Final review

Prepare a short demo of your own extension with a commit hash and reproduction command. Then close the repository and explain these points in order.

1. What was the decision, and what would count as a failure?
2. What did the simpler baseline do?
3. Which design choice changed the result? What did it cost?
4. Which test caught an actual mistake?
5. What remains unknown? Which part did you personally change and verify?

Return to a lesson if you cannot derive its key equation, explain an edge case and implement a small change without an answer key.
