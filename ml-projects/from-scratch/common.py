"""Small numerical primitives and a dependency-free web checkpoint format."""
import json
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "public" / "assets" / "ml" / "from-scratch"
OUTPUT = ROOT / "src" / "data" / "ml"


def cross_entropy(logits, labels, gradient=False):
    shape = logits.shape
    rows = logits.reshape(-1, shape[-1])
    wanted = labels.reshape(-1)
    stable = rows - rows.max(axis=1, keepdims=True)
    exponent = np.exp(stable)
    total = exponent.sum(axis=1)
    loss = np.mean(np.log(total) - stable[np.arange(len(wanted)), wanted], dtype=np.float64)
    if not gradient:
        return float(loss)
    derivative = exponent / total[:, None]
    derivative[np.arange(len(wanted)), wanted] -= 1
    derivative /= len(wanted)
    return float(loss), derivative.reshape(shape)


class Adam:
    def __init__(self, parameters, decay=0):
        self.params = parameters
        self.first = {key: np.zeros_like(value) for key, value in parameters.items()}
        self.second = {key: np.zeros_like(value) for key, value in parameters.items()}
        self.steps = 0
        self.decay = decay

    def step(self, gradients, rate, clip=None):
        norm = np.sqrt(sum(float(np.vdot(value, value)) for value in gradients.values()))
        factor = min(1.0, clip / max(norm, 1e-12)) if clip else 1.0
        self.steps += 1
        adjusted = rate * np.sqrt(1 - .999 ** self.steps) / (1 - .9 ** self.steps)
        for key, weight in self.params.items():
            grad = gradients[key] * factor
            self.first[key] *= .9
            self.first[key] += .1 * grad
            self.second[key] *= .999
            self.second[key] += .001 * grad ** 2
            if weight.ndim == 2:
                weight *= 1 - rate * self.decay
            weight -= adjusted * self.first[key] / (np.sqrt(self.second[key]) + 1e-8)


def quantize(parameters, filename):
    """Concatenate signed int8 tensors; the manifest describes offsets and scales."""
    ASSETS.mkdir(parents=True, exist_ok=True)
    file = bytearray()
    manifest = {}
    restored = {}
    for key, values in parameters.items():
        peak = np.max(np.abs(values))
        scale = np.float32(peak / 127 if peak else 1)
        encoded = np.rint(values / scale).clip(-127, 127).astype(np.int8)
        manifest[key] = dict(offset=len(file), shape=list(values.shape), scale=float(scale))
        file.extend(encoded.tobytes())
        restored[key] = encoded.astype(np.float32) * scale
    (ASSETS / filename).write_bytes(file)
    return dict(file=filename, bytes=len(file), tensors=manifest), restored


def save(filename, data):
    OUTPUT.mkdir(parents=True, exist_ok=True)
    (OUTPUT / filename).write_text(json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n")
