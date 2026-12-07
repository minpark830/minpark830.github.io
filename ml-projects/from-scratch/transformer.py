"""Train a character-level decoder Transformer using NumPy and explicit gradients."""
import argparse
import math
from pathlib import Path
import sys

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from io_utils import fetch
from common import Adam, cross_entropy, quantize, save

REVISION = "6f9487a6fe5b420b7ca9afb0d7c078e37c1d1b4e"
URL = f"https://raw.githubusercontent.com/karpathy/char-rnn/{REVISION}/data/tinyshakespeare/input.txt"
SHA = "86c4e6aa9db7c042ec79f339dcb96d42b0075e16b8fc2e86bf0ca57e2dc565ed"
CONFIG = dict(width=80, heads=4, inner=192, layers=2, context=64)
SEED = 2718


def initialize(vocabulary, config, seed, dtype=np.float32):
    rng = np.random.default_rng(seed)
    width, context, inner = config["width"], config["context"], config["inner"]

    def weights(*shape, scale=.02):
        return (rng.standard_normal(shape) * scale).astype(dtype)

    params = dict(token=weights(vocabulary, width), position=weights(context, width),
                  head=weights(width, vocabulary), gamma=np.ones(width, dtype=dtype),
                  beta=np.zeros(width, dtype=dtype))
    for i in range(config["layers"]):
        stem = f"b{i}."
        matrices = dict(qkv=weights(width, 3*width), proj=weights(width, width, scale=.02 / np.sqrt(2*config["layers"])),
                        in_=weights(width, inner), out=weights(inner, width, scale=.02 / np.sqrt(2*config["layers"])))
        for key, matrix in matrices.items():
            params[stem + key] = matrix
        for layer in ("a", "m"):
            params[stem + layer + "g"] = np.ones(width, dtype=dtype)
            params[stem + layer + "b"] = np.zeros(width, dtype=dtype)
    return params


def flat(x):
    return x.reshape(-1, x.shape[-1])


def project(x, weight):
    return (flat(x) @ weight).reshape(*x.shape[:-1], weight.shape[-1])


def norm(x, gamma, beta):
    center = x - x.mean(axis=-1, keepdims=True)
    inv = 1 / np.sqrt((center ** 2).mean(axis=-1, keepdims=True) + 1e-5)
    normalized = center * inv
    return normalized * gamma + beta, (normalized, inv)


def norm_backward(grad, cache, gamma):
    normalized, inv = cache
    weighted = grad * gamma
    xgrad = inv * (weighted - weighted.mean(axis=-1, keepdims=True)
                   - normalized * (weighted * normalized).mean(axis=-1, keepdims=True))
    return xgrad, flat(grad * normalized).sum(axis=0), flat(grad).sum(axis=0)


def softmax(x):
    exp = np.exp(x - x.max(axis=-1, keepdims=True))
    return exp / exp.sum(axis=-1, keepdims=True)


def attention(x, params, stem, heads, mask):
    batch, length, width = x.shape
    size = width // heads
    q, k, v = project(x, params[stem+"qkv"]).reshape(batch, length, 3, heads, size).transpose(2, 0, 3, 1, 4)
    scores = (q @ k.swapaxes(-1, -2)) * (size ** -.5)
    probs = softmax(np.where(mask, scores, -np.inf))
    context = (probs @ v).transpose(0, 2, 1, 3).reshape(batch, length, width)
    return project(context, params[stem+"proj"]), (q, k, v, probs, context)


def attention_backward(grad, x, cache, params, stem, out):
    q, k, v, probs, context = cache
    batch, heads, length, size = q.shape
    out[stem+"proj"] = flat(context).T @ flat(grad)
    dcontext = project(grad, params[stem+"proj"].T).reshape(batch,length,heads,size).transpose(0,2,1,3)
    dprob = dcontext @ v.swapaxes(-1, -2)
    dscores = probs * (dprob - (dprob * probs).sum(axis=-1, keepdims=True)) * (size ** -.5)
    dq = dscores @ k
    dk = dscores.swapaxes(-1, -2) @ q
    dv = probs.swapaxes(-1, -2) @ dcontext
    dqkv = np.stack((dq, dk, dv), axis=2).transpose(0, 3, 2, 1, 4).reshape(batch,length,3*heads*size)
    out[stem+"qkv"] = flat(x).T @ flat(dqkv)
    return project(dqkv, params[stem+"qkv"].T)


def forward(params, ids, config):
    length = ids.shape[1]
    x = params["token"][ids] + params["position"][:length]
    mask = np.arange(length)[:, None] >= np.arange(length)
    layers = []
    for i in range(config["layers"]):
        stem = f"b{i}."
        a, na = norm(x, params[stem+"ag"], params[stem+"ab"])
        mixed, attn_cache = attention(a, params, stem, config["heads"], mask)
        x = x + mixed
        m, nm = norm(x, params[stem+"mg"], params[stem+"mb"])
        hidden = np.maximum(project(m, params[stem+"in_"]), 0)
        x = x + project(hidden, params[stem+"out"])
        layers.append((a, na, attn_cache, m, nm, hidden))
    final, final_norm = norm(x, params["gamma"], params["beta"])
    return project(final, params["head"]), (layers, final, final_norm)


def loss_and_grad(params, ids, labels, config):
    logits, (layers, final, final_norm) = forward(params, ids, config)
    loss, dlogits = cross_entropy(logits, labels, gradient=True)
    gradients = {"head": flat(final).T @ flat(dlogits)}
    grad, gradients["gamma"], gradients["beta"] = norm_backward(project(dlogits, params["head"].T), final_norm, params["gamma"])
    for i in reversed(range(config["layers"])):
        stem = f"b{i}."
        a, na, attn_cache, m, nm, hidden = layers[i]
        gradients[stem+"out"] = flat(hidden).T @ flat(grad)
        dhidden = project(grad, params[stem+"out"].T) * (hidden > 0)
        gradients[stem+"in_"] = flat(m).T @ flat(dhidden)
        dmlp, gradients[stem+"mg"], gradients[stem+"mb"] = norm_backward(project(dhidden, params[stem+"in_"].T), nm, params[stem+"mg"])
        grad = grad + dmlp
        da = attention_backward(grad, a, attn_cache, params, stem, gradients)
        dx, gradients[stem+"ag"], gradients[stem+"ab"] = norm_backward(da, na, params[stem+"ag"])
        grad = grad + dx
    gradients["position"] = np.zeros_like(params["position"])
    gradients["position"][:ids.shape[1]] = grad.sum(axis=0)
    gradients["token"] = np.zeros_like(params["token"])
    np.add.at(gradients["token"], ids, grad)
    return loss, gradients


def windows(tokens, starts, context):
    inputs = starts[:, None] + np.arange(context)
    return tokens[inputs], tokens[inputs + 1]


def evaluate(tokens, context, predict, limit=None):
    starts = np.arange(0, len(tokens)-context, context)
    if limit:
        starts = starts[:limit]
    total = 0
    correct = 0
    for i in range(0, len(starts), 24):
        x, y = windows(tokens, starts[i:i+24], context)
        logits = predict(x)
        total += cross_entropy(logits, y) * y.size
        correct += int((logits.argmax(axis=-1) == y).sum())
    count = len(starts)*context
    nll = total / count
    return dict(loss=nll, perplexity=math.exp(nll), accuracy=correct/count, tokens=count)


def corpus():
    text = fetch("tiny-shakespeare.txt", URL, SHA).read_text(encoding="utf-8")
    train_end, val_end = int(.90 * len(text)), int(.95 * len(text))
    alphabet = sorted(set(text[:train_end]))
    dictionary = {char: i for i, char in enumerate(alphabet)}
    ids = np.fromiter((dictionary[char] for char in text), dtype=np.int64)
    return alphabet, ids[:train_end], ids[train_end:val_end], ids[val_end:]


def sample(params, config, alphabet, prompt, length, temperature, seed):
    ids = [alphabet.index(char) for char in prompt]
    rng = np.random.default_rng(seed)
    for _ in range(length):
        x = np.array([ids[-config["context"]:]], dtype=np.int64)
        probability = softmax(forward(params, x, config)[0][0,-1] / temperature)
        probability = probability.astype(np.float64)
        ids.append(int(rng.choice(len(alphabet), p=probability / probability.sum())))
    return "".join(alphabet[i] for i in ids)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--steps", type=int, default=2200)
    parser.add_argument("--batch", type=int, default=24)
    args = parser.parse_args()
    if min(args.steps, args.batch) < 1:
        parser.error("Steps and batch must be positive")
    alphabet, train, validation, test = corpus()
    size, context = len(alphabet), CONFIG["context"]
    params = initialize(size, CONFIG, SEED)
    optimizer = Adam(params, decay=.01)
    rng = np.random.default_rng(SEED + 1)
    history = []
    best_loss = math.inf
    thresholds = set([1, args.steps, *range(100,args.steps,100)])
    for step in range(1, args.steps + 1):
        x, y = windows(train, rng.integers(0, len(train)-context, args.batch), context)
        train_loss, grad = loss_and_grad(params, x, y, CONFIG)
        warmup = min(100, max(1,args.steps//10))
        rate = .0015 * min(step/warmup, .15 + .85 * (1 + math.cos(math.pi * step / args.steps)) / 2)
        optimizer.step(grad, rate, clip=1)
        if step in thresholds:
            val = evaluate(validation, context, lambda x: forward(params,x,CONFIG)[0], limit=128)
            history.append(dict(step=step, trainLoss=train_loss, validationLoss=val["loss"]))
            if val["loss"] < best_loss:
                best_loss = val["loss"]
                best = {k:v.copy() for k,v in params.items()}
                chosen = step
            print(f"Step {step:4d} | train {train_loss:.3f} | validation {val['loss']:.3f}", flush=True)
    counts = np.full((size,size), .5)
    np.add.at(counts, (train[:-1], train[1:]), 1)
    log_bigram = np.log(counts / counts.sum(axis=1, keepdims=True))
    baseline = evaluate(test, context, lambda x: log_bigram[x])
    float_test = evaluate(test, context, lambda x: forward(best,x,CONFIG)[0])
    checkpoint, browser = quantize(best, "shakespeare-int8.bin")
    int8_test = evaluate(test, context, lambda x: forward(browser,x,CONFIG)[0])
    prompts = ["To be, or not to ", "KING:\n", "The night is "]
    examples = [dict(prompt=prompt, text=sample(browser, CONFIG, alphabet,prompt,110,.85,7))
                for prompt in prompts]
    parity = []
    for text in prompts:
        ids = np.array([[alphabet.index(char) for char in text]],dtype=np.int64)
        logits = forward(browser, ids, CONFIG)[0][0,-1]
        parity.append(dict(prompt=text, top=int(logits.argmax()), logits=logits.tolist()))
    save("scratch-transformer.json", dict(config=CONFIG, alphabet=alphabet, checkpoint=checkpoint,
         parameters=sum(value.size for value in best.values()), chosen=chosen, steps=args.steps, batch=args.batch,
         seededTokens=args.steps*args.batch*context, history=history, floatTest=float_test, int8Test=int8_test,
         baseline=baseline, examples=examples, parity=parity, validationSelectionTokens=128*context,
         corpus=dict(train=len(train),validation=len(validation),test=len(test)), seed=SEED))
    print(f"Bigram {baseline['perplexity']:.3f} | float32 {float_test['perplexity']:.3f} | INT8 {int8_test['perplexity']:.3f}",flush=True)


if __name__ == "__main__":
    main()
