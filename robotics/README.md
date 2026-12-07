# Warehouse robotics lab

Two reproducible simulation studies. [Open the route and localization replays](https://minpark830.github.io/robotics/warehouse/).

## Reproduce

Use Node.js 22.23.4 or later.

```sh
node robotics/export.ts > warehouse-results.json
npm ci
npm run test:unit
```

The export contains the scenario labels, seeds, aggregate metrics, route coordinates, expanded cells, and one localization trace per scenario sampled at 5 Hz. Metrics use the full 10 Hz runs. The web page builds its replays from the same benchmark. To regenerate the card previews, pipe the exporter to `python robotics/render_previews.py` with Pillow and DejaVu Sans installed.

## Planning and replanning

The warehouse is a synthetic 32 × 20 grid of 0.4 m cells. Shelves occupy cells and the planner adds a one-cell margin around shelving and map edges. Both searches use four-connected movement and unit edge costs. A* uses Manhattan distance with ties favoring the smaller remaining estimate. Dijkstra is the same implementation with the heuristic set to zero. An expansion is a cell removed from the frontier, including the goal. Distances count traversed edges. A* and Dijkstra retest the same map from the same location after each closure. For the sealed map the expected output is an empty route. Execution, braking and continuous collision avoidance are outside the benchmark.

## Localization and sensor faults

The differential-drive ground truth follows a 40 s path with a 0.38 m wheel track and 10 Hz integration. Simulated encoders have scale error and Gaussian speed noise. The slip scenario over-reports the left wheel speed on two timed intervals. Synthetic absolute x/y/heading fixes arrive at 1 Hz, with no fixes from 12 s through 21 s. The corrupted-fix scenarios inject errors at 8, 26 and 33 s. The additional gyro stress case adds a 0.11 rad/s yaw-rate bias during the outage.

- **Wheel odometry** integrates the encoders.
- **Ungated EKF** predicts from the encoders and accepts every absolute pose fix.
- **Fixed-noise gated EKF** uses the same prediction and rejects fixes when their squared innovation exceeds 11.35.
- **Gyro-aided gated EKF** blends 85% simulated gyro yaw rate with 15% encoder yaw rate and raises its process covariance when the two sensors disagree. It keeps the same innovation gate and absolute pose input.

Each run uses the same simulated encoder and absolute-pose observations for all four methods. The gyro-aided variant has an additional simulated measurement. Reported RMSE pools the squared x/y position error over 24 deterministic seeds and 400 poses per seed. Rejection counts use the known injected labels. The stress case illustrates sensitivity to an incorrect gyro model. The experiment uses a known initial pose and simplified noise, without physical sensor calibration, a ROS deployment, or hardware validation.
