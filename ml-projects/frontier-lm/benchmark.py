"""Prompt-lookup speculation against a KV-cached greedy GPT-2 decoder."""
import argparse
import json
from pathlib import Path
import random
import statistics
import time

import numpy as np
import torch
from transformers import DynamicCache
from runtime import load_model, environment

ROOT = Path(__file__).resolve().parent
PROMPTS = {
    "repeated text": [
        "The train arrives at six. " * 5 + "The train arrives",
        "A red light means stop. A green light means go. " * 4 + "A red light means",
        "North, east, south, west. " * 6 + "North, east,",
        "First open the box. Then close the box. " * 5 + "First open",
        "Tick tock, tick tock. " * 6 + "Tick tock,",
        "One step forward, two steps back. " * 5 + "One step forward,",
    ],
    "open-ended prose": [
        "When the museum reopened after thirty years, the curator found",
        "A good way to understand how a piano makes sound is to",
        "At sunrise the ferry captain checked the weather and decided",
        "A field notebook can be more useful than a photograph because",
        "The first time I tried making bread at home, I discovered",
        "There are several reasons a city might replace an old bridge with",
    ],
}

def proposal(history, limit):
    """Use the latest earlier 2–4 token suffix match and copy its continuation."""
    if limit <= 0:
        return []
    for size in range(min(4, len(history) - 1), 1, -1):
        suffix = history[-size:]
        for start in range(len(history) - size - 1, -1, -1):
            if history[start:start + size] == suffix:
                return history[start + size:start + size + limit]
    return []

@torch.inference_mode()
def decode(model, prompt, budget, lookahead, eos):
    if budget < 1 or not prompt:
        raise ValueError("Use a nonempty prompt and a positive output budget.")
    cache = DynamicCache()
    def predict(ids):
        result = model(torch.tensor([ids]), past_key_values=cache, use_cache=True)
        return result.logits[0].argmax(-1).tolist()

    history = list(prompt)
    output = [predict(history)[-1]]
    history.extend(output)
    calls, offered, accepted, rollbacks = 1, 0, 0, 0
    while len(output) < budget and output[-1] != eos:
        # Invariant: the cache ends immediately before history[-1].
        remaining = budget - len(output)
        draft = proposal(history, min(lookahead, remaining - 1)) if lookahead else []
        prefix = len(history)
        guesses = predict([history[-1]] + draft)
        calls += 1
        matched = 0
        for expected, proposed in zip(guesses, draft):
            if expected != proposed:
                break
            matched += 1
        offered += len(draft)
        accepted += matched
        rollbacks += int(matched < len(draft))
        cache.crop(prefix + matched)
        new = draft[:matched] + [guesses[matched]]
        if eos in new:
            new = new[:new.index(eos) + 1]
        output.extend(new)
        history.extend(new)
    return output, dict(calls=calls, proposed=offered, accepted=accepted, rollbacks=rollbacks)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model"); parser.add_argument("--threads", type=int, default=4)
    parser.add_argument("--tokens", type=int, default=32); parser.add_argument("--repeats", type=int, default=3)
    args = parser.parse_args()
    model, tok = load_model(args.model, args.threads)
    prompts = [(group, i, text, tok.encode(text)) for group, texts in PROMPTS.items() for i, text in enumerate(texts)]
    for width in [0,4]:
        decode(model, tok.encode("A quiet afternoon in the park"), 12, width, tok.eos_token_id)
    # Edge regressions: single-token limit and stop on the first prediction.
    edge = tok.encode("North, east, south, west. North, east,")
    first = decode(model, edge, 1, 0, -1)[0]
    assert decode(model, edge, 1, 4, -1)[0] == first
    assert decode(model, edge, 8, 4, first[0])[0] == first
    rows = []
    order = random.Random(29)
    for rep in range(args.repeats):
        tasks = [(p,w) for p in prompts for w in (0,4)]
        order.shuffle(tasks)
        for (group,i,text,ids),width in tasks:
            start = time.perf_counter()
            tokens, counts = decode(model, ids, args.tokens, width, tok.eos_token_id)
            elapsed = time.perf_counter() - start
            rows.append(dict(group=group, prompt=i, text=text, repeat=rep, lookahead=width,
                             seconds=elapsed, tokens=tokens, completion=tok.decode(tokens), **counts))
    for row in rows:
        baseline = next(z for z in rows if (z["group"],z["prompt"],z["lookahead"]) == (row["group"],row["prompt"],0))
        assert row["tokens"] == baseline["tokens"], (row["group"],row["prompt"])
    summary = {}
    for group in PROMPTS:
        stats = []
        for width in (0,4):
            records = [z for z in rows if z["group"]==group and z["lookahead"]==width]
            times = [z["seconds"] for z in records]
            stats.append(dict(lookahead=width, tokens_per_second=sum(len(z["tokens"]) for z in records)/sum(times),
                              median_ms=statistics.median(times)*1000, p95_ms=float(np.quantile(times,.95))*1000,
                              calls_per_prompt=statistics.mean(z["calls"] for z in records),
                              proposed=sum(z["proposed"] for z in records), accepted=sum(z["accepted"] for z in records)))
        summary[group] = stats
    data = dict(environment=environment(args.threads), budget=args.tokens, repeats=args.repeats, summary=summary, rows=rows)
    (ROOT/"inference"/"results.json").write_text(json.dumps(data, indent=2))
    print(json.dumps(summary, indent=2))

if __name__ == "__main__":
    main()
