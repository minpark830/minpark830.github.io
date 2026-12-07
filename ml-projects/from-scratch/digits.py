"""Train a deep multilayer perceptron and softmax regression from scratch on MNIST."""
import base64
import argparse
from pathlib import Path
import sys

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from io_utils import fetch
from common import Adam, cross_entropy, quantize, save

URL = "https://storage.googleapis.com/tensorflow/tf-keras-datasets/mnist.npz"
SHA = "731c5ac602752760c8e48fbffcf8c3b850d9dc2a2aedcf2cc48468fc17b673d1"
SEED = 414
DEEP = (784, 192, 96, 48, 10)
LINEAR = (784, 10)


def initialize(widths, seed, dtype=np.float32):
    rng = np.random.default_rng(seed)
    parameters = {}
    for i, (inputs, outputs) in enumerate(zip(widths, widths[1:])):
        parameters[f"w{i}"] = (rng.standard_normal((inputs, outputs)) * np.sqrt(2 / inputs)).astype(dtype)
        parameters[f"b{i}"] = np.zeros(outputs, dtype=dtype)
    return parameters


def forward(parameters, x):
    layers = len(parameters) // 2
    states = [x]
    for i in range(layers):
        pre = states[-1] @ parameters[f"w{i}"] + parameters[f"b{i}"]
        states.append(np.maximum(pre, 0) if i + 1 < layers else pre)
    return states


def loss_and_grad(parameters, x, y):
    states = forward(parameters, x)
    loss, derivative = cross_entropy(states[-1], y, gradient=True)
    gradients = {}
    for i in reversed(range(len(states) - 1)):
        gradients[f"w{i}"] = states[i].T @ derivative
        gradients[f"b{i}"] = derivative.sum(axis=0)
        if i:
            derivative = (derivative @ parameters[f"w{i}"].T) * (states[i] > 0)
    return loss, gradients


def score(parameters, images, labels):
    predictions = []
    loss = 0
    for start in range(0, len(labels), 512):
        x, y = images[start:start+512], labels[start:start+512]
        logits = forward(parameters, x)[-1]
        loss += cross_entropy(logits, y) * len(y)
        predictions.extend(logits.argmax(axis=-1))
    predictions = np.asarray(predictions)
    return dict(accuracy=float(np.mean(predictions == labels)), loss=loss/len(labels)), predictions


def train(widths, images, labels, validation, epochs):
    params = initialize(widths, SEED)
    optimizer = Adam(params)
    order_rng = np.random.default_rng(SEED + 1)
    best_accuracy = -1
    history = []
    for epoch in range(1, epochs+1):
        indices = order_rng.permutation(len(labels))
        rate = .001 * (.2 + .8 * (1 + np.cos(np.pi * (epoch-1) / epochs)) / 2)
        total = 0
        for start in range(0, len(labels), 256):
            subset = indices[start:start+256]
            loss, grad = loss_and_grad(params, images[subset], labels[subset])
            optimizer.step(grad, rate, clip=5)
            total += loss * len(subset)
        metrics, _ = score(params, *validation)
        history.append(dict(epoch=epoch, trainLoss=total/len(labels), **metrics))
        if metrics["accuracy"] > best_accuracy:
            best_accuracy = metrics["accuracy"]
            best = {key: value.copy() for key, value in params.items()}
            best_epoch = epoch
        print(f"{len(widths)-1} layers | epoch {epoch:02d} | validation {metrics['accuracy']:.4%}", flush=True)
    return best, best_epoch, history


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--epochs", type=int, default=14)
    args = parser.parse_args()
    if args.epochs < 1:
        parser.error("Use at least one training epoch")
    with np.load(fetch("mnist-keras.npz", URL, SHA), allow_pickle=False) as data:
        x_train = data["x_train"].reshape(-1, 784).astype(np.float32) / 255
        x_test_raw = data["x_test"]
        x_test = x_test_raw.reshape(-1, 784).astype(np.float32) / 255
        y_train, y_test = data["y_train"], data["y_test"]
    assert len(y_train) == 60_000 and len(y_test) == 10_000
    order = np.random.default_rng(SEED + 2).permutation(len(y_train))
    development, validation = order[5000:], order[:5000]
    outputs, predictions = {}, {}
    for name, widths in (("linear", LINEAR), ("deep", DEEP)):
        model, chosen, history = train(widths, x_train[development], y_train[development],
                                       (x_train[validation], y_train[validation]), args.epochs)
        artifact, deployed = quantize(model, f"digits-{name}.bin")
        float_metrics, full_predictions = score(model, x_test, y_test)
        int8_metrics, predictions[name] = score(deployed, x_test, y_test)
        outputs[name] = dict(widths=widths, chosen=chosen, history=history, floatTest=float_metrics,
                             int8Test=int8_metrics, parity=float(np.mean(full_predictions == predictions[name])),
                             checkpoint=artifact)
    deep, linear = predictions["deep"], predictions["linear"]
    confusion = np.zeros((10, 10), dtype=int)
    np.add.at(confusion, (y_test, deep), 1)
    cases = [
        ("Both models correct", (deep == y_test) & (linear == y_test)),
        ("Only the deep model correct", (deep == y_test) & (linear != y_test)),
        ("Only the linear model correct", (deep != y_test) & (linear == y_test)),
        ("Both models miss", (deep != y_test) & (linear != y_test)),
    ]
    examples = []
    for label, mask in cases:
        indices = np.flatnonzero(mask)
        if len(indices):
            i = int(indices[0])
            examples.append(dict(label=label, index=i, truth=int(y_test[i]), deep=int(deep[i]), linear=int(linear[i]),
                                 pixels=base64.b64encode(x_test_raw[i].tobytes()).decode("ascii")))
    save("scratch-digits.json", dict(models=outputs, confusion=confusion.tolist(), examples=examples,
         training=len(development), validation=len(validation), test=len(y_test),
         deepOnly=int(((deep == y_test) & (linear != y_test)).sum()),
         linearOnly=int(((deep != y_test) & (linear == y_test)).sum()), seed=SEED))
    print({key: row["int8Test"] for key, row in outputs.items()}, flush=True)


if __name__ == "__main__":
    main()
