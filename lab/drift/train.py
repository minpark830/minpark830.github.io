"""Forward-only ablation on A. Vergara (2012), UCI 224, doi:10.24432/C5RP6W.
Use the original batch numbers, not a shuffled row split. See lab/README.md.
"""
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import sys
from urllib.request import urlopen
from zipfile import ZipFile

import numpy as np
from sklearn.datasets import load_svmlight_file
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import balanced_accuracy_score, log_loss
from sklearn.preprocessing import StandardScaler
from threadpoolctl import threadpool_limits

URL = "https://archive.ics.uci.edu/static/public/224/gas+sensor+array+drift+dataset.zip"
HASH = "91e8f466f202e7a093d657673ce47311c3e90416f7df3057966058961c351fe4"
HERE = Path(__file__).resolve().parent
TRANSFORMS = ["Raw", "Log", "Unit"]
CLASSES = ["Ethanol", "Ethylene", "Ammonia", "Acetaldehyde", "Acetone", "Toluene"]


def read_batches(data):
    if sha256(data).hexdigest() != HASH:
        raise ValueError("Unexpected archive. Check the version before changing the hash.")
    batches = {}
    with ZipFile(BytesIO(data)) as archive:
        for i in range(1, 11):
            raw = archive.read(f"Dataset/batch{i}.dat")
            x, y = load_svmlight_file(BytesIO(raw), n_features=128, zero_based=False)
            batches[i] = x.toarray(), y.astype(int)
    return batches


def transform(x, recipe):
    if recipe == "Log":
        return np.sign(x)*np.log1p(abs(x))
    if recipe == "Unit":
        return x / np.maximum(np.linalg.norm(x, axis=1, keepdims=True), 1e-12)
    return x


def fit(train, val, recipe):
    x, y = train
    u, v = val
    scaler = StandardScaler().fit(transform(x, recipe))
    x = scaler.transform(transform(x, recipe))
    u = scaler.transform(transform(u, recipe))
    choices = []
    for c in [.001, .01, .1, 1.]:
        model = LogisticRegression(C=c, max_iter=3000, class_weight="balanced").fit(x, y)
        choices.append((balanced_accuracy_score(v, model.predict(u)), model))
    score, best = max(choices, key=lambda p: p[0])
    return score, scaler, best


def run(batches):
    train = tuple(np.concatenate(a) for a in zip(*(batches[i] for i in range(1, 6))))
    models = {r: fit(train, batches[6], r) for r in TRANSFORMS}
    winner = max(models, key=lambda r: models[r][0])
    print("Selected on batch 6:", winner, "N train",len(train[1]))
    # Freeze the choice before any test evaluation. No refitting on new batches.
    _, scaler, clf = models[winner]
    model = dict(recipe=winner, classes=CLASSES, mean=scaler.mean_.tolist(),
                 scale=scaler.scale_.tolist(), weights=clf.coef_.tolist(),
                 bias=clf.intercept_.tolist(), C=clf.C)
    (HERE/"model.json").write_text(json.dumps(model, separators=(",",":"))+"\n")
    cases = []
    for recipe, (validation, scale, classifier) in models.items():
        balanced, plain, confidence, losses, recall = [], [], [], [], []
        for i in range(7,11):
            x, y = batches[i]
            p = classifier.predict_proba(scale.transform(transform(x, recipe)))
            pred = classifier.classes_[p.argmax(1)]
            balanced.append(100*balanced_accuracy_score(y, pred))
            plain.append(100*np.mean(pred == y))
            confidence.append(100*p.max(1).mean())
            losses.append(log_loss(y, p))
            recall.append([round(float(100*np.mean(pred[y == k] == k)), 2) for k in range(1,7)])
            if recipe == winner:
                # Verify the serving implementation against every held-out probability.
                from predict import probabilities
                served = np.array([probabilities(model, row.tolist()) for row in x])
                np.testing.assert_allclose(served, p, rtol=0, atol=1e-10)
        stats = [f"{validation*100:.1f}%", f"{np.mean(balanced):.1f}%",f"{np.mean(losses):.3f}"]
        print(recipe, classifier.C, stats, "balanced",np.round(balanced,2),
              "plain",np.round(plain,2),"confidence",np.round(confidence,2))
        cases.append(dict(name=recipe, x=[7,8,9,10], y=np.round([balanced,plain,confidence],2).tolist(),
                          focus=3, stats=stats, C=classifier.C, classRecall=recall, classes=CLASSES,
                          size=[len(batches[i][1]) for i in range(7,11)]))
    cases.sort(key=lambda c: c["name"] != winner)
    Path("public/assets/lab/drift.json").write_text(json.dumps(cases,separators=(",",":"))+"\n")


if __name__ == "__main__":
    data = Path(sys.argv[1]).read_bytes() if len(sys.argv)>1 else urlopen(URL, timeout=90).read()
    with threadpool_limits(limits=1):
        run(read_batches(data))
