"""Validate saved evidence and report headline results with only Python's standard library."""
import json
import math
from pathlib import Path
from statistics import mean
ROOT = Path(__file__).resolve().parent

def check_speed():
    data=json.loads((ROOT/"inference/results.json").read_text())
    for group,methods in data["summary"].items():
        rows=[r for r in data["rows"] if r["group"]==group]
        prompts=sorted(set(r["prompt"] for r in rows))
        for prompt in prompts:
            records=[r for r in rows if r["prompt"]==prompt]
            assert len(set((r["lookahead"],r["repeat"]) for r in records))==2*data["repeats"]
            assert len(set(tuple(r["tokens"]) for r in records))==1
        for stats in methods:
            records=[r for r in rows if r["lookahead"]==stats["lookahead"]]
            throughput=sum(len(r["tokens"]) for r in records)/sum(r["seconds"] for r in records)
            assert math.isclose(throughput,stats["tokens_per_second"])
        print(f'{group}: {len(prompts)} identical completions; throughput ratio {methods[1]["tokens_per_second"]/methods[0]["tokens_per_second"]:.2f}x')

def check_heads():
    data=json.loads((ROOT/"interpretability/results.json").read_text())
    s=data["summary"]
    best=max(data["development"][0]["patched"],key=lambda k:mean(r["patched"][k]-r["corrupt"] for r in data["development"]))
    assert best==s["selected"]
    test=data["test"]
    assert len(test)==s["heldout_prompts"] and len(set(r["prompt"] for r in test))==len(test)
    for k,field in [(best,"selected_effect"),("other_head","other_head"),("previous_position","previous_position")]:
        delta=mean(r["patched"][k]-r["corrupt"] for r in test)
        gap=mean(r["clean"]-r["corrupt"] for r in test)
        assert math.isclose(delta,s[field]["delta_logits"]) and math.isclose(delta/gap,s[field]["recovery"])
        print(f'{k}: {delta:+.3f} logits, {delta/gap:.1%} of the clean-to-swapped gap')
    assert math.isclose(mean(r["clean"]>0 for r in test),s["clean_accuracy"])

if __name__=="__main__":
    check_speed()
    check_heads()
