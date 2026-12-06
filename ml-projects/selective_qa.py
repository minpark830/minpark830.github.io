"""Evaluate confidence gating for passage-based question answering."""
from collections import Counter
import hashlib
import json
import math
import re
import string
from time import perf_counter

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

from io_utils import DATA, fetch, save

DATASET = "https://rajpurkar.github.io/SQuAD-explorer/dataset/dev-v2.0.json"
MODEL = ("https://huggingface.co/Xenova/distilbert-base-cased-distilled-squad"
         "/resolve/bdbb0a5e9c617c3c7ea9f3cbaf2be3ad871bcd7d")
DATASET_SHA = "80a5225e94905956a6446d296ca1093975c4d3b3260f1d6c8f68bc2ab77182d8"
MODEL_SHA = "fb134f63a53c22ce070ccaedd3a299b57ed546e71ab391579e418e8d0bd69ee6"
TOKENIZER_SHA = "343989712a36cd8b253efeaf8baf6a08b9d2583f78e395e83832e8ee9f8d8ee1"
PASSAGE_TOKENS = 384
SPAN_TOKENS = 30
THREADS = 4
BATCH_SIZE = 24
UNSUPPORTED_COST = 2
MIN_CALIBRATION_COVERAGE = .5


def load_rows():
    path = fetch("squad-dev-v2.json", DATASET, DATASET_SHA)
    articles = json.loads(path.read_text())["data"]
    ordered = sorted(articles, key=lambda a: hashlib.sha256(("qa-v1:" + a["title"]).encode()).digest())
    calibration = {article["title"] for article in ordered[:12]}
    rows = []
    for article in articles:
        for paragraph in article["paragraphs"]:
            context = paragraph["context"]
            for question in paragraph["qas"]:
                references = [answer["text"] for answer in question["answers"]]
                if question["is_impossible"] != (not references):
                    raise ValueError(f"Inconsistent SQuAD labels: {question['id']}")
                rows.append(dict(id=question["id"], article=article["title"], question=question["question"],
                                 context=context, references=references,
                                 calibration=article["title"] in calibration))
    if len(rows) != 11873 or len({row["id"] for row in rows}) != len(rows):
        raise ValueError("Unexpected SQuAD development split")
    return rows


def normalize(text):
    text = text.lower().translate(str.maketrans("", "", string.punctuation))
    return " ".join(re.sub(r"\b(a|an|the)\b", " ", text).split())


def pick_span(encoding, context, start_logits, end_logits):
    indices = np.flatnonzero(np.array(encoding.sequence_ids, dtype=object) == 1)
    if not len(indices):
        raise ValueError("A question encoding contains no context tokens")
    first = start_logits[indices].astype(np.float64)
    last = end_logits[indices].astype(np.float64)
    spans = first[:, None] + last[None, :]
    distance = np.arange(len(indices))[None, :] - np.arange(len(indices))[:, None]
    spans[(distance < 0) | (distance >= SPAN_TOKENS)] = -np.inf
    i, j = np.unravel_index(np.argmax(spans), spans.shape)
    log_mass = spans[i, j] - np.logaddexp.reduce(first) - np.logaddexp.reduce(last)
    offset = [encoding.offsets[indices[i]][0], encoding.offsets[indices[j]][1]]
    return context[offset[0]:offset[1]], float(np.exp(log_mass / 2)), offset


def infer(rows):
    tokenizer = Tokenizer.from_file(str(fetch("qa-tokenizer.json", MODEL + "/tokenizer.json", TOKENIZER_SHA)))
    tokenizer.enable_truncation(max_length=PASSAGE_TOKENS, strategy="only_second")
    encodings = tokenizer.encode_batch([(row["question"], row["context"]) for row in rows])
    order = sorted(range(len(rows)), key=lambda i: len(encodings[i].ids))
    options = ort.SessionOptions()
    options.intra_op_num_threads = THREADS
    options.inter_op_num_threads = 1
    model = fetch("qa-int8.onnx", MODEL + "/onnx/model_quantized.onnx", MODEL_SHA)
    session = ort.InferenceSession(str(model), sess_options=options, providers=["CPUExecutionProvider"])
    for cursor in range(0, len(rows), BATCH_SIZE):
        batch = order[cursor:cursor+BATCH_SIZE]
        width = max(len(encodings[i].ids) for i in batch)
        ids = np.zeros((len(batch), width), dtype=np.int64)
        masks = np.zeros_like(ids)
        for slot, i in enumerate(batch):
            length = len(encodings[i].ids)
            ids[slot, :length] = encodings[i].ids
            masks[slot, :length] = 1
        starts, ends = session.run(["start_logits", "end_logits"], {"input_ids": ids, "attention_mask": masks})
        for slot, i in enumerate(batch):
            row, encoding = rows[i], encodings[i]
            answer, score, offsets = pick_span(encoding, row["context"], starts[slot], ends[slot])
            row.update(answer=answer, score=score, offsets=offsets, truncated=bool(encoding.overflowing),
                       exact=any(normalize(answer) == normalize(reference) for reference in row["references"]))
        if cursor % 1200 == 0:
            print(f"Scored {min(cursor + len(batch), len(rows)):,}/{len(rows):,} questions", flush=True)


def error_cost(row, answered):
    if not row["references"]:
        return UNSUPPORTED_COST if answered else 0
    return int(not (answered and row["exact"]))


def threshold_for(calibration, minimum_coverage=0):
    # Start at abstain-all. Sweep distinct scores together to preserve the >= rule.
    by_score = Counter(row["score"] for row in calibration)
    cost_change = Counter()
    cost = sum(error_cost(row, False) for row in calibration)
    for row in calibration:
        cost_change[row["score"]] += error_cost(row, True) - error_cost(row, False)
    minimum_answers = math.ceil(minimum_coverage * len(calibration))
    best_loss, best_threshold = (cost, 1.01) if not minimum_answers else (math.inf, 0)
    answered = 0
    for score, size in sorted(by_score.items(), reverse=True):
        cost += cost_change[score]
        answered += size
        if answered >= minimum_answers and cost < best_loss:
            best_loss, best_threshold = cost, score
    return best_threshold


def measure(rows, threshold):
    counts = Counter()
    for row in rows:
        answered = row["score"] >= threshold
        possible = bool(row["references"])
        counts["answered"] += answered
        counts["answerable"] += possible
        counts["correct"] += answered and row["exact"]
        counts["unsupported"] += answered and not possible
        counts["cost"] += error_cost(row, answered)
    n, answerable = len(rows), counts["answerable"]
    return dict(total=n, answerable=answerable, answered=counts["answered"], correct=counts["correct"],
                impossible=n-answerable, unsupported=counts["unsupported"], cost=counts["cost"])


def choose_examples(rows, threshold):
    chosen = []
    represented = set()
    categories = {
        "Correct answer returned": lambda row: row["exact"] and row["score"] >= threshold,
        "Answerable question declined": lambda row: row["exact"] and row["score"] < threshold,
        "Unanswerable question declined": lambda row: not row["references"] and row["score"] < threshold,
        "Plausible but unsupported answer": lambda row: not row["references"] and row["score"] >= threshold,
        "Wrong answer despite strong confidence": lambda row: bool(row["references"]) and not row["exact"]
        and row["score"] >= threshold,
    }
    for label, matches in categories.items():
        candidates = [row for row in rows if matches(row) and not row["truncated"] and row["article"] not in represented]
        if not candidates:
            continue
        row = min(candidates, key=lambda candidate: (len(candidate["context"]), candidate["id"]))
        represented.add(row["article"])
        chosen.append(dict(label=label, **{k: row[k] for k in
                           ("id", "article", "question", "context", "references", "answer", "score", "offsets", "exact")}))
    return chosen


def bootstrap_cost_reduction(rows, threshold):
    # Cluster by article because many questions share their source passage.
    by_article = {}
    for row in rows:
        count, delta = by_article.get(row["article"], (0, 0))
        by_article[row["article"]] = (count + 1, delta + error_cost(row, True)
                                      - error_cost(row, row["score"] >= threshold))
    blocks = np.array(list(by_article.values()))
    draw = np.random.default_rng(683).integers(len(blocks), size=(4000, len(blocks)))
    totals = blocks[draw].sum(axis=1)
    return (100*np.quantile(totals[:, 1]/totals[:, 0], [.025, .975])).tolist()


def report(rows):
    calibration = [row for row in rows if row["calibration"]]
    test = [row for row in rows if not row["calibration"]]
    threshold = threshold_for(calibration, MIN_CALIBRATION_COVERAGE)
    unconstrained = threshold_for(calibration)
    marks = [("q25", "25th percentile", .25), ("q75", "75th percentile", .75)]
    scores = [row["score"] for row in calibration]
    policies = [("all", "Always answer", 0)]
    policies += [(key, name, float(np.quantile(scores, quantile))) for key, name, quantile in marks]
    policies += [("locked", "Cost-tuned with coverage floor", threshold),
                 ("unconstrained", "Always abstain" if unconstrained > 1 else "Cost-tuned without coverage floor", unconstrained)]
    if unconstrained <= 1:
        policies.append(("none", "Always abstain", 1.01))
    projection = [dict(key=key, name=name, threshold=value, **measure(test, value))
                  for key, name, value in policies]
    assert projection[0]["answered"] == len(test) and projection[-1]["answered"] == 0
    assert set(row["article"] for row in calibration).isdisjoint(row["article"] for row in test)
    calibration_covered = measure(calibration, threshold)["answered"]
    assert calibration_covered / len(calibration) >= MIN_CALIBRATION_COVERAGE
    save("selective-qa.json", dict(calibrationSize=len(calibration), calibrationArticles=12, testSize=len(test),
                                  testArticles=23, truncated=sum(row["truncated"] for row in test),
                                  coverageFloor=MIN_CALIBRATION_COVERAGE, calibrationCovered=calibration_covered,
                                  bootstrap=bootstrap_cost_reduction(test, threshold), policies=projection,
                                  examples=choose_examples(test, threshold)))
    print(json.dumps(projection, indent=2))


def main():
    started = perf_counter()
    rows = load_rows()
    infer(rows)
    with (DATA / "qa-predictions.jsonl").open("w") as file:
        for row in rows:
            file.write(json.dumps({k: v for k, v in row.items() if k != "context"}, ensure_ascii=False) + "\n")
    report(rows)
    print(f"Finished in {perf_counter()-started:.1f} seconds")


if __name__ == "__main__":
    main()
