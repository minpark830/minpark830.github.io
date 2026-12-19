"""Small, inspectable inference implementation with no pickle or sklearn dependency."""
import math


def probabilities(model, raw):
    if not isinstance(raw, list) or len(raw) != 128 or any(
            type(x) not in (float, int) or not -1e12 <= x <= 1e12 for x in raw):
        raise ValueError("Expected 128 finite numeric features in range")
    if model["recipe"] == "Log":
        raw = [math.copysign(math.log1p(abs(x)), x) for x in raw]
    elif model["recipe"] == "Unit":
        size = max(math.hypot(*raw), 1e-12)
        raw = [x/size for x in raw]
    z = [(x-m)/s for x, m, s in zip(raw, model["mean"], model["scale"], strict=True)]
    scores = [b + math.fsum(x*w for x, w in zip(z, weights, strict=True))
              for b, weights in zip(model["bias"], model["weights"], strict=True)]
    peak = max(scores)
    weights = [math.exp(v-peak) for v in scores]
    return [v/sum(weights) for v in weights]
